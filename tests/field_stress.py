"""Run both sides through all 18 operations and replay each turn from a save."""
from functools import partial
from http.server import ThreadingHTTPServer
import os
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright
from smoke import LocalHandler, MISSIONS, ROOT


def expose_engine(route):
    # Exercise the real game constructor and deployment path without starting
    # a WebGL context or React. Rendering tests use the full application.
    bundle = route.fetch().text()
    head, marker, _ = bundle.rpartition('$R.createRoot(document.getElementById("root"))')
    assert marker
    source = head + """
      const prefs=PL();
      window.game={createEngineForMission:c8.prototype.createEngineForMission,
        turnMode:prefs.turnMode,combatModel:prefs.combatModel,crewSight:!!prefs.crewSight,
        fieldRules:prefs.fieldRules!==false};
      window.simAPI={as,U2,Ir,bs,ky,HT,ut};
    """
    route.fulfill(status=200, body=source, content_type="text/javascript")


SIMULATE = """([id,difficulty,timed=false,longRange=false,crew=false])=>{
    game.crewSight=crew;
    game.timedTraffic=timed;
    game.longRange=longRange;
    const {as,U2,Ir}=simAPI;
    const e=game.createEngineForMission(as(id),difficulty);
    if(crew && !e.state.crewSight)throw Error("Lost crew setting");
    if(longRange && !e.state.units.some(u=>u.directMetres))throw Error("No extended guns");
    if(timed && !e.ops.rules.timedTraffic) throw Error("Missing timed traffic");
    if(e.ops.rules.metricGeometry) {
      const probe={id:-1,method:"track",archetype:"pershing"};
      for(const bridge of e.ops.ground.crossings) {
        const deck=e.getTile(bridge.key);
        for(const [name,curve] of e.ops.ground.routes) {
          if(!name.startsWith(deck.key+"/") || !e.ops.ground.roads.includes(curve))continue;
          const end=e.getTile(name.split("/")[1]);
          if(!e.ops.clearRoute(probe,deck,end) || !e.ops.clearRoute(probe,end,deck))
            throw Error("Closed bridge approach "+name);
        }
      }
    }
    let turns=0,hits=0,stacks=0;
    const ranges=[];
    const point=(id,post)=>{
      const tile=e.getTile(id), p=e.ops.api.world(tile.q,tile.r);
      return {x:p.x+(post?.x??0), z:p.z+(post?.z??0)};
    };
    while(e.state.status==="active" && turns<e.state.maxRounds) {
      const phase=e.state.round;
      const obs=e.getAliveUnits(0).find(u=>u.comms);
      const enemy=obs&&e.getVisibleEnemyUnits(0).find(v=>e.spots(obs,v));
      if(enemy)e.ops.request(obs.id,enemy.q+","+enemy.r,"he");
      const orders=U2(e,0);
      const b=Ir.fromSaved(e.state);
      const out=e.executeWegoTurn(orders);
      const twice=b.executeWegoTurn(orders);
      if(JSON.stringify(out)!==JSON.stringify(twice)||JSON.stringify(e.state)!==JSON.stringify(b.state))
        throw Error("Divergence on turn "+phase);
      for(const u of e.getAliveUnits()) {
        const others=e.getUnitsAt(u.q,u.r).filter(v=>v!==u);
        if(others.length)stacks++;
        if(!Number.isFinite(u.strength+u.cover+u.power+u.post.x+u.post.z))throw Error("Invalid actor");
        if(others.some(v=>v.side!==u.side||Math.hypot(u.post.x-v.post.x,u.post.z-v.post.z)<.01))throw Error("Invalid stack");
        if(u.magazine && (u.magazine.ap+u.magazine.he!==u.ammo ||
          Math.min(u.magazine.ap,u.magazine.he)<0)) throw Error("Ammunition mismatch");
        if(u.team && u.team.filter(m=>m.status==="fit").length!==u.strength)throw Error("Team mismatch");
      }
      for(const event of out.events){
        if(event.type!=="strike"||!event.from||!event.to||event.support||
          event.collateral||event.obstacle||event.contactPost)continue;
        const gun=e.getUnit(event.unitId);
        if(!gun || gun.cls!=="tank")continue;
        const a=point(event.from,event.post), b=point(event.to,event.targetPost);
        const metres=Math.hypot(b.x-a.x,b.z-a.z)*e.ops.metres;
        if(!Number.isFinite(metres) || metres>gun.directMetres+.01)
          throw Error("Shot beyond limit "+gun.archetype+" "+metres+" "+JSON.stringify(event));
        ranges.push(metres);
      }
      hits+=out.events.filter(v=>v.type==="strike").length;
      turns++;
    }
    const direct=ranges.length?{tankShots:ranges.length,maxMetres:Math.round(Math.max(...ranges)),
      meanMetres:Math.round(ranges.reduce((a,b)=>a+b,0)/ranges.length)}:{tankShots:0};
    return {turns,hits,stacks,...direct,status:e.state.status,he:e.state.field.he,damage:e.ops.snapshot().length};
  }"""


if __name__ == "__main__":
    handler = partial(LocalHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=[
            "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl",
            "--disable-software-rasterizer"
        ])
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.route("**/assets/index-*.js", expose_engine)
        page.goto(f"http://127.0.0.1:{server.server_port}/?metricGeometry=" + os.getenv("IFC_METRIC", "0"))
        page.wait_for_function("window.simAPI && window.game", timeout=120000)
        for mission in MISSIONS:
            result = page.evaluate(SIMULATE, [mission,os.getenv("IFC_DIFFICULTY","standard"), os.getenv("IFC_TIMED")=="1",os.getenv("IFC_LONG_RANGE")=="1",os.getenv("IFC_CREW")=="1"])
            assert result["status"] != "active", (mission, result)
            print(mission, result, flush=True)
        browser.close()
