"""Exercise optional crew spotting in the shipped browser engine."""
from smoke import ROOT, LocalHandler, manual_clock
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
import os
import shutil
from playwright.sync_api import sync_playwright


def exercise(page, url):
    page.on("pageerror", lambda e: print(e))
    page.route("**/assets/index-*.js", manual_clock)
    page.set_default_timeout(180000)
    page.goto(url + "?metricGeometry=" + os.getenv("IFC_METRIC", "0"))
    page.wait_for_function("window.__IRON_DEBUG__ != null")
    page.locator(".home nav button").filter(has_text="Single missions").click()
    option = page.get_by_test_id("crew-sight")
    assert not option.is_checked()
    option.check()
    page.get_by_test_id("start-game").click()
    assert page.evaluate("game.engine.state.crewSight")
    for mission in ("havel-gate", "elbe-crossing"):
        print(mission, page.evaluate("""async (mission) => {
          const dbg = __IRON_DEBUG__;
          dbg.startMission(mission, "standard");
          const {sampleSight} = await import('./field/sight.js');
          const engine = game.engine, state = engine.state;
          const clone = () => engine.constructor.fromSaved(structuredClone(state));
          const a = clone(), b = clone();
          if (!a.groundSight || !a.state.crewSight) throw Error("Lost sight mode on load");
          const result = a.executeWegoTurn([]);
          if (JSON.stringify(result) !== JSON.stringify(b.executeWegoTurn([])) ||
              JSON.stringify(a.state) !== JSON.stringify(b.state)) throw Error("Turn diverged");
          dbg.executeWego(true);
          const review = game.lastTurnReview;
          if (review.observations?.length !== 12 ||
              review.observations.some(s => s.crews.some(c => engine.getUnit(c.id).side)))
            throw Error("Missing or private observation data");
          const recorded = JSON.stringify(review.observations);
          dbg.watchTurnReview();
          dbg.skipPlayback();
          if (recorded !== JSON.stringify(game.lastTurnReview.observations))
            throw Error("Review changed recorded observations");

          const test = clone(), tiles = test.state.tiles;
          const land = tiles.filter(t => t.type !== "river");
          const sector = land.filter(t => t.road || t.bridge);
          const blocked = sector.some(t => land.some(u =>
            !test.groundSight(t,u) && Math.abs(t.r-u.r)+Math.abs(t.q-u.q)<5));
          if (!blocked) throw Error("No terrain occlusion along road");
          // Use actual bridge approaches, isolating two observers and one target.
          const [scout, crew] = test.getAliveUnits(0);
          const enemy = test.getAliveUnits(1)[0];
          test.state.units = [scout, crew, enemy];
          const move = (unit, tile) => Object.assign(unit, {q:tile.q, r:tile.r});
          scout.spotting = 6;
          crew.spotting = 1;
          let found;
          for (const t of tiles.filter(t => t.bridge)) {
            move(enemy,t);
            const near = land.find(u => test.spots(move(scout,u),enemy));
            const far = land.find(u => u!==near && !test.spots(move(crew,u),enemy)
              && test.lineClear(crew,enemy) && test.getAttackRange(crew) >=
              Math.max(Math.abs(u.q-t.q),Math.abs(u.r-t.r),Math.abs(u.q+u.r-t.q-t.r)));
            if (near && far) { found=t; break; }
          }
          if (!found) throw Error("No suitable bridge");
          test.reports = [new Map(),new Map()];
          const first = sampleSight(test,0);
          if (!test.acquired(scout,enemy) || test.canWegoFireAt(crew,enemy))
            throw Error("Crew had instant shared sight");
          test.reports = first.reports;
          const next = sampleSight(test,1);
          if (!test.canWegoFireAt(crew,enemy) ||
              !next.snapshot.crews.find(c=>c.id===crew.id).radio.includes(enemy.id))
            throw Error("Report did not arrive");
          enemy.q++;
          if (test.hasReport(crew,enemy)) throw Error("Radio tracked unobserved move");
          return {bridge:found.key,pulses:review.observations.length};
        }""", mission))


if __name__ == "__main__":
    handler = partial(LocalHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--enable-unsafe-swiftshader"])
        try:
            exercise(browser.new_page(), f"http://127.0.0.1:{server.server_port}/")
        finally:
            browser.close()
            server.shutdown()
