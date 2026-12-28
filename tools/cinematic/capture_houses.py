"""Capture two residential lots from fixed local coordinates for comparison."""
import argparse
import base64
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright
from browser_movie import Local
from export_replay import REPO_ROOT, chromium_path, manual_clock


def capture(page, url, dst):
    page.route("**/assets/index-*.js",manual_clock)
    page.goto(url+"?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null",timeout=180000)
    sites=page.evaluate("""async ()=>{
      const d=__IRON_DEBUG__;
      d.setQualityMode("high");
      d.startMission("havel-gate","standard");
      const v=game.view;
      await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
      game.update(.02);
      return v.landscape.lots.map(({kind})=>kind);
    }""")
    for kind in [0,1]:
        for idx in [i for i,k in enumerate(sites) if k==kind][:2]:
            jpeg=page.evaluate("""i=>{
              const v=game.view, c=v.camera;
              const {x,y,z,s,rot,kind}=v.landscape.lots[i];
              const front=(kind===1?.98:.89)*s, side=.35*s;
              c.position.set(x+Math.sin(rot)*front+Math.cos(rot)*side,
                y+.166*s,z+Math.cos(rot)*front-Math.sin(rot)*side);
              v.controls.target.set(x,y+(kind===1?.248:.182)*s,z);
              c.fov=42; c.near=.005; c.updateProjectionMatrix();
              c.lookAt(v.controls.target); c.updateMatrixWorld();
              v.render();
              return game.canvas.toDataURL("image/jpeg",.98).split(",")[1];
            }""",idx)
            out=dst/f"house-{kind}-{idx}.jpg"
            out.write_bytes(base64.b64decode(jpeg))
            print(out,flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path)
    parser.add_argument("--root",type=Path,default=REPO_ROOT)
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Local,directory=str(args.root))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=chromium_path(),args=[
            "--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl"])
        try:
            page=browser.new_page(viewport=dict(width=1280,height=720))
            capture(page,f"http://127.0.0.1:{server.server_port}/",args.output)
        finally:
            browser.close()
            server.shutdown()
