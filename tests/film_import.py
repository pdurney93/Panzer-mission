"""Open a real MP4 in desktop Film Lab and verify the saved bytes offline."""
import hashlib
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import shutil
import sys

from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def check(page,base,source):
    page.set_default_timeout(180000)
    page.goto(base+"/HOW-TO-RUN.txt")
    requests=[]
    page.on("request",lambda req:requests.append(req.url) if req.method=="POST" else None)
    # Simulate an installed processor without contacting an external model.
    page.route("**/film/status",lambda r:r.fulfill(json={"maxMB":128,"local":True}))
    page.evaluate("""async()=>{
      document.body.replaceChildren();
      const {openFilmLab}=await import('/field/filmLab.js');
      await openFilmLab();
    }""")
    page.locator("[data-fl=file]").set_input_files(source)
    page.wait_for_function("()=>{const v=document.querySelector('video');if(v.error) throw Error(v.error.message);return v.readyState>=2}")
    assert page.locator("[data-fl=local]").is_disabled()==(source.stat().st_size>128*1024**2)
    page.evaluate("""async()=>{
      const v=document.querySelector("video");
      v.currentTime=v.duration*.5;
      v.muted=true;
      await v.play();
    }""")
    page.wait_for_function("document.querySelector('video').currentTime>document.querySelector('video').duration*.5")
    with TemporaryDirectory() as tmp:
        with page.expect_download() as download:
            page.locator("[data-fl=save]").click()
        dst=Path(tmp)/"saved.mp4"
        download.value.save_as(dst)
        assert digest(dst)==digest(source)
    assert requests==[base+"/film/status"],requests
    print("PASS",source.name,page.locator("[data-fl=status]").inner_text(),flush=True)


if __name__=="__main__":
    handler=partial(LocalHandler,directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        try:
            for path in sys.argv[1:]:
                page=browser.new_page(accept_downloads=True)
                check(page,f"http://127.0.0.1:{server.server_port}",Path(path).resolve())
                page.close()
        finally:
            browser.close()
            server.shutdown()
