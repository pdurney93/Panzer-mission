"""Campaign transitions and storage. Inject wins to isolate progression from AI balance."""
from functools import partial
from http.server import ThreadingHTTPServer
import shutil
from threading import Thread
from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT, manual_clock


def campaign(page, url):
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__!=null", timeout=180000)
    page.set_default_timeout(240000)
    for name in ["western-shield", "iron-ring"]:
        result = page.evaluate("""id=>{
          const dbg=__IRON_DEBUG__;
          dbg.startCampaignMission(id,0,"standard");
          const missions=[];
          for(let i=0;i<3;i++) {
            const sess=dbg.getCampaignSession(), e=game.engine;
            if(sess.campaignId!==id || !e.ops.rules.metricGeometry) throw Error("Wrong campaign or scale");
            if(i && !sess.core.some(u=>u?.xp===71))throw Error("Veteran lost");
            missions.push(sess.missionId);
            const unit=e.getAliveUnits(0)[0];
            unit.xp=71;
            unit.strength=4;
            e.state.result={won:true,decisive:false};
            game.recordCampaignWin();
            const next=dbg.getCampaignProgress().runs[id];
            if(i<2) {
              if(next?.missionIndex!==i+1 || !next.core.some(u=>u?.xp===71 && u.strength===6))
                throw Error("Campaign reinforcement missing");
              dbg.advanceToNextMission();
            } else if(next) throw Error("Completed run still active");
          }
          if(new Set(missions).size!==3) throw Error("Mission progression");
          return missions;
        }""",name)
        print(name,result,flush=True)
    progress=page.evaluate("__IRON_DEBUG__.getCampaignProgress()")
    page.reload()
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    assert page.evaluate("__IRON_DEBUG__.getCampaignProgress()")==progress
    assert len(progress["records"])==6


if __name__=="__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(LocalHandler,directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=["--enable-unsafe-swiftshader"])
        try:
            campaign(browser.new_page(), f"http://127.0.0.1:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()
