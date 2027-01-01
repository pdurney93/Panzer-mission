"""Browser smoke checks. Run with Python Playwright and Chromium installed."""
from http.server import SimpleHTTPRequestHandler
import mimetypes
import os
from pathlib import Path
import shutil
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://ifc.local/"
MISSIONS = (
    "havel-gate", "elbe-crossing", "spree-heights",
    "seelow-counterstroke", "spremberg-relief", "teltow-stand",
    "wolfheze-landing", "arnhem-bridge", "oosterbeek-perimeter", "driel-linkup",
    "omaha-draws", "carpiquet-airfield", "villers-bocage", "goodwood-bourguebus", "mont-ormel-pocket",
    "arnhem-ss-counterstroke", "oosterbeek-reduction", "best-corridor",
)
MIME_TYPES = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".html": "text/html",
    ".ttf": "font/ttf",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webm": "video/webm",
    ".bin": "application/octet-stream",
    ".txt": "text/plain",
    ".md": "text/plain",
}


class LocalHandler(SimpleHTTPRequestHandler):
    """Kept for callers importing LocalHandler; new main() serves from disk without an HTTP server."""

    def log_message(self, *args):
        pass


def chromium_args():
    """Use SwiftShader on CPU-only hosts unless the caller specifies Chromium flags."""
    override = os.environ.get("IFC_CHROMIUM_ARGS")
    if override:
        return override.split()
    return ["--enable-unsafe-swiftshader"]


def disk_origin(page, root=ROOT, origin=ORIGIN):
    """Serve repo files from disk on one origin without a local HTTP server or route.fetch()."""
    base = Path(root).resolve()
    origin_base = origin.rstrip("/") + "/"

    def serve(route):
        url = route.request.url
        if not url.startswith(origin_base):
            route.abort()
            return
        rel = unquote(urlsplit(url[len(origin_base):]).path).lstrip("/") or "index.html"
        target = (base / rel).resolve()
        if not str(target).startswith(str(base) + "/") or not target.is_file():
            route.fulfill(status=404, body=b"not found", content_type="text/plain")
            return
        ctype = MIME_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        route.fulfill(status=200, body=target.read_bytes(), content_type=ctype)

    page.route("**/*", serve)


def manual_clock(route):
    """Step the render loop explicitly so tests work on GPU-less machines (reads bundle from local disk)."""
    if route.request.url.startswith(ORIGIN):
        code = (ROOT / "assets" / Path(urlsplit(route.request.url).path).name).read_text(encoding="utf-8")
    else:
        code = route.fetch().text()
    assert code.count("this.loop.start(),") == 1
    code = code.replace("this.loop.start(),", "(window.game = this),")
    route.fulfill(status=200, body=code, content_type="text/javascript")


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.on("console", lambda m: errors.append(m.text)
            if m.type == "error" or "GL_INVALID" in m.text else None)
    page.set_default_timeout(120000)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url + ("?metricGeometry=1" if os.getenv("IFC_METRIC") == "1" else "?metricGeometry=0"))
    page.wait_for_function("window.__IRON_DEBUG__ != null")
    ev = page.evaluate
    ev("window.dbg = __IRON_DEBUG__; window.v = game.view")
    ev("if (game.software) dbg.setQualityMode('high')")

    def check(expression):
        if not ev(expression):
            raise AssertionError(expression)

    page.locator(".home nav button").filter(has_text="Field manual").click()
    check("dbg.getModal()==='help'")
    assert page.get_by_text("Model credits", exact=True).count() == 1
    page.keyboard.press("Escape")
    page.locator(".home nav button").filter(has_text="Campaigns").click()
    page.locator('[data-testid="start-game"]').click()
    check("dbg.getPhase()==='playing' && dbg.getState().turnMode==='wego'")
    check("dbg.getCampaignSession() && game.reachableKeys.length")
    ev("window.saved=JSON.stringify(dbg.getState()); window.pos=__gameProbe()")
    page.locator(".field-tools button").first.click()
    check("v.inspecting")
    ev("""async () => {
        await Promise.all(v.battlefieldTextures.map(t => t.userData.pending?.decode?.()));
        game.update(.02);
        v.render();
    }""")
    check("v.renderer.getContext().getError() === 0")
    check("v.getRenderStats().triangles > 1000")
    page.keyboard.press("ArrowRight")
    check("game.inspection.unit===1")
    page.keyboard.press("Escape")
    check("!v.inspecting && Math.abs(pos.distance-__gameProbe().distance)<.001")
    check("saved===JSON.stringify(dbg.getState())")
    ev("""v.camera.updateMatrixWorld();
       window.dest=game.reachableKeys.find(k => {
          const q=dbg.screenPosition(k);
          return q.x>315 && q.x<940 && q.y>180 && q.y<570 && k!=='-2,14';
       });""")
    check("dest")
    point = ev("dbg.screenPosition(dest)")
    check("dbg.pickHexAt(dbg.screenPosition(dest).x,dbg.screenPosition(dest).y)?.key===dest")
    page.mouse.click(point["x"], point["y"])
    check("dbg.getWegoOrders().length===1")
    check("saved===JSON.stringify(dbg.getState())")
    check("dbg.executeWego(true).ok")
    check("dbg.getState().round===2 && dbg.getLastTurnReview().events.length>0")
    ev("dbg.watchTurnReview()")
    check("dbg.getCinema()")
    ev("dbg.skipPlayback(); game.returnToTitle(); game.continueGame()")
    check("dbg.getState().round===2 && dbg.getPhase()==='playing'")
    print("PASS  Camera, rendering, WEGO plotting, review and save continuation", flush=True)
    bridge_count = 0
    for mission in MISSIONS:
        ev("id => dbg.startMission(id, 'standard')", mission)
        assert ev("dbg.getState().scenarioId") == mission
        check("dbg.getBattlefieldStats().unitVisuals===dbg.getState().units.length")
        check("v.fieldSurface.geometry.attributes.position.array.every(Number.isFinite)")
        bridge_count += check_landscape(ev)
        if mission == "villers-bocage":
            check_infantry_inspection(ev)
        check("dbg.executeWego(true).ok && dbg.getState().round===2")
        print("PASS ", mission, flush=True)
    print("PASS ",bridge_count,"bridges, approach lanes and building plots",flush=True)
    ev("game.returnToTitle()")
    page.locator(".home nav button").filter(has_text="Single missions").click()
    ev("game.selectSkirmishMission('wolfheze-landing')")
    page.locator('[data-testid="title-turn-sequential"]').click()
    page.locator('[data-testid="start-game"]').click()
    check("game.activeTurnMode==='sequential'")
    ev("dbg.finishTurnInstant()")
    check("dbg.getState().round===2")
    assert not errors, errors
    print("PASS  Sequential turn and browser error checks")


