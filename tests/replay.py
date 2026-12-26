"""Replay a real turn, check seek determinism and optionally export a review MP4."""
import argparse
import base64
from functools import partial
from http.server import ThreadingHTTPServer
import math
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT, manual_clock

FPS = 24


def run(page, url, output, work):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.set_default_timeout(120000)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    ev = page.evaluate
    ev("""async () => {
        window.dbg=__IRON_DEBUG__;
        window.v=game.view;
        dbg.startMission("havel-gate","standard");
        for(let round=1;round<=2;round++){
          dbg.autoPlotWegoPlayer();
          if(!dbg.executeWego(true).ok) throw Error("Could not execute turn");
        }
        window.saved=JSON.stringify(dbg.getState());
        dbg.watchTurnReview();
        window.c=v.cinema;
        await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
        v.resize(1280,576);
        v.setQuality("high");
        v.resize(1280,576);
    }""")
    ev("game.refreshView()")
    assert ev("v.weather===c.clip.weather")
    assert ev("c.directed && c.clip.round===2 && c.film.shots.length>4")
    assert ev("c.film.shots.every(s=>c.baseUnits.get(s.id).side===0)")
    assert ev("c.steps.some(s=>s.kind==='strike' && s.event.sourceVisible===false)")
    assert ev("""c.steps.filter(s=>s.kind==='strike' && s.event.sourceVisible===false)
        .every(s=>s.path[0].distanceTo(s.path[1])===0)""")
    duration = ev("c.film.duration")
    count = math.ceil(duration*FPS)
    assert ev("""async () => {
        const {sampleFilm}=await import('./field/director.js');
        let previous=-1;
        for(let i=0;i<=1000;i++){
          const now=sampleFilm(c.film,c.film.duration*i/1000).time;
          if(now<previous) return false;
          previous=now;
        }
        return Math.abs(previous-c.duration)<1e-6;
    }""")
    ev("""window.sample=seconds=>{
        v.updateCinema(seconds);
        return JSON.stringify(dbg.getCinemaSceneSnapshot());
    }""")
    assert ev("""()=>{let times=c.film.shots.map(s=>s.at+s.length*.41);
        let first=times.map(sample);
        return times.map((t,i)=>[t,i]).reverse().every(([t,i])=>sample(t)===first[i]);
    }"""), "Camera, units or effects changed after reverse seek"
    print("PASS  Chronology, hidden fire and reverse seeks", flush=True)
    if output:
        # Use exactly the game's fixed-clock frames and sound effects, without HUD.
        for i in range(count):
            frame = work / f"{i:04d}.jpg"
            data = ev("""t=>{v.updateCinema(t);v.render();
              return game.canvas.toDataURL("image/jpeg",.97).split(',')[1]}""", i/FPS)
            frame.write_bytes(base64.b64decode(data))
        audio = ev("""async () => {
            const {mixEffects}=await import('./field/foley.js');
            const bytes=new Uint8Array(mixEffects(c.film,c.soundCues).buffer);
            let s='';
            for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
            return btoa(s);
        }""")
        (work / 'audio.f32').write_bytes(base64.b64decode(audio))
        encode(work,output)
    page.locator('[aria-label="Seek replay"]').tap()
    assert ev("game.playback.paused && Math.abs(game.playback.elapsed-c.film.duration/2)<.2")
    page.get_by_test_id("switch-camera").tap()
    ev("game.syncPlaybackVisuals()")
    assert ev("!c.directed")
    page.get_by_test_id("switch-camera").tap()
    ev("game.syncPlaybackVisuals()")
    assert ev("c.directed")
    page.get_by_test_id("skip-cinema").tap()
    assert ev("v.cinema===null && saved===JSON.stringify(dbg.getState())")
    assert not errors, errors
    print("PASS  Touch scrub, view switch, skip and unchanged battle state", flush=True)


def encode(work,output):
    subprocess.run(["ffmpeg","-v","error","-y","-framerate",str(FPS),"-i",str(work/"%04d.jpg"),
                    "-f","f32le","-ar","24000","-ac","1","-i",str(work/"audio.f32"),
                    "-c:v","libx264","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",
                    "-c:a","aac","-b:a","128k","-ar","48000",str(output)],check=True)


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--mp4",type=Path)
    args=parser.parse_args()
    handler=partial(LocalHandler,directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw, TemporaryDirectory() as temp:
        Thread(target=server.serve_forever,daemon=True).start()
        flags=["--enable-unsafe-swiftshader"]
        if os.getenv("EGL_PLATFORM")=="surfaceless":
            flags=["--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl","--disable-software-rasterizer"]
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=flags)
        try:
            run(browser.new_page(is_mobile=True,has_touch=True,viewport=dict(width=1280,height=720)),
                f"http://127.0.0.1:{server.server_port}/",args.mp4,Path(temp))
        finally:
            browser.close()
            server.shutdown()
