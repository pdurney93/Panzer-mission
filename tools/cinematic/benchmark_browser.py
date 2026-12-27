"""Measure command and review frame pacing in the actual browser client."""
import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
import math
from pathlib import Path
from statistics import median
from threading import Thread

from playwright.sync_api import sync_playwright
from browser_movie import Local
from export_replay import REPO_ROOT, chromium_path, manual_clock


def summarize(times, target):
    if not times or any(t <= 0 or not math.isfinite(t) for t in times):
        raise ValueError("Missing or invalid animation frame intervals")
    return dict(frames=len(times), elapsedMs=sum(times), averageFps=1000*len(times)/sum(times),
                medianMs=median(times), p95Ms=sorted(times)[math.ceil(.95*len(times))-1],
                worstMs=max(times), targetFps=target,
                overBudget=sum(t>1000/target+.5 for t in times))


MEASURE = """async ({review, seconds, frames})=>{
  const v=game.view, gl=v.renderer.getContext();
  const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const anchor=v.controls.target.clone(), pos=v.camera.position.clone();
  const times=[];
  // Sample a repeatable lateral pan or the authored review at normal speed.
  const start=await tick();
  let now=start;
  do {
    const elapsed=(now-start)*.001;
    if(review) v.updateCinema(15+elapsed);
    else {
      const offset=1.5*Math.sin(elapsed*.9);
      v.camera.position.copy(pos); v.controls.target.copy(anchor);
      v.camera.position.x+=offset; v.controls.target.x+=offset;
      game.update(Math.min(.1,(times.at(-1)??16.67)/1000));
    }
    v.render();
    const next=await tick();
    if(gl.isContextLost() || document.hidden)throw Error("Invalid display context");
    times.push(next-now);
    now=next;
  } while(frames ? times.length<frames : now-start<seconds*1000);
  if(!review) {v.camera.position.copy(pos);v.controls.target.copy(anchor);}
  return times;
}"""


def run(page, url, args):
    errors = []
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.route("**/assets/index-*.js",manual_clock)
    page.goto(url+"?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null",timeout=240000)
    result=page.evaluate("""async ([scenario,quality])=>{
      const dbg=__IRON_DEBUG__, v=game.view;
      game.crewSight=true;
      dbg.setQualityMode(quality);
      dbg.startMission(scenario,"standard");
      await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
      for(let i=0;i<2;i++){
        dbg.autoPlotWegoPlayer();
        if(!dbg.executeWego(true).ok)throw Error("Cannot resolve benchmark turn");
      }
      v.resize(innerWidth,innerHeight);
      const gl=v.renderer.getContext(), ext=gl.getExtension("WEBGL_debug_renderer_info");
      window.benchmarkBefore=JSON.stringify(dbg.getState());
      return {scenario,quality:v.qualityTier,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,
        renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):"unknown",
        software:v.isSoftwareRenderer(),browser:navigator.userAgent};
    }""",[args.scenario,args.quality])
    print(result,flush=True)
    if result["software"] and not args.allow_software:
        raise RuntimeError("Software renderer. Use --allow-software only for a smoke test.")
    result["headless"]=args.headless
    result["passes"]={}
    for review,mode,target in [(False,"command",60),(True,"review",30)]:
        if review:
            page.evaluate("__IRON_DEBUG__.watchTurnReview()")
        for name in ("first","warm"):
            intervals=page.evaluate(MEASURE,dict(review=review,seconds=args.seconds,frames=args.frames))
            stats=summarize(intervals,target)
            print(mode,name,stats,flush=True)
            result["passes"][mode+"-"+name]=dict(stats,intervalsMs=intervals)
    if errors or not page.evaluate("benchmarkBefore===JSON.stringify(__IRON_DEBUG__.getState())"):
        raise RuntimeError(errors or "Benchmark mutated battle state")
    return result


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path)
    parser.add_argument("--scenario",default="havel-gate")
    parser.add_argument("--quality",choices=["high","low"],default="high")
    parser.add_argument("--seconds",type=float,default=15)
    parser.add_argument("--frames",type=int,default=0,help="Short functional test per pass")
    parser.add_argument("--chromium",help="Path to installed Chromium or Chrome")
    parser.add_argument("--headless",action="store_true")
    parser.add_argument("--allow-software",action="store_true")
    args=parser.parse_args()
    if args.output.exists() or not 0<args.seconds<=40 or not 0<=args.frames<=60:
        parser.error("Use a new path, 0–40 seconds and at most 60 smoke test frames.")
    handler=partial(Local,directory=str(REPO_ROOT))
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        opts=["--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl"] if args.allow_software else []
        browser=pw.chromium.launch(executable_path=args.chromium or chromium_path(),headless=args.headless,args=opts)
        try:
            page=browser.new_page(viewport=dict(width=1920,height=1080))
            result=run(page,f"http://127.0.0.1:{server.server_port}/",args)
            args.output.write_text(json.dumps(result,indent=2)+"\n")
        finally:
            browser.close()
            server.shutdown()
