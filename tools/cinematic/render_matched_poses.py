"""Render Cycles frames from exact v20 browser camera poses for controlled before/after comparison.

Run inside Blender with a prebuilt scene .blend:
  blender -b scene.blend -P tools/cinematic/render_matched_poses.py -- \
      --baseline-json /tmp/baseline_matched/baseline_poses.json --out /tmp/matched_cycles \
      --package cinematic/replays/havel-gate-round3 --res 1280x720 --samples 32 --frames 48,290,370

Timeline marker cameras are detached in memory only (the .blend on disk is never overwritten), so
scene.camera stays pinned to the supplied browser camera pose while frame_set(f) evaluates the exact
recorded unit, recoil, wreck and particle F-curves for Blender frame f.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
import time

import bpy
from mathutils import Matrix

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline-json", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--res", type=str, default="1280x720")
    ap.add_argument("--samples", type=int, default=32)
    ap.add_argument("--adaptive-threshold", type=float, default=0.07)
    ap.add_argument("--frames", type=str, default="", help="Comma-separated subset of frames to render (default all in JSON)")
    ap.add_argument("--with-dof", action="store_true", help="Enable camera DOF f/8 (default off for sharp geometry comparison)")
    return ap.parse_args(argv)


def main() -> int:
    args = parse_args()
    data = json.loads(args.baseline_json.read_text(encoding="utf-8"))
    w, h = (int(x) for x in args.res.lower().split("x"))
    scene = bpy.context.scene
    for m in list(scene.timeline_markers):
        m.camera = None
    scene.timeline_markers.clear()

    cd = bpy.data.cameras.new("MatchedBrowserCam")
    cd.sensor_fit = "VERTICAL"
    cd.sensor_height = float(data["snaps"][0]["blender_sensor_height_mm"])
    cd.dof.use_dof = bool(args.with_dof)
    if args.with_dof:
        cd.dof.aperture_fstop = 8.0
    cam = bpy.data.objects.new("MatchedBrowserCam", cd)
    scene.collection.objects.link(cam)
    cam.rotation_mode = "QUATERNION"

    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.use_persistent_data = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.cycles.samples = int(args.samples)
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = float(args.adaptive_threshold)
    scene.cycles.use_denoising = True
    try:
        scene.cycles.denoising_input_passes = "RGB"
    except Exception:
        pass

    subset = {int(x) for x in args.frames.split(",") if x.strip()} if args.frames.strip() else None
    args.out.mkdir(parents=True, exist_ok=True)
    results = []
    for snap in data["snaps"]:
        f = int(snap["frame"])
        if subset is not None and f not in subset:
            continue
        cd.lens = float(snap["blender_lens_mm_vertical_sensor24"])
        scene.frame_set(f)
        cam.matrix_world = Matrix(snap["blender_camera_matrix"])
        scene.camera = cam
        out_path = args.out / f"cycles_matched_f{f:04d}.png"
        scene.render.filepath = str(out_path)
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        dt = time.time() - t0
        results.append({"frame": f, "file": str(out_path), "seconds": round(dt, 3), "lens_mm": cd.lens, "samples": scene.cycles.samples})
        print(f"MATCHED RENDER f={f} seconds={dt:.2f} -> {out_path.name}", flush=True)

    (args.out / "matched_render_log.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
