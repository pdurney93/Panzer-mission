"""Exercise packaged game assets with Chromium touch events. No Android SDK needed to run."""
import mimetypes
from pathlib import Path
import shutil
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

APK = Path(__file__).resolve().parents[1] / "android/out/Iron-Front-Command-v28.apk"
HOME = "https://appassets.androidplatform.net/"
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/138.0 Mobile Safari/537.36 IronFrontAndroid/28"


def exercise(page, apk):
    errors = []

    def local(route):
        url = route.request.url
        path = "assets/" + (urlsplit(url).path[1:] or "index.html")
        if not url.startswith(HOME) or path not in apk.namelist():
            errors.append(url)
            route.abort()
            return
        data = apk.read(path)
        if path.startswith("assets/assets/index-") and path.endswith(".js"):
            # As in smoke.py, step Three.js manually on CPU-only hosts.
            assert data.count(b"this.loop.start(),") == 1
            data = data.replace(b"this.loop.start(),", b"(window.game=this),")
        route.fulfill(body=data, content_type=mimetypes.guess_type(path)[0])

    page.route("**/*", local)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.set_default_timeout(180000)
    ev = page.evaluate
    find = page.locator

    def ready():
        page.wait_for_function("window.__IRON_DEBUG__ != null")
        ev("window.dbg=__IRON_DEBUG__;window.v=game.view")
        assert ev("document.documentElement.classList.contains('android-app')")

    def back():
        assert ev("window.__androidBack()")

    def point():
        return ev("""() => {
          v.camera.updateMatrixWorld();
          for (const k of game.reachableKeys) {
            const {x,y}=dbg.screenPosition(k);
            if (x>90 && x<innerWidth-130 && y>135 && y<innerHeight-80 &&
                document.elementFromPoint(x,y)?.id==='game-canvas' &&
                dbg.pickHexAt(x,y)?.key===k) return [Math.round(x),Math.round(y)];
          }
          throw Error("No visible destination");
        }""")

    page.goto(HOME)
    ready()
    assert not ev("window.__androidBack()")
    campaigns = find(".home nav button").filter(has_text="Campaigns")
    campaigns.tap()
    for cid, count in [('arnhem-airborne', 4), ('normandy-overlord', 5),
                       ('german-counterstroke', 3), ('western-shield', 3)]:
        page.get_by_test_id('campaign-' + cid).tap()
        assert ev('game.selectedCampaignId') == cid
        assert find('.mission-timeline .mission-node').count() == count
    print("PASS  New campaign selection and timelines from APK", flush=True)
    back()
    campaigns.tap()
    find("[data-testid=start-game]").tap()
    assert ev("[...v.unitVisuals.values()].some(u=>u.rig.detail?.full.length>=9)")
    assert ev("game.quality==='low' && dbg.getState().turnMode==='wego'")
    for width, height in [(390, 844), (1280, 800), (760, 360), (892, 412)]:
        page.set_viewport_size(dict(width=width, height=height))
        page.wait_for_function("Math.abs(v.camera.aspect-innerWidth/innerHeight)<0.001")
        for selector in [".unit-toggle", ".mobile-taskforce-toggle", "[data-testid=end-turn]",
                         ".field-tools button:first-child", ".topbar-actions button:last-child"]:
            assert find(selector).evaluate("""el=>{
              const b=el.getBoundingClientRect();
              return b.width>=36 && b.height>=36 && b.left>=0 && b.top>=0 &&
                b.right<=innerWidth && b.bottom<=innerHeight &&
                el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
            }"""), (width, selector)
    find(".mobile-taskforce-toggle").tap()
    find(".taskforce-panel.mobile-open .unit-card").first.wait_for()
    back()
    find(".unit-toggle").tap()
    find(".detail-panel.details-open .order-buttons").wait_for()
    find("[data-testid=support-orders]").tap()
    find(".fire-panel").get_by_text("HE ×4", exact=True).tap()
    find(".fire-panel.aiming").wait_for()
    back()
    find('[aria-label="Inspect unit"]').tap()
    find('[aria-label="Next unit"]').tap()
    assert ev("v.inspecting && game.inspection.unit===1")
    back()
    assert ev("!v.inspecting")
    back()
    assert ev("dbg.getModal()==='pause'")
    back()
    print("PASS  Touch layouts, inspection, drawers and Back", flush=True)
    cdp = page.context.new_cdp_session(page)

    def finger(kind, *points):
        cdp.send("Input.dispatchTouchEvent", dict(type="touch"+kind, touchPoints=[
            dict(x=x, y=y, id=i+1) for i, (x, y) in enumerate(points)]))

    x, y = point()
    finger("Start", (x, y))
    page.wait_for_timeout(550)
    finger("End")
    finger("Start", (x, y), (x+84, y))
    finger("Move", (x, y), (x+115, y))
    finger("End")
    finger("Start", (x, y))
    finger("Move", (x+30, y))
    finger("End")
    assert not ev("dbg.getWegoOrders().length")
    ev("game.update(.02)")
    page.touchscreen.tap(*point())
    orders = ev("dbg.getWegoOrders()")
    assert len(orders) == 1 and orders[0]["kind"] == "move", orders
    ev("window.__ironSuspend()")
    page.reload()
    ready()
    find(".home nav button").filter(has_text="Continue operation").tap()
    assert ev("dbg.getWegoOrders()") == orders
    print("PASS  Drag, hold, pinch, tap and WEGO order persistence", flush=True)
    ev("""async () => {
      await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
      game.update(.02);
      v.render();
    }""")
    assert ev("v.renderer.getContext().getError()===0 && v.getRenderStats().triangles>1000")
    find("[data-testid=end-turn]").tap()
    if ev("dbg.getCinema()"):
        find("[data-testid=skip-cinema]").tap()
    assert ev("dbg.getState().round===2")
    print("PASS  Offline APK assets, WebGL rendering and turn execution", flush=True)
    ev("game.returnToTitle()")
    find(".home nav button").filter(has_text="Single missions").tap()
    assert find('#skirmish-select option').count() == 18
    find("[data-testid=title-turn-sequential]").tap()
    find("[data-testid=start-game]").tap()
    assert ev("game.activeTurnMode==='sequential'")
    page.touchscreen.tap(*point())
    assert ev("dbg.getState().units[0].movementLeft<7")
    assert not errors, errors
    print("PASS  Sequential turn movement")


if __name__ == "__main__":
    with ZipFile(APK) as apk, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--enable-unsafe-swiftshader"])
        try:
            exercise(browser.new_page(is_mobile=True, has_touch=True, user_agent=UA,
                                      viewport=dict(width=892, height=412)), apk)
        finally:
            browser.close()
