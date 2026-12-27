"""Replay a real turn, check seek determinism and optionally export a review MP4."""
import argparse
import base64
from functools import partial
from http.server import ThreadingHTTPServer
import math
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT, manual_clock

FPS = 24


def run(page, url, output, work):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.set_default_timeout(120000)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url + "?metricGeometry=" + os.getenv("IFC_METRIC", "0"))
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    ev = page.evaluate
    ev("""async () => {
        window.dbg=__IRON_DEBUG__;
        window.v=game.view;
        // Preserve the v24 scripted turn-two infantry hit and turn-three casualties.
        // tests/field.py exercises the new simulation with its own shot list.
        game.fieldRules=false;
        dbg.startMission("havel-gate","standard");
        for(let round=1;round<=2;round++){
          dbg.autoPlotWegoPlayer();
          if(!dbg.executeWego(true).ok) throw Error("Could not execute turn");
        }
        window.saved=JSON.stringify(dbg.getState());
        dbg.watchTurnReview();
        window.c=v.cinema;
        await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
        v.sun.shadow.mapSize.set(1024,1024);
        v.resize(1280,576);
        v.setQuality("high");
        v.resize(1280,576);
    }""")
    ev("game.refreshView()")
    assert ev("v.weather===c.clip.weather")
    assert ev("c.directed && c.clip.round===2 && c.film.shots.length>4")
    assert ev("c.film.shots.every(s=>c.baseUnits.get(s.id).side===0)")
    assert ev("c.steps.some(s=>s.kind==='strike' && s.event.sourceVisible===false)")
    assert ev("""c.steps.filter(s=>s.kind==='strike' && s.event.sourceVisible===false)
        .every(s=>s.path[0].distanceTo(s.path[1])===0 &&
          ["from","unitId","ammoAfter","flight","rise","post"].every(k=>!(k in s.event)))""")
    ev("""()=>{
        // Include gun barrels and tracks in the footprint. Use the widest
        // radius so the check holds even for two tanks facing one another.
        const radius=id=>{
          const {root,body}=v.unitVisuals.get(id);
          const point=root.position.clone();
          let extent=0;
          body.traverse(mesh=>{
            const xyz=mesh.geometry?.attributes.position;
            if(!xyz) return;
            for(let i=0;i<xyz.count;i++){
              point.fromBufferAttribute(xyz,i).applyMatrix4(mesh.matrixWorld);
              extent=Math.max(extent,Math.hypot(point.x-root.position.x,point.z-root.position.z));
            }
          });
          return extent;
        };
        let count=0, clearance=null;
        for(const s of c.steps){
          if(s.kind!=="strike" || s.event.sourceVisible===false) continue;
          const {unitId, targetId, from, to}=s.event;
          const [q,r]=from.split(",").map(Number), [x,y]=to.split(",").map(Number);
          const distance=Math.max(Math.abs(q-x),Math.abs(r-y),Math.abs(q+r-x-y));
          if(distance>c.baseUnits.get(unitId).range) throw Error("Out of range shot");
          if(distance<3) continue;
          count++;
          v.applyCinemaPosesAndRigs(s.start+s.muzzleAt);
          const gun=v.unitVisuals.get(unitId).root, target=v.unitVisuals.get(targetId).root;
          if(gun.scale.x>.3 || gun.position.distanceTo(target.position)<5)
            throw Error("Oversized models or collapsed firing distance");
          if(clearance===null && [unitId,targetId].every(id=>c.baseUnits.get(id).cls==="tank")){
            const dx=gun.position.x-target.position.x, dz=gun.position.z-target.position.z;
            const step=Math.hypot(dx,dz)/distance;
            clearance=1-(radius(unitId)+radius(targetId))/step;
            if(!(clearance>.5 && clearance<1)) throw Error("Insufficient space in adjacent hexes");
          }
          for(const [actor, point] of [[gun,s.path[0]],[target,s.path.at(-1)]]){
            const p=actor.position;
            if(Math.hypot(p.x-point.x,p.z-point.z)>.01)
              throw Error("Firing before move completed for "+unitId+" vs "+targetId);
          }
        }
        if(clearance===null || count<2) throw Error("Missing long-range engagements");
    }""")
    print("PASS  Firing distances, adjacent tank clearance and arrival before firing", flush=True)
    duration = ev("c.film.duration")
    assert ev("""()=>{
      if(game.clipSummary(c.clip).duration!==c.film.duration ||
         game.playback.duration!==c.film.duration || game.playback.speed!==1)return false;
      return [2,4,.25,.5,1].every(speed=>{
        game.cyclePlaybackSpeed();
        return game.playback.speed===speed && game.playback.elapsed===0;
      });
    }""")
    ev("""async ()=>{
        const {secondsAt,stepAt}=await import('./field/replayClock.js');
        const {worldMetre}=await import('./field/scale.js');
        window.sec=i=>secondsAt(c.reviewClock,i);
        for(const [t,i] of c.reviewClock){
          if(Math.abs(sec(i)-t)>1e-6 || Math.abs(stepAt(c.reviewClock,t)-i)>1e-6)
            throw Error("Non-invertible clock");
        }
        for (const shot of c.film.shots) {
          if (["impact","gun"].includes(shot.kind) &&
              shot.at+shot.length<sec(shot.s.start+shot.s.impact))
            throw Error("Camera left before impact");
        }
        let legs=0;
        for(const s of c.steps){
          if(!['move','retreat','moveGroup'].includes(s.kind))continue;
          for(const path of s.groupPaths??[s]){
            const u=c.baseUnits.get(path.unitId??s.event.unitId);
            const limit=u.method==="leg"?3.5:u.cls==="recon"?9:6.5;
            const dt=sec(s.start+s.duration)-sec(s.start);
            if(!(dt>0 && path.total/worldMetre/dt<=limit+.001)) throw Error("Movement too fast");
            legs++;
          }
        }
        if(!legs)throw Error("No movement recorded");
    }""")
    print(f"PASS  Distance-based pacing ({duration:.2f}s at 1x)",flush=True)
    assert ev("""async ()=>{
        const {mixEffects, rate}=await import('./field/foley.js');
        const a=mixEffects(c.film,c.soundCues), b=mixEffects(c.film,c.soundCues);
        return a.length===Math.ceil(c.film.duration*rate) && a.some(x=>x>.25)
          && a.every((x,i)=>x===b[i] && Number.isFinite(x) && Math.abs(x)<=1);
    }""")
    print("PASS  Repeatable replay audio",flush=True)
    ev("""async ()=>{
        const {metre,worldMetre}=await import('./field/scale.js');
        const {hinge}=await import('./field/tracks.js');
        const {distanceAt}=await import('./field/simulation/motion.js');
        const leg=c.steps.find(s=>s.kind==="move" && c.baseUnits.get(s.event.unitId)?.archetype==="m10")
          ?? c.steps.find(s=>s.kind==="move" && v.unitVisuals.get(s.event.unitId)?.rig.tracks);
        if (!leg) throw Error("No tracked movement in review");
        const unit=v.unitVisuals.get(leg.event.unitId);
        const drive=unit.rig.tracks, mesh=drive.mesh;
        const pose=f=>{
          v.updateCinema(sec(leg.start+f*leg.duration));
          return [...mesh.instanceMatrix.array];
        };
        const first=pose(.3), t0=drive.travel.slice();
        const second=pose(.31), t1=drive.travel.slice();
        const fraction=f=>distanceAt(f*leg.duration,leg.duration,leg.ramp);
        const metres=leg.total*(fraction(.31)-fraction(.30))/worldMetre;
        if(Math.abs((t1[0]+t1[1]-t0[0]-t0[1])/2-metres)>1e-5)
          throw Error("Belt travel not coupled to hull distance");
        let planted=0;
        for(let i=0;i<mesh.count;i++){
          const k=i*16, next=(Math.floor(i/drive.count)*drive.count+(i+1)%drive.count)*16;
          const span=Math.hypot(first[k+14]-first[next+14],first[k+13]-first[next+13])/metre;
          if(Math.abs(span-drive.pitch)>.02) throw Error("Detached shoe "+i);
          if(first[k+5]>.999 && second[k+5]>.999 &&
            Math.abs((second[k+14]-first[k+14])/metre+metres)<.001)planted++;
        }
        if(planted<8)throw Error("Ground run slides under hull");
        if(!pose(.3).every((x,i)=>x===first[i]))throw Error("Seek changed track phase");
        drive.update(0,.4);
        if(!(drive.travel[0]>0 && drive.travel[1]===-drive.travel[0]))
          throw Error("Pivot turn needs counter-rotation");
        const p={},q={};
        hinge(drive.loop,-drive.pitch,p);
        hinge(drive.loop,drive.loop.length-drive.pitch,q);
        if(Math.hypot(p.y-q.y,p.z-q.z)>1e-6)throw Error("Loop seam");
        v.updateCinema(0);
    }""")
    print("PASS  Linked shoes, ground contact, pivot turn and reverse seek",flush=True)
    count = math.ceil(duration*FPS)
    assert ev("""async () => {
        const {sampleFilm}=await import('./field/director.js');
        let previous=-1;
        for(let i=0;i<=1000;i++){
          const now=sampleFilm(c.film,c.film.duration*i/1000).time;
          if(now<previous) return false;
          previous=now;
        }
        return Math.abs(previous-c.duration)<1e-6;
    }""")
    ev("""window.sample=seconds=>{
        v.updateCinema(seconds);
        return JSON.stringify(dbg.getCinemaSceneSnapshot());
    }""")
    assert ev("""()=>{let times=c.film.shots.map(s=>s.at+s.length*.41);
        let first=times.map(sample);
        return times.map((t,i)=>[t,i]).reverse().every(([t,i])=>sample(t)===first[i]);
    }"""), "Camera, units or effects changed after reverse seek"
    print("PASS  Chronology, hidden fire and reverse seeks", flush=True)
    # The v24 fixture assumes a particular scripted infantry hit and a later
    # 10 -> 5 -> 1 retreat. The 68 m map produces a different engagement.
    if os.getenv("IFC_METRIC") == "1" and not output:
        check_metric_review(page, ev, errors)
        return
    assert ev("""()=>{
        const strike=c.film.shots.find(s=>s.kind==="impact"&&c.baseUnits.get(s.id)?.cls==="infantry");
        const soldiers=v.unitVisuals.get(strike.id).rig.soldiers;
        const pose=time=>{
            v.updateCinema(time);
            return soldiers.map(m=>{
                const {boot,calf}=m.leftLeg.joints;
                if(!m.leftLeg.flex.visible || m.leftLeg.straight.visible ||
                   Math.abs(m.leftLeg.position.y+boot.position.y-.039)>.002 ||
                   !Number.isFinite(calf.rotation.x)) throw Error("Invalid planted foot");
                return [m.upper.position.y,calf.rotation.x,boot.position.z];
            });
        };
        const hit=strike.s.start+strike.s.impact;
        const start=pose(sec(hit-.03)), down=pose(sec(hit)+.34);
        if(!down.every((p,i)=>p[0]<start[i][0]-.08)) throw Error("No infantry reaction");
        v.updateCinema(0);
        if(soldiers.some(m=>m.leftLeg.flex.visible)) throw Error("Lingering close-up rig");
        return JSON.stringify(pose(sec(hit)+.34))===JSON.stringify(down);
    }""")
    print("PASS  Infantry cover, planted feet and pose reset", flush=True)
    # Revisit a gunner after a cut to the squad and a trip to the overview.
    # Sample the canvas immediately on render, before Chromium clears it.
    ev("""()=>{
        const canvas=document.createElement('canvas');
        canvas.width=320;
        canvas.height=144;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        const gl=v.renderer.getContext();
        function frame(time){
          v.updateCinema(time);
          v.render();
          if(gl.getError()!==gl.NO_ERROR) throw Error("Replay WebGL error");
          if(v.composer.readBuffer.depthTexture!==v.optics.uniforms.zBuffer.value)
            throw Error("Wrong depth texture after replay cut");
          ctx.drawImage(game.canvas,0,0,320,144);
          const pixels=ctx.getImageData(0,0,320,144).data;
          let dark=0;
          for(let i=0;i<pixels.length;i+=4)
            if(pixels[i]+pixels[i+1]+pixels[i+2]<21)dark++;
          if(dark>320*144*.15) throw Error("Black regions in replay at "+time);
          return pixels;
        }
        const lights=()=>JSON.stringify([v.sun.color, v.hemi.color, v.scene.fog.color,
            v.sun.intensity,v.hemi.intensity]);
        const before=lights();
        const gun=c.film.shots.find(s=>s.kind==="gun").s;
        const impact=c.film.shots.find(s=>s.kind==="impact").s;
        const infantry=c.film.shots.find(s=>s.kind==="impact"&&c.baseUnits.get(s.id).cls==="infantry").s;
        const gunTime=sec(gun.start+gun.muzzleAt-.04), blastTime=sec(impact.start+impact.impact+.12);
        const first=frame(gunTime);
        if(lights()!==before) throw Error("Film lights leaked into tactical view");
        const plume=v.battlefieldRoot.children.find(o=>o.geometry?.attributes?.pose);
        if(!plume || v.camera.zoom<=1) throw Error("Missing directed camera or effects");
        window.testPlume=plume;
        const blast=frame(blastTime);
        if(!plume.visible || plume.geometry.drawRange.count<60 ||
           v.projectiles.some(s=>s.mesh.visible) || v.blasts.some(s=>s.mesh.visible))
          throw Error("Incorrect impact layers");
        const pose=()=>JSON.stringify(plume.geometry.attributes.pose.array.slice(
            0,plume.geometry.drawRange.count/6*16));
        const particles=pose();
        frame(16.14);
        const repeated=frame(blastTime);
        if(pose()!==particles ||
           blast.reduce((sum,x,i)=>sum+Math.abs(x-repeated[i]),0)>blast.length)
          throw Error("Impact changed after a reverse seek");
        frame(gunTime);
        const close=[...v.unitVisuals.values()].filter(u=>u.rig.detail?.full[0].visible);
        if(!close.length || close.some(u=>u.rig.detail.proxy.some(m=>m.visible)))
          throw Error("Mixed full and proxy armour");
        frame(2.67);
        frame(10);
        const squad=frame(sec(infantry.start+infantry.impact+.34));
        frame(.3);
        const revisit=frame(gunTime);
        let change=0, error=0;
        for(let i=0;i<first.length;i++){
          change+=Math.abs(first[i]-squad[i]);
          error+=Math.abs(first[i]-revisit[i]);
        }
        if(change/first.length<5) throw Error("Replay shots blank or identical");
        if(error/first.length>1) throw Error("Replay frame changed after seeking");
    }""")
    print("PASS  High graphics, scene depth and repeatable rendered frames", flush=True)
    if output:
        # Use exactly the game's fixed-clock frames and sound effects, without HUD.
        for i in range(count):
            frame = work / f"{i:04d}.jpg"
            data = ev("""t=>{v.updateCinema(t);v.render();
              return game.canvas.toDataURL("image/jpeg",.97).split(',')[1]}""", i/FPS)
            frame.write_bytes(base64.b64decode(data))
        audio = ev("""async () => {
            const {mixEffects}=await import('./field/foley.js');
            const bytes=new Uint8Array(mixEffects(c.film,c.soundCues).buffer);
            let s='';
            for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
            return btoa(s);
        }""")
        (work / 'audio.f32').write_bytes(base64.b64decode(audio))
        encode(work,output)
    page.locator('[aria-label="Seek replay"]').tap()
    assert ev("game.playback.paused && Math.abs(game.playback.elapsed-c.film.duration/2)<.2")
    page.get_by_test_id("switch-camera").tap()
    ev("game.syncPlaybackVisuals()")
    ev("v.render()")
    assert ev("!c.directed && v.camera.zoom===c.cameraZoom && !testPlume.visible")
    page.get_by_test_id("switch-camera").tap()
    ev("game.syncPlaybackVisuals()")
    assert ev("c.directed && v.camera.zoom>1")
    page.get_by_test_id("skip-cinema").tap()
    assert ev("v.cinema===null && v.camera.zoom===c.cameraZoom && saved===JSON.stringify(dbg.getState())")
    assert ev("Array.from(v.unitVisuals.values()).every(u=>u.root.scale.x===1)")
    ev("""()=>{
        const models=[...v.unitVisuals.values()].filter(u=>u.rig.detail);
        const geometry=models.map(u=>u.rig.detail.full.map(m=>[m.geometry,m.material]));
        const cam=v.camera, old=cam.clone(), target=v.controls.target.clone();
        v.controls.target.copy(models[0].root.position);
        if(!models.length)throw Error("Missing armour");
        for(const [distance,zoom] of [[15,1],[6.2,1],[5.8,1],[3,2],[1,4],[15,1]]){
          cam.position.copy(models[0].root.position);
          cam.position.z+=distance;
          cam.zoom=zoom;
          cam.lookAt(models[0].root.position);
          cam.updateProjectionMatrix();
          v.render();
          models.forEach(({rig},i)=>{
            if(rig.detail.proxy.some(m=>m.visible) ||
              rig.detail.full.some((m,j)=>!m.visible || m.geometry!==geometry[i][j][0] ||
                m.material!==geometry[i][j][1]))throw Error("Model changed during zoom");
          });
        }
        cam.copy(old);
        v.controls.target.copy(target);
    }""")
    print("PASS  Stable geometry and materials across six zooms",flush=True)
    check_damage(ev)
    check_squads(ev)
    check_range(ev)
    assert not errors, errors
    print("PASS  Touch scrub, view switch, skip and unchanged battle state", flush=True)


