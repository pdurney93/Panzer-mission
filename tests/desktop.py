"""Hardware budget, preferences and field-rule shell replay on desktop WebGL2."""
from functools import partial
from http.server import ThreadingHTTPServer
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright

from smoke import LocalHandler, ROOT, manual_clock


def exercise(page, url):
    errors = []
    page.set_default_timeout(120000)
    page.on("pageerror", lambda e: errors.append(e.stack))
    page.on("console", lambda m: errors.append(m.text)
            if m.type == "error" or "GL_INVALID" in m.text else None)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    ev = page.evaluate
    ev("""async()=>{
        window.dbg=__IRON_DEBUG__;
        window.v=game.view;
        dbg.startMission("havel-gate","standard");
        // Exercise multisampling even on a headless Mesa worker.
        v.softwareGL=false;
        dbg.setQualityMode("high");
        await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
        game.update(.1);
        game.pause();
    }""")
    style = page.get_by_text("Visual style", exact=True)
    quality = page.get_by_text("Graphics quality", exact=True)
    assert not ev("!!v.acrylic")
    scale=page.get_by_test_id("planning-size")
    scale.click()
    assert ev("""()=>{
      v.render();
      return v.fieldSize && [...v.unitVisuals.values()].every(u=>Math.abs(u.root.scale.x-.24)<1e-6);
    }""")
    scale.click()
    assert ev("!v.fieldSize")
    style.click()
    assert ev("v.acrylic && v.display.samples===4")
    style.click()
    assert page.get_by_text("Military Illustration", exact=True).is_visible()
    assert ev("v.illustrated && !v.acrylic")
    quality.click()
    assert ev("v.qualityTier==='low' && v.display.samples===0")
    assert not style.is_visible()
    quality.click()
    assert ev("v.qualityTier==='balanced' && v.display.shadow===2048 && v.sun.castShadow")
    quality.click()
    assert ev("v.qualityTier==='high' && v.illustrated")
    ev("""()=>{
        game.resume();
        v.render();
        if(!v.finish.uniforms.illustrated.value || !v.terrainStyle.value || !v.daylightProbe)throw Error("Style inactive");
        if(!v.optics.uniforms.illustrated.value || v.bloomPass.enabled)
            throw Error("Illustration should have full focus and no bloom");
        for(let i=0;i<2;i++){
            dbg.autoPlotWegoPlayer();
            dbg.executeWego(true);
        }
        dbg.watchTurnReview();
        const c=v.cinema;
        const scout=[...v.unitVisuals.values()].find(u=>u.rig.tyres);
        if(!scout)throw Error("No scout chassis");
        const roll=t=>{
            v.updateCinema(t);
            return scout.rig.wheels.map(w=>[w.position.y,w.rotation.x]);
        };
        const before=roll(5);
        if(before.some(([y,r])=>!Number.isFinite(y+r) || Math.abs(y-.116)>.029))
            throw Error("Tyre travel");
        roll(25);
        if(JSON.stringify(before)!==JSON.stringify(roll(5)))throw Error("Tyre seek drift");
        const steps=c.steps.filter(s=>s.event?.flight>0);
        if(!steps.length)throw Error("No visible direct fire");
        for(const s of steps){
            const effect=c.effects.find(x=>x.kind==="shell" &&
                Math.abs(x.time-s.start-s.muzzleAt)<1e-6 &&
                Math.abs(x.arc-s.event.rise*.06)<1e-6);
            if(!effect || Math.abs(effect.duration-Math.max(1/24,s.event.flight))>1e-6)
                throw Error("Replay disagrees with simulation");
        }
        const at=c.film.shots[1].at+1;
        const frame=()=>{
            game.seekReview(at);
            v.render();
            return v.canvas.toDataURL();
        };
        const plate=frame();
        game.seekReview(0);
        if(plate!==frame())throw Error("Illustration seek changed frame");
        v.illustrated=false;
        v.acrylic=true;
        const acrylic=frame();
        if(v.optics.uniforms.illustrated.value || !v.bloomPass.enabled)
            throw Error("Acrylic lens settings were not restored");
        if(plate===acrylic || v.terrainStyle.value)throw Error("Illustration did not switch off");
        game.seekReview(0);
        if(acrylic!==frame())throw Error("Acrylic seek changed frame");
        v.acrylic=false;
        if(acrylic===frame())throw Error("Style failed to change frame");
    }""")
    assert not errors, errors
    print("PASS  Desktop High, style controls, timed shells and identical Acrylic and Illustration rewinds")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(LocalHandler, directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=[
            "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl", "--disable-software-rasterizer"])
        exercise(browser.new_page(viewport={"width": 960, "height": 580}), f"http://127.0.0.1:{server.server_port}/")
        browser.close()
