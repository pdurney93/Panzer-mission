"""Play, seek, and save an exported MP4 through a local browser."""
import argparse
import hashlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream,"sha256").hexdigest()


def verify(path, executable=None):
    if not path.is_file() or path.suffix.lower() != ".mp4":
        raise ValueError("Pass an existing MP4 file")
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        # Never serve a sibling directory containing full private replay data.
        root = Path(tmp) / "public"
        root.mkdir()
        shutil.copyfile(path, root / "film.mp4")
        (root / "index.html").write_text(
            '<a href="film.mp4" download>Save</a><video src="film.mp4" controls></video>')
        handler = partial(SimpleHTTPRequestHandler, directory=str(root))
        with ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
            browser = pw.chromium.launch(executable_path=executable or shutil.which("chromium"),
                                         args=["--autoplay-policy=no-user-gesture-required"])
            Thread(target=server.serve_forever,daemon=True).start()
            try:
                page = browser.new_page(accept_downloads=True)
                page.set_default_timeout(180000)
                url = f"http://127.0.0.1:{server.server_port}/"
                page.goto(url)
                page.evaluate("""async ()=>{
                  const v=document.querySelector("video");
                  await v.play();
                  if(!v.videoWidth || !Number.isFinite(v.duration)) throw Error("Missing video");
                }""")
                page.wait_for_function("""()=>{
                  const v=document.querySelector("video");
                  return v.currentTime>Math.min(.25,v.duration/3);
                }""")
                page.evaluate("""async ()=>{
                  const v=document.querySelector("video");
                  v.currentTime=Math.max(v.duration/2,v.duration-.4);
                  await v.play();
                }""")
                page.wait_for_function('document.querySelector("video").ended')
                info = page.evaluate("""()=>{
                  const v=document.querySelector("video");
                  return {width:v.videoWidth,height:v.videoHeight,duration:v.duration};
                }""")
                with page.expect_download() as download:
                    page.click("a")
                target = Path(tmp) / "saved.mp4"
                if download.value.url != url+"film.mp4":
                    raise RuntimeError("Unexpected download destination")
                download.value.save_as(target)
                actual = digest(target)
                if actual != digest(path):
                    raise RuntimeError("Saved file differs from the recording")
                return dict(info, sha256=actual)
            finally:
                browser.close()
                server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("film", type=Path)
    parser.add_argument("--chromium", help="Path to Chromium with MP4 support")
    args = parser.parse_args()
    print(verify(args.film.resolve(), args.chromium))
