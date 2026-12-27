#!/usr/bin/env python3
"""Encode rendered PNG frames plus spatial WAV audio into H.264/AAC MP4 and verify with ffprobe.

Checks that every frame in [start, end] exists (never silently encodes a partial sequence).
"""
from pathlib import Path
import argparse
import json
import subprocess
import sys


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames-dir", type=Path, required=True)
    ap.add_argument("--pattern", default="frame_%04d.png")
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int, default=576)
    ap.add_argument("--fps", type=float, default=24.0)
    ap.add_argument("--audio", type=Path, default=None)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--crf", type=int, default=19)
    ap.add_argument("--preset", default="slow")
    args = ap.parse_args()

    missing = []
    for f in range(args.start, args.end + 1):
        p = args.frames_dir / (args.pattern % f)
        if not p.exists() or p.stat().st_size < 1024:
            missing.append(str(p))
    if missing:
        raise RuntimeError(f"Refusing to encode: {len(missing)} frames missing (first: {missing[:5]})")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
        "-framerate", f"{args.fps:g}", "-start_number", str(args.start),
        "-i", str(args.frames_dir / args.pattern),
    ]
    if args.audio is not None:
        cmd += ["-i", str(args.audio)]
    cmd += [
        "-c:v", "libx264", "-preset", args.preset, "-crf", str(args.crf),
        "-pix_fmt", "yuv420p", "-r", f"{args.fps:g}",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
    ]
    if args.audio is not None:
        cmd += ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest"]
    cmd += ["-movflags", "+faststart", str(args.out)]
    subprocess.run(cmd, check=True)

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(args.out)],
        capture_output=True, text=True, check=True,
    )
    info = json.loads(probe.stdout)
    v_stream = next(s for s in info["streams"] if s["codec_type"] == "video")
    a_stream = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    expected_frames = args.end - args.start + 1
    actual_frames = int(v_stream.get("nb_frames", expected_frames))
    duration = float(info["format"]["duration"])
    checks = {
        "codecH264": v_stream["codec_name"] == "h264",
        "pixFmtYuv420p": v_stream.get("pix_fmt") == "yuv420p",
        "frameCountMatch": actual_frames == expected_frames,
        "fpsMatch": v_stream.get("r_frame_rate") == f"{int(round(args.fps))}/1",
        "durationNearExpected": abs(duration - expected_frames / args.fps) < 0.08,
        "audioPresent": (a_stream is not None) if args.audio is not None else True,
    }
    report = {
        "mp4": str(args.out.resolve()),
        "bytes": args.out.stat().st_size,
        "duration": duration,
        "video": {k: v_stream.get(k) for k in ("codec_name", "width", "height", "pix_fmt", "r_frame_rate", "nb_frames")},
        "audio": ({k: a_stream.get(k) for k in ("codec_name", "channels", "sample_rate")} if a_stream else None),
        "checks": checks,
        "pass": all(checks.values()),
    }
    out_rep = args.out.with_suffix(".video_report.json")
    out_rep.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
