"""Exercise a local reverse order through save, execution and review."""
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
import os
import shutil
from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT, manual_clock


def exercise(page, url):
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__!=null", timeout=180000)
    page.locator(".home nav button").filter(has_text="Campaigns").click(timeout=90000)
    traffic=page.get_by_test_id("timed-traffic")
    assert not traffic.is_checked()
    traffic.check()
    assert page.evaluate("game.timedTraffic")
    extended=page.get_by_test_id("long-range")
    assert not extended.is_checked()
    extended.check()
    print(page.evaluate("""()=>{
      const dbg=__IRON_DEBUG__;
      dbg.startMission("havel-gate","standard");
      const e=game.engine;
      if(e.ops.rules.metricGeometry!==1) throw Error("Not metric by default");
      const vehicle=e.getAliveUnits(0).find(u=>u.cls==="tank" && e.ops.shiftPost(u,-8,true));
      const {id,post,facing,q,r}=vehicle;
      const probe={...vehicle,q:0,r:0,post:null};
      const far={q:18,r:0,post:null};
      if(vehicle.directMetres!==1200 || e.inFireRange(probe,far) ||
         !e.inFireRange(probe,{...far,post:{x:-1.5,z:0}}) ||
         !e.inFireRange(probe,{q:16,r:0}) ||
         e.inFireRange({...probe,parts:["gun"]},{q:1,r:0})) throw Error("Post range limits");
      const origin=e.ops.map.point(vehicle);
      game.selectUnit(id);
      if(game.plotShift(id,80).ok || !game.plotShift(id,-8).ok) throw Error("Reverse planning");
      if(vehicle.post!==post)throw Error("Planning moved actor");
      game.returnToTitle();
      if(!game.continueGame() || game.wegoOrders.get(id)?.shift!==-8) throw Error("Order not restored");
      if(game.engine.getUnit(id).directMetres!==1200) throw Error("Direct range lost");
      if(!game.engine.ops.rules.timedTraffic) throw Error("Timing mode lost on load");
      if(!dbg.executeWego(true).ok)throw Error("Execution failed");
      const actor=game.engine.getUnit(id), end=game.engine.ops.map.point(actor);
      if(actor.q!==q || actor.r!==r || actor.facing!==facing ||
         Math.abs(Math.hypot(end.x-origin.x,end.z-origin.z)-8)>1e-5) throw Error("Post or facing");
      dbg.watchTurnReview();
      const v=game.view, c=v.cinema;
      const leg=c.steps.find(s=>s.kind==="move" && s.event.unitId===id);
      if(leg?.event.shift!==-8 || Math.abs(leg.total/.06-8)>.01) throw Error("Reverse step");
      const sample=t=>{
        v.updateCinema(t);
        const u=v.unitVisuals.get(id);
        return [u.root.position.x,u.root.position.z,...u.rig.tracks.travel];
      };
      const mid=leg.start+leg.duration/2;
      const first=sample(mid);
      if(first[2]+first[3]>=0) throw Error("Track direction");
      sample(55);
      if(JSON.stringify(first)!==JSON.stringify(sample(mid)))throw Error("Reverse seek drift");
      return {id,origin,end,seconds:leg.duration};
    }"""))


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(LocalHandler,directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=None if os.getenv("CI") else shutil.which("chromium"),
                                   args=["--enable-unsafe-swiftshader"])
        try:
            exercise(browser.new_page(),f"http://127.0.0.1:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()