def check_metric_review(page, ev, errors):
    assert ev("""()=>{
        if(c.film.duration!==60)throw Error("Metric clock");
        const frames=[0,10.25,20.6,36,45,59.99];
        const sampleSquads=t=>{
          v.updateCinema(t);
          const poses=[];
          for(const [id,u] of c.runtimeUnits) {
            const rig=v.unitVisuals.get(id).rig;
            if(!rig.soldiers.length) continue;
            if(rig.soldiers.filter(m=>m.active).length!==u.strength ||
               rig.muzzles.length!==u.strength) throw Error("Unexpected squad count");
            for(const man of rig.soldiers) {
              if(!man.head.matrixWorld.elements.every(Number.isFinite)) throw Error("Invalid joints");
              poses.push(...man.head.matrixWorld.elements);
            }
          }
          if(!poses.length)throw Error("Missing infantry");
          return JSON.stringify(poses);
        };
        const before=frames.map(sampleSquads);
        if(!frames.map((t,i)=>[t,i]).reverse().every(([t,i])=>sampleSquads(t)===before[i]))
          throw Error("Metric infantry seek drift");
        const shot=c.steps.find(s=>s.kind==="strike" && s.event.sourceVisible);
        v.updateCinema(shot.start+shot.impact+.03);
        v.render();
        if(v.renderer.getContext().getError())throw Error("WebGL error");
        return true;
    }""")
    page.get_by_test_id("skip-cinema").tap()
    assert ev("v.cinema===null && saved===JSON.stringify(dbg.getState())")
    check_damage(ev)
    assert not errors, errors
    print("PASS  Metric roster, pose reversal, rendered impact and state preservation",flush=True)


