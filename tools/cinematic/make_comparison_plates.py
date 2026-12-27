"""Build labelled before/after comparison plates and a six-shot overview sheet.

Pure PIL/standard-library script (no external fonts or network needed).
Produces:
  - plate_S<n>_auto_vs_cycles_f<frame>.png     (same recorded instant r / i; camera framing differs by design)
  - plate_matched_cam_f<frame>.png             (identical camera pose & vertical FOV; controlled comparison)
  - overview_six_shots_cycles.png              (3x2 grid of selected Cycles showcase stills)

Usage:
  python3 tools/cinematic/make_comparison_plates.py \
      --package cinematic/replays/havel-gate-round3 \
      --baseline-json /tmp/baseline_matched/baseline_poses.json \
      --baseline-dir /tmp/baseline_matched \
      --stills-dir <dir with still_fXXXX_*.png> \
      --matched-cycles-dir <optional dir with cycles_matched_fXXXX.png> \
      --out-dir cinematic/renders/comparisons \
      --showcase-frames 48,140,228,290,370,525
"""
from __future__ import annotations

import argparse
import glob
import json
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


FONT_BOLD_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def load_font(path: str, size: int):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def atomic_save_png(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp.png")
    img.save(tmp, format="PNG")
    os.replace(tmp, path)


def find_still(stills_dir: Path, frame: int) -> Path:
    matches = sorted(stills_dir.glob(f"still_f{frame:04d}_*.png"))
    if not matches:
        raise FileNotFoundError(f"No Cycles still for frame {frame} in {stills_dir}")
    return matches[0]


def compose_side_by_side(left: Image.Image, right: Image.Image, title: str, left_label: str, right_label: str, footer: str, out_path: Path) -> None:
    pw, ph = 1280, 720
    l_img = left.convert("RGB").resize((pw, ph), Image.Resampling.LANCZOS)
    r_img = right.convert("RGB").resize((pw, ph), Image.Resampling.LANCZOS)
    top_h = 56
    mid_h = 46
    bot_h = 54
    total_w = pw * 2 + 16
    total_h = top_h + ph + mid_h + bot_h
    canvas = Image.new("RGB", (total_w, total_h), (18, 24, 27))
    canvas.paste(l_img, (0, top_h))
    canvas.paste(r_img, (pw + 16, top_h))
    d = ImageDraw.Draw(canvas)
    f_title = load_font(FONT_BOLD_PATH, 23)
    f_lab = load_font(FONT_BOLD_PATH, 18)
    f_foot = load_font(FONT_REG_PATH, 16)
    d.text((18, 14), title, fill=(235, 240, 242), font=f_title)
    d.text((16, top_h + ph + 12), left_label, fill=(255, 214, 130), font=f_lab)
    d.text((pw + 32, top_h + ph + 12), right_label, fill=(150, 225, 255), font=f_lab)
    d.text((18, top_h + ph + mid_h + 12), footer, fill=(205, 214, 220), font=f_foot)
    atomic_save_png(canvas, out_path)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", type=Path, default=Path(__file__).resolve().parents[2] / "cinematic" / "replays" / "havel-gate-round3")
    ap.add_argument("--baseline-json", type=Path, required=True)
    ap.add_argument("--baseline-dir", type=Path, required=True)
    ap.add_argument("--stills-dir", type=Path, required=True)
    ap.add_argument("--matched-cycles-dir", type=Path, default=None)
    ap.add_argument("--out-dir", type=Path, required=True)
    ap.add_argument("--showcase-frames", type=str, default="48,140,228,290,370,525")
    args = ap.parse_args()

    manifest = json.loads((args.package / "manifest.json").read_text(encoding="utf-8"))
    tracks_npz = args.package / manifest["tracksFile"]
    import numpy as np

    tr = np.load(tracks_npz)
    step_t = tr["step_time"]
    rev_t = tr["review_clock"]
    shots_meta = {int(s["number"]): s for s in json.loads((args.package / "cinematography.json").read_text(encoding="utf-8"))["shots"]}
    base_meta = json.loads(args.baseline_json.read_text(encoding="utf-8"))
    snaps_by_frame = {int(s["frame"]): s for s in base_meta["snaps"]}

    frames = [int(x) for x in args.showcase_frames.split(",") if x.strip()]
    overview_panels = []
    made = []

    for f in frames:
        i0 = f - 1
        sp = json.loads((args.package / "shot_plan.json").read_text(encoding="utf-8"))
        fps_v = float(manifest["fps"])
        shot_num = next(int(s["number"]) for s in sp["shots"] if int(round(s["film_start"] * fps_v)) < f <= int(round(s["film_end"] * fps_v)))
        sm = shots_meta.get(shot_num, {})
        shot_id = manifest["shots"][shot_num - 1]["id"]
        before_path = args.baseline_dir / f"before_f{f:04d}.png"
        after_path = find_still(args.stills_dir, f)
        if not before_path.exists():
            raise FileNotFoundError(f"Missing baseline capture {before_path}")

        snap = snaps_by_frame.get(f, {})
        detail1 = snap.get("units", {}).get("1", {}).get("detail0")
        proxy1 = snap.get("units", {}).get("1", {}).get("proxy0")
        detail12 = snap.get("units", {}).get("12", {}).get("detail0")
        browser_cam = snap.get("camFov")
        cam_info = f"browser cam vFOV {browser_cam:.1f} deg; Sherman detail0={detail1}/proxy0={proxy1}, Panzer detail0={detail12}" if browser_cam is not None else "browser v20 High"

        title = f"Before / After — {shot_id} (S{shot_num}) — same recorded simulation instant"
        left_lab = "BEFORE: Iron Front v20 live browser review (Three.js WebGL2, High tier, 1024² shadows)"
        right_lab = f"AFTER: Offline Blender Cycles · {shot_id} camera · {sm.get('lens_mm', '?')} mm lens · f/{sm.get('aperture_fstop', '?')}"
        footer = f"Frame {f}/576 · step clock i = {step_t[i0]:.4f} s · director clock r = {rev_t[i0]:.4f} s | {cam_info} | Same unit poses & recorded events"
        out1 = args.out_dir / f"plate_S{shot_num}_auto_vs_cycles_f{f:04d}.png"
        compose_side_by_side(Image.open(before_path), Image.open(after_path), title, left_lab, right_lab, footer, out1)
        made.append(str(out1))

        if args.matched_cycles_dir is not None:
            mc = args.matched_cycles_dir / f"cycles_matched_f{f:04d}.png"
            if mc.exists():
                m_title = f"Camera-matched before / after — frame {f} ({shot_id}) — identical camera pose & vertical FOV"
                m_left = "BEFORE: v20 browser from recorded auto-director camera pose"
                m_right = f"AFTER: Cycles from identical browser camera pose ({snap.get('blender_lens_mm_vertical_sensor24', 0):.1f} mm vfit lens, DOF off)"
                m_foot = f"Frame {f} · i = {step_t[i0]:.4f} s · r = {rev_t[i0]:.4f} s | browser Sherman detail0={detail1}/proxy0={proxy1}, Panzer detail0={detail12} | Cycles renders imported full meshes at all ranges"
                out2 = args.out_dir / f"plate_matched_cam_f{f:04d}.png"
                compose_side_by_side(Image.open(before_path), Image.open(mc), m_title, m_left, m_right, m_foot, out2)
                made.append(str(out2))

        # Overview grid panel from AFTER still with label strip:
        panel = Image.open(after_path).convert("RGB").resize((800, 450), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (800, 494), (18, 24, 27))
        canvas.paste(panel, (0, 44))
        d = ImageDraw.Draw(canvas)
        d.text((12, 10), f"S{shot_num} {shot_id} · frame {f} · {sm.get('lens_mm', '?')} mm", fill=(235, 240, 242), font=load_font(FONT_BOLD_PATH, 18))
        overview_panels.append(canvas)

    if len(overview_panels) >= 6:
        cols, rows = 3, 2
        ov = Image.new("RGB", (cols * 800 + (cols - 1) * 12, rows * 494 + (rows - 1) * 12), (12, 16, 18))
        for idx, p in enumerate(overview_panels[:6]):
            x = (idx % cols) * 812
            y = (idx // cols) * 506
            ov.paste(p, (x, y))
        out_ov = args.out_dir / "overview_six_shots_cycles.png"
        atomic_save_png(ov, out_ov)
        made.append(str(out_ov))

    (args.out_dir / "plates_manifest.json").write_text(json.dumps({"plates": made}, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"plates_written": len(made), "out_dir": str(args.out_dir)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
