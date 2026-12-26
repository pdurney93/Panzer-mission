"""Keep the game audio and timing authoritative across both render paths."""

import base64
from fractions import Fraction
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from urllib.request import Request, urlopen
from urllib.parse import quote

from . import wan
from .local import CREDIT, MODEL, enhance

RATE = 28  # Aleph 2 credits per second, two second minimum
MAX_MB = 128
PROMPT = (
    "Make this WWII game replay look like live-action 35 mm location footage in northern Europe in 1945. "
    "Preserve the exact camera moves, cuts, subject identities, hull proportions, barrel direction, uniform colours, "
    "troop count, trajectories and timing of every shot, impact and reaction. Keep existing markings. "
    "Photographic natural light, scuffed dirty steel, damp soil, real vegetation and airborne dust. "
    "Do not add people, vehicles, explosions, text, new actions or camera motion."
)


def capabilities():
    tools = bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))
    local = False
    if tools and MODEL.is_file() and importlib.util.find_spec("cv2"):
        try:
            import cv2

            local = hasattr(cv2, "dnn_superres")
        except (ImportError, OSError):
            pass
    return {
        "local": local,
        "wan": tools and wan.available(),
        "cloud": tools and bool(os.getenv("RUNWAYML_API_SECRET")),
        "tools": tools,
        "rate": RATE,
        "maxMB": MAX_MB,
    }


def run(*args):
    return subprocess.run(
        [str(x) for x in args],
        check=True,
        timeout=300,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    ).stdout


def inspect(path):
    raw = run(
        "ffprobe",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-f",
        "mov",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height,codec_name,avg_frame_rate,nb_frames,duration",
        "-of",
        "json",
        path,
    )
    v = json.loads(raw)["streams"][0]
    fps = Fraction(v["avg_frame_rate"])
    count = int(v["nb_frames"])
    w, h = int(v["width"]), int(v["height"])
    if not (
        v["codec_name"] in ("h264", "hevc", "vp9", "av1")
        and 1 <= fps <= 60
        and 0 < count <= fps * 120
        and 0 < w <= 1920
        and 0 < h <= 1080
        and w % 2 == h % 2 == 0
        and abs(float(v["duration"]) - count / fps) < 0.1
    ):
        raise ValueError(
            "Choose a constant-rate MP4 up to 1080p, 60 fps and two minutes."
        )
    return count, fps, w, h


def windows(count, fps, cuts=()):
    # Prefer real camera cuts. Bound each upload and spread long takes evenly.
    marks = sorted({round(float(t) * fps) for t in cuts if 0 < float(t) < count / fps})
    start = 0
    while start < count:
        remaining = count - start
        pieces = math.ceil(remaining / (8 * fps))
        end = count
        if pieces > 1:
            ideal = start + round(remaining / pieces)
            candidates = [
                m
                for m in marks
                if 2 * fps <= m - start <= 8 * fps and count - m >= 2 * fps
            ]
            end = min(candidates, key=lambda m: abs(m - ideal), default=ideal)
        yield start, end, RATE * max(2, math.ceil((end - start) / fps))
        start = end


class Runway:
    def __init__(self):
        self.headers = {
            "Authorization": "Bearer " + os.environ["RUNWAYML_API_SECRET"],
            "X-Runway-Version": "2024-11-06",
            "Content-Type": "application/json",
        }

    def request(self, path, body=None):
        req = Request(
            "https://api.dev.runwayml.com/v1/" + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers=self.headers,
        )
        with urlopen(req, timeout=75) as result:
            return json.load(result)

    def balance(self):
        return int(self.request("organization")["creditBalance"])

    def generate(self, body, target, progress):
        # Never retry a paid POST. A timeout may occur after the job was accepted.
        task = self.request("video_to_video", body)
        task_id = quote(task["id"], safe="")
        for _ in range(240):
            time.sleep(5)
            state = self.request("tasks/" + task_id)
            if state["status"] in ("FAILED", "CANCELED", "CANCELLED", "ABORTED"):
                raise ValueError("Runway did not finish the shot.")
            progress(float(state.get("progress") or 0))
            if state["status"] != "SUCCEEDED":
                continue
            url = state["output"][0]
            if not url.startswith("https://"):
                raise ValueError("Invalid output URL.")
            # No authorization header on the signed media download.
            with urlopen(url, timeout=120) as result, target.open("wb") as out:
                while chunk := result.read(1024 * 256):
                    if out.tell() + len(chunk) > MAX_MB * 1024**2:
                        raise ValueError("Oversize result.")
                    out.write(chunk)
            return
        raise TimeoutError("Runway took more than 20 minutes.")


def uri(mime, raw):
    value = "data:" + mime + ";base64," + base64.b64encode(raw).decode()
    if len(value) > 5242880:
        raise ValueError("Media exceeds Runway input limit.")
    return value