def check_infantry_inspection(ev):
    ev("""()=>{
    const selected=game.selectedId;
    const before=JSON.stringify(game.engine.state);
    const id=game.engine.getAliveUnits(0).find(u=>u.cls==="infantry").id;
    game.selectedId=id; game.inspectUnit(); v.render();
    const squad=v.unitVisuals.get(id);
    const men=squad.rig.soldiers.filter(m=>m.active);
    if(!squad.footShade.visible || squad.footShade.count<men.length ||
       !squad.footShade.instanceMatrix.array.every(Number.isFinite)) throw Error("Bad grounding");
    const pose=()=>JSON.stringify(men.map(m=>[...m.muzzle.matrixWorld.elements,m.upper.position.y]));
    const check=pose();v.render();
    if(check!==pose() || !men.every(m=>m.leftLeg.flex.visible)) throw Error("Inspect pose");
    game.inspectUnit();v.render();
    if(squad.footShade.visible || men.some(m=>m.leftLeg.flex.visible || m.shoulder.rotation.x!==0)
       || before!==JSON.stringify(game.engine.state)) throw Error("Restore");
    game.selectedId=selected;
  }""")


def check_landscape(ev):
    return ev("""async()=>{
      const engine=game.engine, map=v.landscape;
      const {profiles,metre,worldMetre,bridgeClear}=await import('./field/scale.js');
      v.render();
      const kits=new Map(), checked=new Set();
      function checkSurface(mesh) {
        if(!mesh.isMesh || checked.has(mesh.geometry))return;
        checked.add(mesh.geometry);
        for(const key of ["position","normal","color"]){
          const data=mesh.geometry.attributes[key];
          if(data && !data.array.every(Number.isFinite))throw Error("Invalid surface "+key);
        }
      }
      for(const {batch} of v.occluders)if(batch.userData.leaves)checkSurface(batch);
      for(const [id,{rig}] of v.unitVisuals){
        const unit=engine.getUnit(id);
        if(rig.model!==unit.archetype)throw Error("Incorrect model "+unit.archetype);
        const type=({cromwell:"sherman",tiger:"panther",firefly:"sherman",sexton:"priest",
          airborneJeep:"m8",daimler:"m8",sixPounder:"pak40",seventeenPounder:"pak40",
          shermanUK:"sherman"})[unit.archetype]??unit.archetype;
        if(unit.cls==="infantry"){
          rig.suspension.traverse(checkSurface);
          const active=rig.soldiers.filter(m=>m.active && m.group.visible);
          if(active.length!==unit.strength || rig.muzzles.length!==unit.strength ||
             rig.soldiers.some(m=>m.group.visible!==m.active))throw Error("Squad roster "+id);
          if(active.some(m=>![m.leftLeg,m.head,m.upper,m.rifle].every(part=>
             part.matrixWorld.elements.every(Number.isFinite))))throw Error("Infantry transform "+id);
        }
        if(rig.drive || ["m10","priest","wespe","m8","greyhound222","pak40"].includes(type)){
          const {suspension,turret,gun,recoilSlide,muzzle}=rig;
          if(turret.parent!==suspension || gun.parent!==turret ||
             recoilSlide.parent!==gun || muzzle.parent!==recoilSlide)
            throw Error("Broken gun articulation "+type);
          for(const group of [suspension,turret,recoilSlide]){
            const shape=group.children.find(m=>m.isMesh)?.geometry;
            if(!shape || !shape.attributes.position.array.every(Number.isFinite) ||
               !shape.attributes.normal.array.every(Number.isFinite))
              throw Error("Invalid vehicle mesh "+type);
            if(group===recoilSlide){
              shape.computeBoundingBox();
              if(Math.abs(shape.boundingBox.max.z-muzzle.position.z)>.001)
                throw Error("Detached muzzle "+type);
            }
          }
        }
        if(!profiles[type]) continue;
        const [length,width,overall]=({
          daimler:[3.96,2.69,null],
          airborneJeep:[3.33,1.575,null],
          tiger:[6.316,3.72,8.45],
          cromwell:[6.35,2.91,6.42],
          sexton:[5.78,2.715,5.865],
          firefly:[profiles.sherman[0],profiles.sherman[1],7.849],
        })[rig.model] ?? profiles[type];
        const hull=rig.suspension.children.find(o=>o.isMesh).geometry;
        hull.computeBoundingBox();
        const {min,max}=hull.boundingBox;
        const forward=rig.turret.position.z+rig.gun.position.z+rig.muzzle.position.z-min.z;
        if(Math.abs((max.z-min.z)/metre-length)>.001 ||
           Math.abs((max.x-min.x)/metre-width)>.001 ||
           (overall!==null && Math.abs(forward/metre-overall)>.001))
          throw Error("Vehicle scale mismatch "+rig.model+" "+[(max.z-min.z)/metre,(max.x-min.x)/metre,forward/metre]);
        if(rig.model==="airborneJeep" && (rig.wheels.length!==4 ||
            Math.abs((rig.wheels[2].position.z-rig.wheels[0].position.z)/metre-2.032)>.001))
          throw Error("Jeep wheelbase");
        if(rig.drive && rig.wheels.length!==({cromwell:10,tiger:16,sexton:12})[rig.model])
          throw Error("Wrong axle count "+rig.model);
        const axles={panzer4:8,sherman:6,panther:8,pershing:6}[type];
        if(!["m8","greyhound222"].includes(type)){
          const t = rig.tracks;
          if(!t || !t.mesh.isInstancedMesh || t.mesh.count!==2*t.count ||
             t.count<50 || t.count>130 || !t.mesh.instanceMatrix.array.every(Number.isFinite))
            throw Error("Incomplete track drive "+type);
          if(Math.abs(t.count*t.pitch-t.loop.length)>1e-6 ||
             Math.abs(Math.min(...t.loop.points.map(p=>p.y))-.037)>.001)
            throw Error("Belt closure or ground height "+type);
          if(!rig.drive && ["m10","priest"].includes(type) &&
             (!t.gear || t.gear.length!==17 || rig.wheels.some(w=>w.visible)))
            throw Error("Missing suspension trucks "+type);
        }
        if(axles && !rig.drive){
          const [body,top,tube,...pairs]=rig.detail.full;
          if(top.parent!==rig.turret || tube.parent!==rig.recoilSlide ||
              body.parent!==rig.suspension || pairs.length!==2*(axles+2)+(type==="sherman"?1:0))
            throw Error("Incorrect articulation "+type);
          if(kits.has(type) && kits.get(type)!==body.geometry)
            throw Error("Duplicate chassis allocation "+type);
          kits.set(type,body.geometry);
          body.geometry.computeBoundingBox();
          tube.geometry.computeBoundingBox();
          const box=body.geometry.boundingBox;
          if(rig.detail.full.some(m=>!m.visible) || rig.detail.proxy.some(m=>m.visible))
            throw Error("Wrong armour geometry on the map "+type);
          const reach=rig.turret.position.z+rig.gun.position.z+
            tube.geometry.boundingBox.max.z-body.position.z-box.min.z;
          if(Math.abs(reach/metre-overall)>.004) throw Error("Imported gun reach "+type);
          const actualWidth=type==="panzer4"?3.29:width;
          if(Math.abs((box.max.z-box.min.z)/metre-length)>.004 ||
             Math.abs((box.max.x-box.min.x)/metre-actualWidth)>.004 ||
             box.min.y<0 || box.min.y>.4*metre ||
             Math.abs(tube.geometry.boundingBox.max.z-rig.muzzle.position.z)>.001)
            throw Error("Imported hull or muzzle out of scale "+type);
          if(rig.model==="firefly" && !tube.geometry.attributes.color) throw Error("Missing Firefly finish");
          if(!rig.detail.full.every(m=>(m===tube && rig.model==="firefly") || m.geometry.attributes.patina.count===
             m.geometry.attributes.position.count && m.geometry.index.count>0))
            throw Error("Missing surface data "+type);
        }
        if(!rig.wheels.every(w=>w.scale.y===w.scale.z))
          throw Error("Oval road wheel "+type);
      }
      if(!v.battlefieldRoot.children.some(m=>m.material?.map?.image?.src?.endsWith("/fern.webp")))
        throw Error("Missing grove geometry");
      const bridges=engine.state.tiles.filter(tile=>tile.bridge);
      const positions=v.fieldSurface.geometry.attributes.position;
      for(let i=1;i<positions.count;i+=241){
        const height=v.soilHeight(positions.getX(i),positions.getZ(i));
        if(!Number.isFinite(height)||Math.abs(height-positions.getY(i))>.0001)
          throw Error("Grass surface is detached from a terrain vertex");
      }
      for(const {body} of v.unitVisuals.values()){
        body.traverse(m=>{
          const p=m.geometry?.attributes.position;
          if(!p) return;
          if(!p.array.every(Number.isFinite)) throw Error("Invalid model coordinates");
        });
      }
      if(!bridges.length || bridges.length!==map.crossings.length) throw Error("Missing bridge");
      if(!map.lots.length || map.lots.some(l=>map.nearRoute(l.x,l.z,.54)||!Number.isFinite(l.y)))
        throw Error("Invalid building plot");
      for(const {root} of v.unitVisuals.values())
        root.traverse(mesh=>{if(mesh.layers.isEnabled(3)) throw Error("Actor in mirror layer")});
      for(const c of map.crossings){
        if(engine.state.field?.rules.metricGeometry===1 && map.height(c.x,c.z)>=0)
          throw Error("Filled river under deck "+c.key);
        const ends=[...map.routes].filter(([name,curve])=>name.startsWith(c.key+"/")&&map.roads.includes(curve));
        if(ends.length!==2) throw Error("Unexpected approach count "+c.key);
        const [a,b]=ends.map(([name])=>name.split('/')[1]);
        const forward=v.buildPathData([a,c.key,b],engine);
        const reverse=v.buildPathData([b,c.key,a],engine);
        if(forward.path.length<10 || Math.abs(forward.total-reverse.total)>.001)
          throw Error("Inconsistent bridge paths");
        let low=Infinity,high=-Infinity;
        for(const point of forward.path){
          const dx=point.x-c.x,dz=point.z-c.z;
          const along=dx*c.dx+dz*c.dz, across=dx*c.dz-dz*c.dx;
          low=Math.min(low,along);
          high=Math.max(high,along);
          if(!map.nearRoute(point.x,point.z,.001) || !Number.isFinite(point.y)||point.y<=.11)
            throw Error("Movement leaves road or enters water at "+c.key);
          if(Math.abs(along)<c.half && (Math.abs(across)>.1 || Math.abs(point.y-c.y)>.002))
            throw Error("Vehicle misses deck at "+c.key);
        }
        // Allow for the back corners while the centre turns off the span.
        for(let k=1;k<forward.path.length;k++){
          const a=forward.path[k-1],b=forward.path[k];
          const distance=Math.hypot(b.x-a.x,b.z-a.z);
          if(distance<1e-6)continue;
          const vx=(b.x-a.x)/distance,vz=(b.z-a.z)/distance;
          for(const [length,width] of [...Object.values(profiles),[5.92,3.29]])
            for(const side of [-1,1])for(const end of [-1,1])for(let j=0;j<=10;j++){
              const x=a.x-c.x+(b.x-a.x)*j/10+worldMetre*.5*(vx*end*length+vz*side*width);
              const z=a.z-c.z+(b.z-a.z)*j/10+worldMetre*.5*(vz*end*length-vx*side*width);
              if(Math.abs(x*c.dx+z*c.dz)<c.half && Math.abs(x*c.dz-z*c.dx)>bridgeClear/2)
                throw Error("Hull corner over curb "+c.key);
            }
        }
        if(low>=-c.half||high<=c.half) throw Error("Both approaches on same bank");
      }
      return bridges.length;
    }""")


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=chromium_args(),
            timeout=60000,
        )
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            mount = ORIGIN + "Panzer-mission/"
            disk_origin(page, origin=mount)
            exercise(page, mount)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
