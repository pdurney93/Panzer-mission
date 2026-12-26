"""Browser smoke checks for v14. Run with Python Playwright and Chromium installed."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MISSIONS = (
    "havel-gate", "elbe-crossing", "spree-heights",
    "seelow-counterstroke", "spremberg-relief", "teltow-stand",
)


class LocalHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def manual_clock(route):
    """Step the render loop explicitly so tests work on GPU-less machines."""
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
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__ != null")
    ev = page.evaluate
    ev("window.dbg = __IRON_DEBUG__; window.v = game.view")

    def check(expression):
        if not ev(expression):
            raise AssertionError(expression)

    page.locator(".home nav button").filter(has_text="Field manual").click()
    check("dbg.getModal()==='help'")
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
    for mission in MISSIONS:
        ev("id => dbg.startMission(id, 'standard')", mission)
        assert ev("dbg.getState().scenarioId") == mission
        check("dbg.getBattlefieldStats().unitVisuals===dbg.getState().units.length")
        check("v.fieldSurface.geometry.attributes.position.array.every(Number.isFinite)")
        check("dbg.executeWego(true).ok && dbg.getState().round===2")
        print("PASS ", mission, flush=True)
    ev("game.returnToTitle()")
    page.locator(".home nav button").filter(has_text="Single missions").click()
    page.locator('[data-testid="title-turn-sequential"]').click()
    page.locator('[data-testid="start-game"]').click()
    check("game.activeTurnMode==='sequential'")
    ev("dbg.finishTurnInstant()")
    check("dbg.getState().round===2")
    assert not errors, errors
    print("PASS  Sequential turn and browser error checks")


def main():
    handler = partial(LocalHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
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
