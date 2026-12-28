"""Replay Havel turn three and check its exported HTML on an offline page."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
from threading import Thread
from types import SimpleNamespace

from playwright.sync_api import sync_playwright

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"/"cinematic"))
from browser_movie import Local, campaign_review, recorded_orders
from export_replay import REPO_ROOT, chromium_path, manual_clock


def check(browser, url, dst):
    page=browser.new_page(viewport=dict(width=1280,height=720))
    page.route("**/assets/index-*.js",manual_clock)
    page.goto(url+"?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null",timeout=180000)
    orders=recorded_orders("havel-gate",3,REPO_ROOT/"tests"/"campaign_orders")
    campaign_review(page,SimpleNamespace(orders=orders,style="natural",work=dst,width=1280,height=720))
    html=page.evaluate("""async ()=>{
      const {mapReview}=await import("./field/share.js");
      const radius=Math.sqrt(8000/Math.sqrt(3))*.06/Math.sqrt(3);
      return mapReview(game.view.cinema.clip,game.engine.state.tiles,radius);
    }""")
    assert "initialTerrain" not in html and "targetId:99" not in html
    page.close()
    path=dst/"Havel-Turn-3.html"
    path.write_text(html)
    offline=browser.new_page(offline=True,viewport=dict(width=1340,height=1000))
    errors=[]
    offline.on("pageerror",lambda e:errors.append(str(e)))
    offline.set_content(html)
    assert not errors,errors
    unit=offline.locator("#roster button").first
    unit.click()
    assert unit.get_attribute("aria-pressed")=="true"
    offline.locator("#next").click()
    at=offline.locator("#event").inner_text()
    offline.locator("#next").click()
    assert offline.locator("#event").inner_text()!=at
    offline.locator("#previous").click()
    assert offline.locator("#event").inner_text()==at
    offline.evaluate("""()=>{
      const s=document.getElementById("seek");
      for(const t of [0,11,60,8,30,0,16]){s.value=t;s.dispatchEvent(new Event("input"))}
    }""")
    offline.locator("#play").click()
    offline.evaluate("""()=>new Promise(resolve=>{
      const advance=()=>document.getElementById('seek').valueAsNumber>16.1?
        resolve():requestAnimationFrame(advance);
      advance();
    })""")
    offline.locator("#play").click()
    offline.screenshot(path=dst/"map.png",full_page=True)
    assert not errors,errors
    print("PASS offline route, roster, previous and next shot, playback and seek",at)


if __name__=="__main__":
    dst=Path(sys.argv[1])
    dst.mkdir(exist_ok=True,parents=True)
    handler=partial(Local,directory=str(REPO_ROOT))
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=chromium_path(),args=[
            "--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl"])
        try:
            check(browser,f"http://127.0.0.1:{server.server_port}/",dst)
        finally:
            browser.close()
            server.shutdown()