def check_squads(ev):
    ev("""async()=>{
        const {secondsAt}=await import("./field/replayClock.js");
        dbg.autoPlotWegoPlayer();
        if(!dbg.executeWego(true).ok)throw Error("Third turn");
        const saved=JSON.stringify(dbg.getState());
        const id=8;
        const visual=v.unitVisuals.get(id);
        const men=visual.rig.soldiers;
        const check=n=>{
          if(men.filter(m=>m.active).length!==n || visual.rig.muzzles.length!==n ||
             men.some(m=>!m.group.visible || !m.head.matrixWorld.elements.every(Number.isFinite)))
            throw Error("Wrong squad count or invalid joints at "+n);
        };
        check(1);
        dbg.watchTurnReview();
        const review=v.cinema;
        const hits=review.steps.filter(s=>s.event?.targetId===id && s.event.casualties>0);
        const [first,second]=hits.map(s=>secondsAt(review.reviewClock,s.start+s.impact));
        const pose=(t,n)=>{
          v.updateCinema(t);
          check(n);
          const u=review.runtimeUnits.get(id);
          if(u.strength!==n)throw Error("Incorrect combat strength");
          return men.map(m=>m.head.getWorldPosition(v.camera.position.clone()));
        };
        pose(first-.01,10);
        const middle=pose(first+.44,5);
        const after=pose(first+1.5,5);
        const other=pose(second-.01,5);
        const close=pose(second+1.5,1);
        const end=pose(second+5,1);
        if(after[9].distanceTo(middle[9])<.008 ||
           after[9].distanceTo(other[9])>1e-6 ||
           after[0].distanceTo(other[0])<.5 ||
           close[1].distanceTo(end[1])>1e-6 ||
           end[1].distanceTo(end[9])<.5)throw Error("Lost a fallen soldier during retreat");
        for(let j=1;j<10;j++) {
          const clearance=end[j].y-v.filmGround(end[j]);
          if(clearance<-.005 || clearance>.042)throw Error("Head height "+j+" "+clearance);
        }
        pose(first-.01,10);
        if(pose(first+.44,5).some((p,i)=>p.distanceTo(middle[i])>1e-6))
          throw Error("Fall changed after rewind");
        dbg.skipPlayback();
        check(1);
        if(saved!==JSON.stringify(dbg.getState()))throw Error("Replay changed casualties");
        const fallen=JSON.stringify(v.squads.save());
        game.returnToTitle();
        if(!game.continueGame())throw Error("Failed to resume");
        const restored=v.unitVisuals.get(id);
        if(restored.rig.muzzles.length!==1 || restored.rig.soldiers.filter(m=>m.group.visible).length!==10 ||
           JSON.stringify(v.squads.save())!==fallen)throw Error("Casualty locations missing on resume");
        // A final loss keeps dressed figures on the ground, including in a wipeout.
        const unit=game.engine.getUnit(id);
        unit.strength=0;
        game.refreshView();
        v.squads.pose(restored,unit,v.elapsed+2);
        if(restored.rig.muzzles.length || !restored.body.visible ||
           restored.rig.soldiers.some(m=>!m.group.visible || m.active || m.upper.position.y>.13) ||
           restored.meshEntries.some(({mesh})=>mesh.material===v.wreckMaterial))
          throw Error("Destroyed infantry replaced with vehicle wreck");
    }""")
    print("PASS  Ten to five to one, two retreats, rewind, save recovery and final loss",flush=True)


