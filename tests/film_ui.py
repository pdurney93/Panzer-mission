"""Use the real Film Lab and launcher with a stand-in for the paid service."""

import base64
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from film_lab import render


class Handler(runpy.run_path(str(ROOT / "start-local.py"))["RangeHandler"]):
    def log_message(self, *args):
        pass

    def __init__(self, *args):
        super().__init__(*args, directory=str(ROOT))


def test(page, base, root):
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(60000)
    page.goto(base + "/HOW-TO-RUN.txt")
    page.evaluate("""async()=>{
        document.body.replaceChildren();
        const {openFilmLab}=await import('/field/filmLab.js');
        await openFilmLab();
    }""")
    source = root / "source.mp4"
    guide = root / "guide.png"
    render.run(
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=320x176:duration=2:rate=24",
        "-c:v",
        "libx264",
        source,
    )
    render.run("ffmpeg", "-v", "error", "-i", source, "-frames:v", "1", guide)

    def button(name):
        return page.locator(f"[data-fl={name}]")

    def edit(body, target, progress):
        progress(0.4)
        target.write_bytes(base64.b64decode(body["videoUri"].split(",")[1]))

    button("file").set_input_files(source)
    with patch.object(
        render.Runway, "balance", return_value=56
    ) as credit, patch.object(render.Runway, "generate", side_effect=edit) as cloud:
        button("cloud").click()
        button("consent").wait_for()
        assert "56 API credits" in button("price").text_content()
        credit.assert_not_called()
        cloud.assert_not_called()
        button("guide").set_input_files(guide)
        button("pay").click()
        page.wait_for_function("document.querySelector('.film-lab progress').hidden")
        assert button("mark").text_content() == "AI RESTYLE", button(
            "status"
        ).text_content()
        credit.assert_called_once()
        cloud.assert_called_once()
        assert cloud.call_args.args[0]["keyframes"][0]["seconds"] == 0
        button("compare").click()
        assert button("mark").text_content() == "ORIGINAL"
        with page.expect_download() as dl:
            button("save").click()
        assert Path(dl.value.path()).read_bytes() == source.read_bytes()
        button("exit").click()
        assert not errors, errors
        print(
            "PASS Consent, estimate, reference upload, progress, comparison and untouched original"
        )


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, patch.dict(
        os.environ, {"RUNWAYML_API_SECRET": "mock"}
    ), patch.object(
        render, "urlopen", side_effect=AssertionError("Unexpected remote request")
    ), ThreadingHTTPServer(
        ("127.0.0.1", 0), Handler
    ) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        try:
            page = browser.new_page()
            assert (
                page.request.post(
                    base + "/film/status",
                    headers={"Origin": "https://other.invalid", "X-Iron-Film": "1"},
                ).status
                == 403
            )
            test(page, base, Path(tmp))
        finally:
            browser.close()
            server.shutdown()
