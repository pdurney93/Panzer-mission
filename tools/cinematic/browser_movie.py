"""Export an excerpt of the actual player review with in-game sound, offline."""
import argparse
import base64
import hashlib
import json
from PIL import Image
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
from threading import Thread
from playwright.sync_api import sync_playwright
from export_replay import manual_clock, chromium_path, REPO_ROOT
from video_qa import probe_video


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def checkpoint(args):
    """Refuse to splice different game versions or camera ranges together."""
    path=args.work/"capture.json"
    fingerprint=hashlib.sha256()
    for folder in ("assets","field"):
        for file in sorted((REPO_ROOT/folder).rglob("*")):
            if file.is_file():
                fingerprint.update(file.relative_to(REPO_ROOT).as_posix().encode())
                fingerprint.update(hashlib.sha256(file.read_bytes()).digest())
    spec={k:getattr(args,k) for k in ("scenario","turn","start","end","fps","width","height","quality")}
    # Pre-style checkpoints always used the natural finish.
    if getattr(args,"style","natural")!="natural":
        spec["style"]=args.style
    spec["game"]=fingerprint.hexdigest()
    if args.resume:
        if not path.exists() or json.loads(path.read_text())!=spec:
            raise ValueError("Capture settings or game files changed. Choose a fresh work directory.")
    else:
        args.work.mkdir(parents=True,exist_ok=False)
        path.write_text(json.dumps(spec,sort_keys=True,indent=2))


def good_frame(path,width,height):
    try:
        with Image.open(path) as img:
            if img.size!=(width,height) or img.format!="JPEG":
                return False
            img.load()
            return True
    except (OSError,ValueError):
        return False


def render(page, url, args):
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url + "?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null", timeout=240000)
    duration = page.evaluate("""async ([scenario,turn,width,height,quality,style])=>{
      const dbg=__IRON_DEBUG__, v=game.view;
      game.crewSight=true;
      if(quality!=="auto")dbg.setQualityMode(quality);
      dbg.startMission(scenario,"standard");
      v.acrylic=style==="acrylic";
      await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
      for(let i=0;i<turn;i++){
        dbg.autoPlotWegoPlayer();
        if(!dbg.executeWego(true).ok) throw Error("Cannot resolve turn "+(i+1));
      }
      window.beforeReview=JSON.stringify(dbg.getState());
      dbg.watchTurnReview();
      v.resize(width,height);
      return v.cinema.film.duration;
    }""", [args.scenario,args.turn,args.width,args.height,args.quality,args.style])
    if args.end > duration:
        raise ValueError(f"Review ends at {duration}")
    frames = round((args.end - args.start)*args.fps)
    for i in range(frames):
        path=args.work / f"{i:05d}.jpg"
        if args.resume and good_frame(path,args.width,args.height):
            continue
        data = page.evaluate("""t=>{
          game.view.updateCinema(t);
          game.view.render();
          if(game.view.acrylic && !game.view.finish?.uniforms.acrylic.value)
            throw Error("Acrylic finish unavailable on this device");
          return game.canvas.toDataURL("image/jpeg",.97).split(",")[1];
        }""", args.start+i/args.fps)
        part=path.with_suffix(".part")
        part.write_bytes(base64.b64decode(data))
        if not good_frame(part,args.width,args.height):
            raise RuntimeError(f"Invalid framebuffer at {i}")
        part.replace(path)
        if i%12 == 0:
            print(f"{i+1}/{frames}", flush=True)
    audio = page.evaluate("""async ()=>{
      if(beforeReview!==JSON.stringify(__IRON_DEBUG__.getState()))throw Error("Changed state");
      const {mixEffects}=await import('./field/foley.js');
      const c=game.view.cinema;
      const bytes=new Uint8Array(mixEffects(c.film,c.soundCues).buffer);
      let s='';
      for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
      return btoa(s);
    }""")
    (args.work / "review.f32").write_bytes(base64.b64decode(audio))
    return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", default="havel-gate")
    parser.add_argument("--turn", type=int, default=2)
    parser.add_argument("--start", type=float, default=18)
    parser.add_argument("--end", type=float, default=23)
    parser.add_argument("--fps", type=int, default=24, choices=[12,24,30])
    parser.add_argument("--width", type=int, default=960)
    parser.add_argument("--height", type=int, default=540)
    parser.add_argument("--quality", default="auto",choices=["low","high","auto"])
    parser.add_argument("--style", default="natural", choices=["natural","acrylic"])
    parser.add_argument("--resume",action="store_true",help="Validate existing frames and fill gaps")
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if args.style=="acrylic":
        if args.quality=="low":
            parser.error("Acrylic needs the desktop High renderer")
        args.quality="high"
    if args.turn < 1 or not 0 <= args.start < args.end or (args.end-args.start)*args.fps < 1:
        parser.error("Choose a positive turn and a valid frame range")
    if args.width<=0 or args.height<=0 or args.width%2 or args.height%2:
        parser.error("H.264 output requires positive even dimensions")
    if args.out.exists():
        parser.error("Choose a new output filename")
    checkpoint(args)
    args.out.parent.mkdir(parents=True,exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Local,directory=str(REPO_ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=chromium_path(),args=[
            "--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl"])
        try:
            page=browser.new_page(viewport=dict(width=args.width,height=args.height))
            frames=render(page,f"http://127.0.0.1:{server.server_port}/",args)
        finally:
            browser.close()
            server.shutdown()
    encode(args, frames)


def encode(args, frames):
    subprocess.run(["ffmpeg","-v","error","-n","-framerate",str(args.fps),
        "-i",str(args.work/"%05d.jpg"),"-ss",str(args.start),"-f","f32le","-ar","24000",
        "-ac","1","-i",str(args.work/"review.f32"),"-t",str(frames/args.fps),
        "-vf","scale=in_range=full:out_range=tv,format=yuv420p","-color_range","tv",
        "-c:v","libx264","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",
        "-c:a","aac","-ac","2","-ar","48000","-metadata",
        "comment=Adapted armour by Joanthan To (Toshueyi), CC BY 4.0. https://github.com/pdurney93/Panzer-mission/blob/main/CREDITS.md",
        str(args.out)],check=True)
    report=probe_video(args.out,frames,args.fps)
    print(report)
    if not report["pass"]:
        raise RuntimeError("Media verification failed")


if __name__ == "__main__":
    main()
