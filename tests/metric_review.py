"""Integration checks for the experimental time and distance profile."""
from smoke import LocalHandler, ROOT, manual_clock
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
import shutil
import os
from playwright.sync_api import sync_playwright


def exercise(page, url):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/assets/index-*.js", manual_clock)
    page.set_default_timeout(180000)
    page.goto(url + "?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    result = page.evaluate("""()=>{
      const dbg=__IRON_DEBUG__, v=game.view;
      dbg.startMission("havel-gate","standard");
      const e=game.engine;
      if(e.state.field.rules.metricGeometry!==1 || Math.abs(e.ops.metres*.06-1)>1e-6)
        throw Error("Mismatched geometry");
      for(let round=1;round<=2;round++){
        dbg.autoPlotWegoPlayer();
        if(!dbg.executeWego(true).ok)throw Error("Could not execute turn");
      }
      const saved=JSON.stringify(dbg.getState());
      dbg.watchTurnReview();
      const c=v.cinema;
      if(JSON.stringify(c.reviewClock)!=="[[0,0],[60,60]]")throw Error("Clock compressed");
      let shots=0,moves=0;
      for(const s of c.steps){
        if(s.kind==="strike"){
          shots++;
          if(s.event.sourceVisible && !c.effects.some(f=>f.kind==="muzzle" &&
             Math.abs(f.time-s.event.simTime)<1e-6 && f.seed===s.event.unitId))
            throw Error("Muzzle effect shifted from recorded time");
          if(c.steps.some(m=>m.kind==="move" && m.event.unitId===s.event.unitId &&
             m.start<s.start && m.start+m.duration>s.start+1e-6))
            throw Error("Shooter left its firing post before discharge");
          if(Math.abs(s.start+s.muzzleAt-s.event.simTime)>1e-6)throw Error("Muzzle time");
          if(s.event.flight!=null && Math.abs(s.impact-s.muzzleAt-s.event.flight)>1e-6)
            throw Error("Flight time");
          if(s.event.sourceVisible===false && ("unitId" in s.event || "ammoAfter" in s.event))
            throw Error("Hidden shooter");
        }
        if(s.kind==="move"){
          moves++;
          const u=c.baseUnits.get(s.event.unitId);
          const limit=u.method==="leg"?3.5:u.cls==="recon"?9:6.5;
          if(!(s.duration>0) || s.total/.06/s.duration>limit+.001)throw Error("Speed");
        }
      }
      for(const t of [0,24,48,12,59,0])v.updateCinema(t);
      if(saved!==JSON.stringify(dbg.getState()))throw Error("Seek mutated the battle");
      return {shots,moves};
    }""")
    assert result["shots"] and result["moves"], result
    assert not errors, errors
    print("PASS  Metric turn review", result)


def main():
    handler = partial(LocalHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=None if os.getenv("CI") else shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader"],
        )
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            exercise(page, f"http://127.0.0.1:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