def restyle(source, output, info, spans, client, progress, reference=None, second=0):
    count, fps, w, h = info
    with tempfile.TemporaryDirectory() as td:
        root = Path(td)
        if reference:
            if not 0 <= second < count / fps:
                raise ValueError("Reference time outside this film.")
            jpg = run(
                "ffmpeg",
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-f",
                "image2pipe",
                "-i",
                reference,
                "-frames:v",
                "1",
                "-vf",
                "scale='min(iw,1280)':-2",
                "-q:v",
                "2",
                "-f",
                "mjpeg",
                "pipe:1",
            )
        parts = []
        for i, (start, end, cost) in enumerate(spans):
            progress("cloud", start / count)
            if i and client.balance() < sum(s[2] for s in spans[i:]):
                raise ValueError("Insufficient balance for remaining shots.")
            length = end - start
            silent = root / "silent.mp4"
            run(
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-ss",
                float(start / fps),
                "-protocol_whitelist",
                "file",
                "-f",
                "mov",
                "-i",
                source,
                "-an",
                "-map",
                "0:v:0",
                "-map_metadata",
                "-1",
                "-map_chapters",
                "-1",
                "-frames:v",
                length,
                "-vf",
                "scale='min(1280,iw)':-2",
                "-r",
                fps,
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-pix_fmt",
                "yuv420p",
                "-crf",
                "17",
                "-maxrate",
                "2700k",
                "-bufsize",
                "2700k",
                "-movflags",
                "+faststart",
                silent,
            )
            raw = silent.read_bytes()
            body = {
                "model": "aleph2",
                "promptText": PROMPT,
                "videoUri": uri("video/mp4", raw),
                "seed": int.from_bytes(hashlib.sha256(raw).digest()[:4], "big"),
            }
            if reference and start / fps <= second < end / fps:
                body["keyframes"] = [
                    {
                        "seconds": second - float(start / fps),
                        "uri": uri("image/jpeg", jpg),
                    }
                ]
            result = root / "edited.mp4"
            client.generate(
                body,
                result,
                lambda f: progress(
                    "cloud", (start + min(1, max(0, f)) * length) / count
                ),
            )
            n, rate, _, _ = inspect(result)
            if abs(n / rate - length / fps) > 1.05:
                raise ValueError("Edited shot changed length.")
            part = f"part{i}.mp4"
            # Restore exact input geometry and frame count, even at a different output FPS.
            vf = (
                f"setpts=(PTS-STARTPTS)*{float(length*rate/(fps*n))},fps={fps},"
                f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,"
                "setsar=1,tpad=stop_mode=clone:stop_duration=1"
            )
            run(
                "ffmpeg",
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-f",
                "mov",
                "-i",
                result,
                "-an",
                "-vf",
                vf,
                "-frames:v",
                length,
                "-c:v",
                "libx264",
                "-crf",
                "16",
                "-pix_fmt",
                "yuv420p",
                root / part,
            )
            parts.append("file " + part)
        manifest = root / "segments.txt"
        manifest.write_text("\n".join(parts) + "\n")
        run(
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "concat",
            "-safe",
            1,
            "-i",
            manifest,
            "-i",
            source,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0?",
            "-c",
            "copy",
            "-metadata",
            "comment=" + CREDIT,
            "-movflags",
            "+faststart",
            output,
        )
        if inspect(output)[:2] != (count, fps):
            raise ValueError("Unexpected output timing.")


def finish(
    source,
    output,
    *,
    budget=0,
    use_wan=False,
    cuts=(),
    reference=None,
    second=0,
    progress=lambda mode, f: None,
):
    info = inspect(source)
    spans = list(windows(*info[:2], cuts))
    total = sum(cost for _, _, cost in spans)
    flags = capabilities()
    reason = ""
    if budget:
        if total > budget:
            raise ValueError(
                "Credit estimate changed. Reopen the preview before continuing."
            )
        ready = False
        if flags["cloud"]:
            client = Runway()
            try:
                ready = client.balance() >= total
            except (OSError, ValueError, KeyError, TypeError):
                pass
        if ready:
            try:
                restyle(
                    source, output, info, spans, client, progress, reference, second
                )
                return "cloud", ""
            except (BrokenPipeError, ConnectionResetError):
                raise
            except Exception:
                reason = (
                    "Cloud edit incomplete. Check Runway for charges before retrying."
                )
        else:
            reason = "Cloud unavailable or balance too low. No render was submitted."
    if (use_wan or budget) and flags.get("wan"):
        try:
            wan.render_video(source, output, info, cuts, progress)
            if inspect(output)[:2] != info[:2]:
                raise ValueError("Unexpected output timing.")
            return "wan", reason
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception:
            reason = (
                reason + " Wan unavailable. Check the checkpoint and CUDA memory."
            ).strip()
    if flags["local"]:
        enhance(source, output, lambda f: progress("local", f))
        return "local", reason
    return "original", reason or "No local model installed."
