#!/usr/bin/env python3
"""Encode rendered PNG frames plus spatial WAV audio into H.264/AAC MP4 and verify with ffprobe.

Checks that every frame in [start, end] exists (never silently encodes a partial sequence).
"""
from pathlib import Path
import argparse
import json
import subprocess
import sys
import wave

from video_qa import probe_video


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames-dir", type=Path, required=True)
    ap.add_argument("--pattern", default="frame_%04d.png")
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int)
    ap.add_argument("--fps", type=int, choices=(24, 30), default=24)
    ap.add_argument("--audio", type=Path, default=None)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--crf", type=int, default=19)
    ap.add_argument("--preset", default="slow")
    args = ap.parse_args()

    if args.end is None:
        if args.audio is None:
            ap.error("Supply --end for a silent sequence")
        with wave.open(str(args.audio), "rb") as audio:
            args.end = round(audio.getnframes() * args.fps / audio.getframerate())
    if not 1 <= args.start <= args.end:
        ap.error("Invalid frame range")
    frames = args.end - args.start + 1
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
        cmd += ["-ss", str((args.start - 1) / args.fps), "-i", str(args.audio)]
    cmd += [
        "-c:v", "libx264", "-preset", args.preset, "-crf", str(args.crf),
        "-pix_fmt", "yuv420p", "-r", f"{args.fps:g}",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
    ]
    if args.audio is not None:
        cmd += ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
    cmd += ["-t", str(frames / args.fps), "-metadata",
            "comment=Adapted armour by Joanthan To (Toshueyi), CC BY 4.0. "
            "https://github.com/pdurney93/Panzer-mission/blob/main/CREDITS.md",
            "-movflags", "+faststart", str(args.out)]
    subprocess.run(cmd, check=True)

    report = probe_video(args.out, frames, args.fps, args.audio is not None)
    report["frameRange"] = [args.start, args.end]
    out_rep = args.out.with_suffix(".video_report.json")
    out_rep.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
