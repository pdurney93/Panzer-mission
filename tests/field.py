"""Integrated orders, save, replay and artillery. Run with Python Playwright."""
from smoke import LocalHandler, ROOT, manual_clock
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
import os
import shutil
from playwright.sync_api import sync_playwright


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda e: errors.append(e.stack))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.route("**/assets/index-*.js", manual_clock)
    page.set_default_timeout(120000)
    page.goto(url + "?metricGeometry=" + os.getenv("IFC_METRIC", "0"))
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    ev = page.evaluate
    ev("""()=>{
      window.dbg=__IRON_DEBUG__; window.v=game.view;
      dbg.startMission("havel-gate","standard");
      window.eng=game.engine;
      game.selectUnit(0); game.update(.02); v.render(); v.camera.updateMatrixWorld();
      window.copy=()=>eng.constructor.fromSaved(structuredClone(eng.state));
    }""")
    ev("""()=>{
      const e=copy(),o=e.ops,m=o.map,Index=m.buildings.constructor;
      const gun=e.getUnit(1),target=e.getUnit(2),wreck=e.getUnit(0);
      e.state.units=[gun,target];
      Object.assign(gun,{q:-2,r:14,post:null});
      Object.assign(target,{q:0,r:14,post:null});
      m.height=()=>0;
      const a=m.point(gun),b=m.point(target);
      const tile=e.getTileAt(-1,14);
      const wall={id:"test",kind:"building",tile,x:(a.x+b.x)/2,z:a.z,
                  base:0,top:5,halfWidth:4,halfLength:9,yaw:.2};
      tile.damage=0;
      m.buildings=new Index([wall]);
      const events=[],strength=target.strength;
      if(o.rules.metricGeometry){e.wegoSecond=55; o.rules.stoppageRate=1;}
      const result=e.applyStrike(gun,target,false,events);
      if(o.rules.metricGeometry) {
        if(e.getAttackRange(gun)!==0 || o.stoppage(gun)!==10) throw Error("Missing stoppage");
        e.state.round++;e.wegoSecond=0;
        if(o.stoppage(gun)!==5) throw Error("Stoppage clock");
        e.wegoSecond=5;
        if(!e.getAttackRange(gun))throw Error("Stuck weapon");
        o.repair(gun);
        if(gun.service)throw Error("Resupply failed to service weapon");
      }
      if(result.outcome!=="blocked" || tile.damage!==1 || target.strength!==strength ||
         events[0].obstacle!=="building" || !(events[0].flight>0 && events[0].rise>0) ||
         !events[0].targetPost || m.transmission(a,b)>=.5)throw Error("Wall contact");
      o.damage(tile,3);
      if(o.trace(gun,target).kind || m.transmission(a,b)!==1)throw Error("Wall never collapsed");
      Object.assign(wreck,{q:-1,r:14,strength:0,post:{x:0,z:0},archetype:"sherman"});
      tile.wrecks=1;
      e.state.units.push(wreck);
      if(o.trace(gun,target).kind!=="wreck" || m.transmission({...a,y:.7},{...b,y:.7})>=1)
        throw Error("Wreck shielding");
      e.state.units=[target];
      m.buildings=new Index([]);
      const offset=((b.x-wall.x)/2-5)/o.metres;
      target.post={x:-offset,z:0};target.suppression=0;
      o.blastAt(tile,{x:offset,z:0},events);
      if(!target.suppression) throw Error("Hex boundary stopped blast");
    }""")
    print("PASS  Direct hit, collapse, wreck shielding and cross-hex blast",flush=True)
    ev("""()=>{
      const legacy=copy(), metric=copy();
      metric.state.field.rules.metricGeometry=1;
      metric.rebuildIndex();
      const a=legacy.getUnit(1),b=metric.getUnit(1);
      const old=legacy.ops.map.body(a), now=metric.ops.map.body(b);
      if(Math.abs(now.halfLength*2-6.274)>.001 || (legacy.state.field.rules.metricGeometry===1 ? old.halfLength!==now.halfLength : old.halfLength<=now.halfLength))
        throw Error('Metric vehicle footprint or legacy compatibility');
      const restored=metric.constructor.fromSaved(structuredClone(metric.state));
      if(restored.state.field.rules.metricGeometry!==1 ||
         restored.ops.map.body(restored.getUnit(1)).halfLength!==now.halfLength)
        throw Error('Metric profile lost on restore');
    }""")
    print("PASS  Metric hull dimensions and legacy save compatibility",flush=True)
    def click(key):
        xy = ev("key=>dbg.screenPosition(key)", key)
        page.mouse.click(xy["x"], xy["y"])

    if os.getenv("IFC_METRIC")=="1":
        page.get_by_test_id("support-orders").click()
        group=page.get_by_role("group",name="Ammunition preference")
        group.get_by_role("button",name="HE",exact=True).click()
        assert ev("copy().getUnit(0).preferredRound==='HE'")
        assert ev("eng.fireEstimate(eng.getUnit(0),eng.getUnit(1),'clear',1,false).round==='HE'")
        group.get_by_role("button",name="Auto",exact=True).click()
        assert ev("eng.getUnit(0).preferredRound==null")
        page.locator(".fire-panel header button").click()
        print("PASS  Manual ammunition, forecast and save/load",flush=True)
    click("-2,15")
    page.get_by_text("Move M8 Greyhound here", exact=True).click()
    assert ev("game.wegoOrders.get(0).destination==='-2,15'")
    page.get_by_test_id("support-orders").click()
    page.get_by_text("Smoke ×3", exact=True).click()
    click("-2,14")
    assert ev("eng.state.field.pending.kind==='smoke' && eng.state.field.smoke===2")
    print("PASS  Shared destination and smoke orders from the map", flush=True)
    ev("""()=>{
      const a=copy(),b=copy(), orders=[...game.wegoOrders.values()];
      const x=a.executeWegoTurn(orders), y=b.executeWegoTurn(orders);
      if(JSON.stringify(x)!==JSON.stringify(y) || JSON.stringify(a.state)!==JSON.stringify(b.state))
        throw Error("Save/resume diverged");
      const both=a.getUnitsAt(-2,15);
      if(both.length!==2 || both[0].post.x===both[1].post.x)throw Error("Stack failure");
      if(!a.state.tiles.some(t=>t.smoke) || !x.events.some(ev=>ev.offmap==="smoke"))
        throw Error("Missing smoke");
      const reload=eng.constructor.fromSaved(a.state);
      if(reload.getUnitsAt(-2,15).length!==2 || reload.state.field.pending)
        throw Error("Invalid save");
      if(!dbg.executeWego(true).ok) throw Error("Execute failed");
      dbg.watchTurnReview();
      const c=v.cinema;
      const s=c.steps.find(x=>x.event?.offmap==="smoke");
      if(!s || s.event.sourceVisible) throw Error("Invalid smoke replay");
      game.seekReview(s.start+s.impact+.1); v.render();
      game.seekReview(0); game.seekReview(s.start+s.impact+.1); v.render();
      if(!c.soundCues.some(q=>q.kind==="incoming"))throw Error("Missing incoming sound");
    }""")
    for mode in ["free","ground","binocular","follow"]:
        page.get_by_test_id("replay-lens").click()
        assert ev("()=>{game.seekReview(1);const c=v.cinema;return c.free?'free':c.lens||'follow'}")==mode
    page.get_by_title("Next frame",exact=True).click()
    assert ev("game.playback.paused && Math.abs(game.playback.elapsed-1-1/24)<1e-6")
    ev("""()=>{
      dbg.skipPlayback();
    }""")
    print("PASS  WEGO stack, save determinism, persistent smoke and rewind",flush=True)
    ev("""()=>{
      const e=copy(),o=e.ops,t=e.getTileAt(-2,15);
      const u=e.getUnit(2),v=e.getUnit(0);
      const before=u.strength;
      o.blastAt(t,u.post,[]);
      if(u.strength>=before || u.team.filter(m=>m.status==="fit").length!==u.strength ||
         !t.drops?.length)throw Error("Blast casualties");
      if(o.canEnter(e.getUnit(1),t))throw Error("Overfilled stack");
      if(o.canEnter(e.getAliveUnits(1)[0],t))throw Error("Enemy stacking");
      const b=e.state.tiles.find(t=>t.bridge&&!o.units(t).length);
      const bridgeTest=copy();
      const deck=bridgeTest.ops.ground.crossings.find(d=>d.key===b.key);
      const squads=bridgeTest.getAliveUnits(0).filter(a=>a.cls==="infantry").slice(0,2);
      for(const unit of squads) {
        Object.assign(unit,{q:b.q,r:b.r});
        bridgeTest.ops.place(unit);
        if(Math.abs(unit.post.x*deck.dz-unit.post.z*deck.dx)>.001) throw Error("Off the deck");
      }
      if(Math.hypot(squads[1].post.x,squads[1].post.z)<.4)throw Error("Deck overlap");
      o.damage(b,4);
      if(e.movementCost(u,b)<20 || o.canEnter(v,b))throw Error("Broken bridge");
      const town=e.state.tiles.find(t=>t.type==="town");
      const limit=e.fortLimit(town),cost=e.movementCost(v,town);
      o.damage(town,3);
      if(e.fortLimit(town)>=limit || e.movementCost(v,town)<=cost)throw Error("Rubble");
      v.parts.push("gun");
      if(e.getAttackRange(v)!==0)throw Error("Gun damage");
      o.repair(v);
      if(!e.getAttackRange(v)) throw Error("Gun repair");
      const re=e.constructor.fromSaved(e.state);
      if(re.getTile(b.key).damage!==4 || !re.getTile(t.key).drops) throw Error("Damage lost on load");
      if(o.rules.metricGeometry) {
        const a=copy(),tank=a.getUnit(1),ops=a.ops;
        ops.rules.parts=["crew"];
        const movement=a.movementAllowance(tank);
        ops.losses(tank,{casualties:1,outcome:"penetration",facingZone:"front"},ops.tile(tank),[]);
        if(a.movementAllowance(tank)!==movement-1 || ops.map.observers(tank).length!==1)
          throw Error("Missing driver penalty");
        tank.parts.push("gun");
        ops.repair(tank);
        const resumed=a.constructor.fromSaved(a.state).getUnit(1);
        if(resumed.parts.length || resumed.crew.find(s=>s.role==="driver").status!=="wounded")
          throw Error("Resupply or reload silently replaced an injured driver");
      }
      const legacy=structuredClone(eng.state);delete legacy.field;
      if(e.constructor.fromSaved(legacy).ops)throw Error("Legacy mode lost");
    }""")
    print("PASS  Capacity, crew, wrecked crossing, rubble and repair",flush=True)
    if os.getenv("IFC_METRIC")=="1":
        ev("""()=>{
          dbg.startMission("havel-gate","standard");
          if(game.engine.ops.request(2,"-2,15","he") || !dbg.executeWego(true).ok)
            throw Error("HE order");
          dbg.watchTurnReview();
          const first=v.cinema.steps.find(s=>s.event?.excavated);
          if(!first)throw Error("No crater event");
          const seek=t=>{game.seekReview(t);v.ruts.update();return v.ruts.displaced};
          const at=first.start+first.impact+.01;
          const n=seek(at);
          if(!n || seek(0)!==0 || seek(at)!==n)throw Error("Irreversible shell hole");
          dbg.skipPlayback();
          v.ruts.update();
          if(!v.ruts.displaced)throw Error("Shell hole lost after playback");
        }""")
        print("PASS  HE impact and reversible terrain mesh",flush=True)
    ev("""()=>{
      game.turnMode="sequential";
      dbg.startMission("havel-gate","standard");
      const e=game.engine;
      if(!e.executeMove(0,"-2,15").ok || e.getUnitsAt(-2,15).length!==2)
        throw Error("Sequential sharing");
      if(e.ops.request(2,"-2,15","he")) throw Error("HE request");
      const save=e.constructor.fromSaved(e.state);
      const x=e.endPlayerTurn(),y=save.endPlayerTurn();
      if(JSON.stringify(x)!==JSON.stringify(y) || !x.events.some(m=>m.offmap==="he") ||
         !x.events.some(m=>m.collateral)) throw Error("Sequential HE");
      if(e.ops.rules.metricGeometry) {
        const holes=s=>s.tiles.flatMap(t=>t.shellHoles??[]);
        const re=e.constructor.fromSaved(e.state);
        if(!holes(e.state).length || JSON.stringify(holes(e.state))!==JSON.stringify(holes(re.state)))
          throw Error("HE terrain lost on load");
      }
      game.view.applyEvents(x.events,e);game.update(.1);v.render();
    }""")
    assert not errors, errors
    print("PASS  Sequential move, HE friendly fire and save continuation",flush=True)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(LocalHandler,directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=[
            "--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl","--disable-software-rasterizer"])
        exercise(browser.new_page(viewport={"width":1280,"height":720}),f"http://127.0.0.1:{server.server_port}/")
        browser.close()
