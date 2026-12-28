"""Verify Forward+ stills and distinguish incomplete output from a stuck exit."""
import argparse
import json
import subprocess
import time
from pathlib import Path

from PIL import Image

PROJECT = Path(__file__).resolve().parents[2] / "desktop"


def complete(path, size):
    try:
        with Image.open(path) as image:
            if image.format != "PNG" or image.size != size:
                return False
            image.verify()
        with Image.open(path) as image:
            image.load()
        return True
    except (OSError, ValueError, SyntaxError):
        return False


def watch(command, paths, size, idle, grace, poll=.5):
    """Advance the render deadline only when another PNG has passed inspection."""
    if not paths or any(p.exists() for p in paths):
        raise ValueError("Use fresh output paths")
    verified = []
    deadline = time.monotonic() + idle
    with subprocess.Popen(command) as child:
        try:
            while True:
                exited = child.poll() is not None
                while len(verified) < len(paths) and complete(paths[len(verified)], size):
                    verified.append(paths[len(verified)].name)
                    deadline = time.monotonic() + (grace if len(verified) == len(paths) else idle)
                if exited:
                    status = ("incomplete" if len(verified) < len(paths) else
                              "engine_error" if child.returncode else "ok")
                    break
                if time.monotonic() >= deadline:
                    status = "shutdown_timeout" if len(verified) == len(paths) else "render_timeout"
                    break
                time.sleep(poll)
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
    return {"status": status, "verified": verified, "engine_exit": child.returncode}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("frames", nargs="+", type=int)
    parser.add_argument("--godot", default="godot")
    parser.add_argument("--size", default="1280x720")
    parser.add_argument("--performance",action="store_true",
                        help="Use the lower-cost viewer preset, recorded in capture.json")
    parser.add_argument("--idle", type=int, default=300)
    parser.add_argument("--grace", type=int, default=30)
    args = parser.parse_args()
    count = json.loads((args.cache / "replay.json").read_text())["frames"]
    if len(set(args.frames)) != len(args.frames) or not all(1 <= i <= count for i in args.frames):
        parser.error(f"Choose unique frames from 1 to {count}")
    size = tuple(map(int, args.size.split("x")))
    if len(size) != 2 or min(*size, args.idle, args.grace) <= 0:
        parser.error("Expected positive dimensions and timeouts")
    args.out.mkdir(parents=True, exist_ok=False)
    paths = [args.out / f"frame_{i:06d}.png" for i in args.frames]
    command = [args.godot, "--path", str(PROJECT), "--rendering-driver", "vulkan",
               "--audio-driver", "Dummy", "--resolution", args.size, "--",
               str(args.cache.resolve()), "--capture", str(args.out.resolve()),
               ",".join(map(str, args.frames))]
    if args.performance:
        command.append("--performance")
    result = watch(command, paths, size, args.idle, args.grace)
    report = json.dumps(dict(result, frames=args.frames, size=size,
                             preset="performance" if args.performance else "full"), indent=2)
    (args.out / "capture.json").write_text(report + "\n")
    print(report)
    return {"ok": 0, "shutdown_timeout": 3}.get(result["status"], 2)


if __name__ == "__main__":
    raise SystemExit(main())
