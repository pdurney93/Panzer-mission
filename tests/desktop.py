"""Hardware budget, preferences and field-rule shell replay on desktop WebGL2."""
from argparse import ArgumentParser
from functools import partial
from http.server import ThreadingHTTPServer
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright

from smoke import LocalHandler, ROOT, manual_clock


def exercise(page, url, cpu=False):
    errors = []
    page.set_default_timeout(120000)
    page.on("pageerror", lambda e: errors.append(e.stack))
    page.on("console", lambda m: errors.append(m.text)
            if m.type == "error" or "GL_INVALID" in m.text else None)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    ev = page.evaluate
    ev("""async cpu=>{
        window.dbg=__IRON_DEBUG__;
        window.v=game.view;
        dbg.startMission("havel-gate","standard");
        if (cpu) {
            const gl=v.renderer.getContext();
            const info=gl.getExtension("WEBGL_debug_renderer_info");
            if (!info || !/SwiftShader/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))
                throw Error("CPU test requires SwiftShader");
        } else {
            // Exercise multisampling even on a headless Mesa worker.
            v.softwareGL=false;
        }
        dbg.setQualityMode("high");
        await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
        game.update(.1);
        game.pause();
    }""", cpu)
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
    assert ev("v.acrylic")
    assert ev("v.display.samples") == (0 if cpu else 4)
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
        const water=v.battlefieldRoot.children.find(m=>m.geometry?.attributes.bedDepth);
        if(!water)throw Error("Missing river bed");
        const bed=water.geometry.attributes.bedDepth;
        const land=v.fieldSurface.geometry.attributes.position;
        if(bed.count!==land.count)throw Error("Misaligned river grid");
        for(let i=0;i<bed.count;i+=83){
            if(!(Math.abs(bed.getX(i)+land.getY(i)-.11)<1e-5))throw Error("Invalid water depth");
        }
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
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--cpu", action="store_true", help="Use SwiftShader without hardware acceleration")
    cpu = parser.parse_args().cpu
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(LocalHandler, directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        flags = [
            "--disable-gpu", "--disable-gpu-compositing", "--use-gl=angle",
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-background-networking",
        ] if cpu else [
            "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl", "--disable-software-rasterizer",
        ]
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=flags)
        page = browser.new_page(viewport={"width": 960, "height": 580},
                                device_scale_factor=.4 if cpu else 1)
        exercise(page, f"http://127.0.0.1:{server.server_port}/", cpu)
        browser.close()
