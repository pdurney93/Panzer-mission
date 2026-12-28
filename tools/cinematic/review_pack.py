"""Assemble and test a portable field film screening from real exports."""
from contextlib import contextmanager
import sys
import argparse
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

from check_download import digest
from video_qa import probe_video

ROOT=Path(__file__).resolve().parents[2]
FILMS=[
    ("Iron-Front-Gameplay.mp4","Havel.jpg",63,30,8),
    ("Elbe-Crossing-Acrylic-Portable.mp4","Elbe.jpg",60,30,27),
    ("Iron-Front-Campaigns.mp4","Campaign.jpg",90,24,24.3),
]


@contextmanager
def local_server(folder):
    # Match the launch path on machines that restrict file URLs.
    cmd=[sys.executable,"-u",str(folder.resolve()/"start-local.py"),"--port","0","--no-browser"]
    with subprocess.Popen(cmd,stdout=subprocess.PIPE,text=True) as server:
        try:
            url=server.stdout.readline().split()[-1]
            if not url.startswith("http://127.0.0.1:"):
                raise RuntimeError("Local server failed")
            yield url
        finally:
            server.terminate()


def check(folder, screenshot):
    with local_server(folder) as url, sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),
                                  args=["--autoplay-policy=no-user-gesture-required"])
        try:
            page=browser.new_page(accept_downloads=True,viewport=dict(width=1440,height=950))
            errors=[]
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.set_default_timeout(90000)
            page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(url) else route.abort())
            page.goto(url)
            assert page.evaluate("[...document.images].every(img=>img.complete && img.naturalWidth>0)")
            if screenshot:
                page.screenshot(path=screenshot,full_page=True)
            for idx,(filename,_,seconds,_,_) in enumerate(FILMS):
                page.locator("aside button").nth(idx).click()
                size=page.evaluate("""async ()=>{
                  const v=document.querySelector("video");
                  await v.play();
                  await new Promise(resolve=>{v.onseeked=resolve;v.currentTime=v.duration/2});
                  v.pause();
                  return [v.videoWidth,v.videoHeight,Math.round(v.duration)];
                }""")
                assert size==[1280,720,seconds],size
                with page.expect_download() as pending:
                    page.locator("#download").click()
                saved=pending.value
                assert saved.suggested_filename==filename
                assert digest(saved.path())==digest(folder/filename)
                print("PASS offline playback, seek and download",filename,flush=True)
            for item in page.locator(".bar input").all():
                item.press("Home")
                assert item.evaluate("i=>i.closest('figure').querySelector('.pair').style.getPropertyValue('--split')")=="0%"
                item.press("End")
                assert item.input_value()=="100"
            page.set_viewport_size(dict(width=390,height=844))
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            page.locator("nav a").first.click()
            assert page.locator("#roster button").count()>0
            assert not errors,errors
        finally:
            browser.close()


def package(assets,out,screenshot):
    if out.exists():
        raise FileExistsError(out)
    with TemporaryDirectory() as tmp:
        folder=Path(tmp)/"Iron-Front-Films"
        folder.mkdir()
        shutil.copyfile(Path(__file__).with_name("screening.html"),folder/"index.html")
        for file in ("CREDITS.md","start-local.py","start-local.bat"):
            shutil.copyfile(ROOT/file,folder/file)
        shutil.copytree(ROOT/"licenses",folder/"licenses")
        for key in ("Scout","Sherman","House-0-0","House-1-1"):
            for path in (ROOT/"docs"/"render-tests").glob(key+"-*"):
                shutil.copyfile(path,folder/path.name)
        for name in ("Campaigns.jpg","Havel-Turn-3.html"):
            shutil.copyfile(assets/name,folder/name)
        for name,poster,seconds,fps,at in FILMS:
            report=probe_video(assets/name,seconds*fps,fps)
            if not report["pass"]:
                raise ValueError(report)
            shutil.copyfile(assets/name,folder/name)
            subprocess.run(["ffmpeg","-v","error","-threads","2","-ss",str(at),
                            "-i",str(assets/name),"-frames:v","1","-q:v","2",str(folder/poster)],check=True)
        (folder/"README.txt").write_text(
            "Extract this folder and open index.html in a modern browser.\n"
            "If your browser restricts local pages, run python3 start-local.py or\n"
            "use start-local.bat on Windows with Python 3 installed.\n"
            "The three MP4 files also open directly in a media player.\n"
            "Keep all images and the interactive map alongside index.html.\n")
        check(folder,screenshot)
        with ZipFile(out,"x") as archive:
            for path in sorted(folder.rglob("*")):
                if path.is_file():
                    archive.write(path,path.relative_to(tmp))
        with ZipFile(out) as archive:
            assert archive.testzip() is None


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("assets",type=Path)
    cli.add_argument("out",type=Path)
    cli.add_argument("--screenshot",type=Path)
    args=cli.parse_args()
    package(args.assets,args.out,args.screenshot)
