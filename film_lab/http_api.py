"""Same-origin, loopback-only video finishing for the game's desktop launcher."""

import json
from pathlib import Path
import tempfile
from threading import Lock
import time

from .render import capabilities, finish, inspect, windows, MAX_MB

_worker = Lock()


def handle(req):
    host = f"127.0.0.1:{req.server.server_address[1]}"
    if (
        req.headers.get("Host") != host
        or req.headers.get("Origin") != "http://" + host
        or req.headers.get("X-Iron-Film") != "1"
        or req.path not in ("/film/status", "/film/quote", "/film/render")
    ):
        req.send_error(403)
        return

    def line(**message):
        req.wfile.write(json.dumps(message).encode() + b"\n")
        req.wfile.flush()

    req.send_response(200)
    req.send_header("Content-Type", "application/octet-stream")
    req.send_header("Cache-Control", "no-store")
    req.send_header("Connection", "close")
    req.end_headers()
    req.close_connection = True
    if req.path == "/film/status":
        line(**capabilities())
        return
    if not _worker.acquire(False):
        line(error="Another film is being rendered. Try again when it finishes.")
        return
    try:
        size = int(req.headers["Content-Length"])
        ref_size = int(req.headers.get("X-Reference", "0"))
        budget = int(req.headers.get("X-Credit-Limit", "0"))
        if not (
            0 <= ref_size <= 8 * 1024**2
            and 0 < size - ref_size <= MAX_MB * 1024**2
            and budget >= 0
        ):
            raise ValueError("Choose a smaller clip or reference.")
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.mp4"
            output = Path(directory) / "output.mp4"
            req.connection.settimeout(120)
            remaining = size - ref_size
            with source.open("wb") as dest:
                while remaining:
                    block = req.rfile.read(min(remaining, 256 * 1024))
                    if not block:
                        raise ConnectionResetError()
                    dest.write(block)
                    remaining -= len(block)
            reference = None
            if ref_size:
                data = req.rfile.read(ref_size)
                if not data.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")):
                    raise ValueError("Use a PNG or JPEG reference.")
                reference = Path(directory) / "guide"
                reference.write_bytes(data)
            cuts = json.loads(req.headers.get("X-Shots", "[]"))
            if not isinstance(cuts, list) or len(cuts) > 512:
                raise ValueError("Invalid shot list.")
            if req.path == "/film/quote":
                count, fps, _, _ = inspect(source)
                parts = list(windows(count, fps, cuts))
                line(credits=sum(p[2] for p in parts), parts=len(parts))
                return
            last = 0

            def progress(mode, fraction):
                nonlocal last
                now = time.monotonic()
                if now - last > 0.4:
                    line(step=mode, fraction=fraction)
                    last = now

            mode, note = finish(
                source,
                output,
                budget=budget,
                use_wan=req.headers.get("X-Local-Model") == "wan",
                cuts=cuts,
                reference=reference,
                second=float(req.headers.get("X-Second", 0)),
                progress=progress,
            )
            length = output.stat().st_size if mode != "original" else 0
            line(mode=mode, note=note, size=length)
            if length:
                with output.open("rb") as src:
                    req.copyfile(src, req.wfile)
    except (BrokenPipeError, ConnectionResetError):
        pass
    except Exception:
        line(
            error=(
                "Processing failed. Keep the original MP4. Check your Runway account before retrying any paid job."
                if req.headers.get("X-Credit-Limit", "0") != "0"
                else "Processing failed. Check the video format and local tools. The original is unchanged."
            )
        )
    finally:
        _worker.release()
