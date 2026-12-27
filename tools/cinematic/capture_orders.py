"""Capture tactical orders and the standalone map for a Havel film."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright
from browser_movie import Local
from export_replay import manual_clock, REPO_ROOT


def capture(page, url, dst):
    page.set_default_timeout(180000)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url + "?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    page.evaluate("""async ()=>{
      window.dbg=__IRON_DEBUG__;
      game.crewSight=true;
      dbg.startMission("havel-gate","standard");
      await Promise.all(game.view.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
      window.drawOrders=()=>{game.update(.02);game.view.render()};
      drawOrders();
    }""")
    page.screenshot(path=dst/"01-command.png")
    for turn in [1,2]:
        count=page.evaluate("""()=>{
          dbg.autoPlotWegoPlayer();
          drawOrders();
          return dbg.getWegoOrders().length;
        }""")
        if not count:
            raise RuntimeError("No plotted orders")
        page.screenshot(path=dst/f"0{turn+1}-orders.png")
        if not page.evaluate("dbg.executeWego(true).ok"):
            raise RuntimeError("Failed to execute turn")
    html=page.evaluate("""async ()=>{
      const {mapReview}=await import("./field/share.js");
      const radius=Math.sqrt(8000/Math.sqrt(3))*.06/Math.sqrt(3);
      return mapReview(game.lastTurnReview,game.engine.state.tiles,radius);
    }""")
    (dst/"Turn-2.html").write_text(html)
    print(page.evaluate("game.lastTurnReview.events.filter(e=>e.type==='strike').map(e=>e.simTime)"))


if __name__=="__main__":
    dst=Path("orders")
    dst.mkdir()
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Local,directory=str(REPO_ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
        try:
            page=browser.new_page(viewport={"width":1366,"height":768})
            capture(page,f"http://127.0.0.1:{server.server_port}/",dst)
        finally:
            browser.close()
            server.shutdown()