def check_damage(ev):
    ev("""async()=>{
        const {softGround}=await import("./field/ruts.js");
        for(const p of v.landscape.crossings)
          if(softGround(v.landscape,p.x,p.z))throw Error("Mud on bridge deck");
        const tree=v.damage.sites.find(s=>s.destructible==="tree");
        const fence=v.damage.sites.find(s=>s.destructible==="fence");
        const lot=v.landscape.lots.find(s=>Math.hypot(s.x-tree.x,s.z-tree.z)>3);
        const drive=c.clip.initialUnits.find(u=>!u.side && v.unitVisuals.get(u.id)?.rig.tracks);
        const clip={...c.clip,round:0,id:"damage-test",visibleUnitIds:[]};
        const point=s=>v.camera.position.clone().set(s.x,s.y,s.z);
        const sweep=(s,start)=>({
          kind:"move",event:{unitId:drive.id},start,duration:1,total:1,
          path:[point(s).setX(s.x-.5),point(s).setX(s.x+.5)]});
        const blast=(s,start,support)=>{
          const p=point(s);
          if(!support)p.x+=.72;
          return {kind:"strike",event:{sourceVisible:false,support,outcome:"penetration"},
                  start,impact:.5,path:[p,p]};
        };
        const old=v.elapsed, target=v.controls.target.clone();
        v.controls.target.copy(point(tree));
        v.cinema={clip,reviewClock:[[0,0],[10,10]]};
        const seek=t=>{v.elapsed=t;v.damage.update();v.ruts.update();return v.damage.state};
        const enemy={...clip,initialUnits:[{...drive,side:1}],id:"unseen"};
        v.ruts.record(enemy,[sweep(tree,0)]);
        v.cinema.clip=enemy;
        if(seek(10).size || v.ruts.count)throw Error("Hidden movement leaked");
        v.cinema.clip=clip;
        v.ruts.record(clip,[sweep(tree,1),sweep(fence,2),blast(lot,3,false),
                            blast(lot,5,true),blast(tree,7,true)]);
        if(seek(0).size || v.ruts.count)throw Error("Future tracks leaked");
        const falling=seek(1.8).get(tree);
        if(!(falling?.fall>0 && falling.fall<1 && v.ruts.count>0))throw Error("Tank contact");
        if(seek(3.49).has(lot) || seek(3.5).get(lot)?.stage!==1 ||
           seek(5.5).get(lot)?.stage!==2)throw Error("Building damage timing");
        const after=seek(10), count=v.ruts.count;
        if(!after.get(tree)?.broken || after.get(fence)?.fall!==1)throw Error("Blast and fence");
        if(seek(0).size || v.ruts.count || seek(1.8).get(tree)?.tilt!==falling.tilt ||
           !seek(10).get(tree)?.broken || count!==v.ruts.count)throw Error("Damage rewind");
        v.cinema=null;
        v.elapsed=old;
        v.controls.target.copy(target);
        if(JSON.stringify(dbg.getState())!==saved)throw Error("Scenery changed simulation");
    }""")
    print("PASS  Track marks, hidden motion, tree fall, fence, blast, staged rubble and rewind",flush=True)


def check_range(ev):
    ev("""()=>{
        const [q,r]=dbg.stageWegoSkirmish().centreKey.split(",").map(Number);
        const engine=game.engine;
        const oldSave=structuredClone(engine.state);
        Object.assign(oldSave.units.find(u=>u.id===1), {range:1,spotting:2});
        const restored=engine.constructor.fromSaved(oldSave).getUnit(1);
        if(restored.range!==4 || restored.spotting!==4) throw Error("Old save retained obsolete ranges");
        const gun=engine.getUnit(1), target=engine.getUnit(12), scout=engine.getUnit(0);
        for(const u of engine.state.units) u.strength=0;
        Object.assign(gun,{q:q-2,r,strength:10,spotting:2});
        Object.assign(target,{q:q+2,r,strength:10});
        const canFire=()=>engine.canWegoFireAt(gun,target);
        const reason=()=>engine.attackBlockReason(gun.id,target.id);
        engine.refreshVision(0);
        if(canFire()) throw Error("Unspotted target");
        Object.assign(scout,{q:q+1,r:r+1,strength:10});
        engine.refreshVision(0);
        if(!canFire() || reason()!==null || !dbg.plotWegoAttack(1,12).ok ||
           dbg.getWegoOrders()[0]?.kind!=="attack") throw Error("Expected fire without advancing");
        target.q++;
        engine.refreshVision(0);
        if(canFire() || !reason()?.startsWith("Out of range")) throw Error("Shot beyond range");
        target.q--;
        engine.getTileAt(q,r).type="mountain";
        engine.refreshVision(0);
        if(canFire() || !reason()?.startsWith("Line of fire blocked")) throw Error("Obstructed shot");
    }""")
    print("PASS  Save upgrade, shared spotting, maximum range and blocked fire", flush=True)


def encode(work,output):
    subprocess.run(["ffmpeg","-v","error","-y","-framerate",str(FPS),"-i",str(work/"%04d.jpg"),
                    "-f","f32le","-ar","24000","-ac","1","-i",str(work/"audio.f32"),
                    "-c:v","libx264","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",
                    "-c:a","aac","-b:a","128k","-ar","48000",str(output)],check=True)


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--mp4",type=Path)
    args=parser.parse_args()
    handler=partial(LocalHandler,directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw, TemporaryDirectory() as temp:
        Thread(target=server.serve_forever,daemon=True).start()
        flags=["--enable-unsafe-swiftshader"]
        if os.getenv("EGL_PLATFORM")=="surfaceless":
            flags=["--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl","--disable-software-rasterizer"]
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=flags)
        try:
            run(browser.new_page(is_mobile=True,has_touch=True,viewport=dict(width=1280,height=720)),
                f"http://127.0.0.1:{server.server_port}/",args.mp4,Path(temp))
        finally:
            browser.close()
            server.shutdown()
