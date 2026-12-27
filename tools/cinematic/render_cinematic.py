"""Offline Cycles render driver for Iron Front Command replay packages.

Usage inside Blender 4.2+:
  # Build scene, save .blend and render representative stills:
  blender -b -P tools/cinematic/render_cinematic.py -- \
      --package cinematic/replays/havel-gate-round3 \
      --mode stills --save-blend cinematic/replays/havel-gate-round3/scene.blend \
      --out cinematic/renders/stills --res 1280x720 --samples 32

  # Resumable animation chunk from saved .blend:
  blender -b cinematic/replays/havel-gate-round3/scene.blend \
      -P tools/cinematic/render_cinematic.py -- \
      --mode anim --start 1 --end 96 --out cinematic/renders/frames \
      --res 1280x720 --samples 16 --resume

Options support 720p/1080p/1440p/4k presets (--preset), 24 or 30 fps from the package,
CPU or GPU device (--device, --gpu-backend OPTIX/CUDA), fixed samples (--samples),
and deterministic Cycles seed (scene.cycles.seed = 42, animated_seed=False).
"""
from pathlib import Path
import argparse
import json
import sys
import time
import bpy

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

PRESETS = {
    "720p": (1280, 720),
    "1080p": (1920, 1080),
    "1440p": (2560, 1440),
    "4k": (3840, 2160),
}


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", type=Path, default=TOOLS_DIR.parents[1] / "cinematic" / "replays" / "havel-gate-round3")
    ap.add_argument("--mode", choices=["build", "stills", "anim"], default="stills")
    ap.add_argument("--out", type=Path, default=TOOLS_DIR.parents[1] / "cinematic" / "renders" / "stills")
    ap.add_argument("--preset", choices=list(PRESETS.keys()), default=None)
    ap.add_argument("--res", type=str, default="1280x720", help="WxH pixels (overridden by --preset if given)")
    ap.add_argument("--scale", type=float, default=1.0, help="Percentage scale factor 0..1 on resolution")
    ap.add_argument("--samples", type=int, default=32)
    ap.add_argument("--adaptive-threshold", type=float, default=None, help="Cycles adaptive sampling noise threshold (default: scene value)")
    ap.add_argument("--adaptive-min", type=int, default=None, help="Cycles adaptive min samples (default: scene value)")
    ap.add_argument("--fps", type=int, choices=(24, 30), help="Check package frame rate. Regenerate the package to change it.")
    ap.add_argument("--fx-mode", choices=("native","two-pass","depth"),default="native")
    ap.add_argument("--device", default="CPU", help="CPU or GPU")
    ap.add_argument("--gpu-backend", default="OPTIX", help="OPTIX or CUDA when --device GPU")
    ap.add_argument("--frames", type=str, default="", help="Comma-separated Blender frame numbers for stills")
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int, default=0, help="Last Blender frame inclusive (0 = package end)")
    ap.add_argument("--frame-step", type=int, default=1)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--save-blend", type=Path, default=None)
    ap.add_argument("--log-json", type=Path, default=None)
    ap.add_argument("--no-vfx", action="store_true")
    return ap.parse_args(argv)


def configure_device(scene, device: str, gpu_backend: str = "OPTIX"):
    scene.cycles.device = device.upper()
    if device.upper() == "GPU":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in (gpu_backend.upper(), "OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = backend
                break
            except Exception:
                continue
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True


def camera_for_frame(scene, frame_num: int):
    cam = scene.camera
    markers = sorted([m for m in scene.timeline_markers if m.camera is not None], key=lambda m: m.frame)
    for m in markers:
        if m.frame <= frame_num:
            cam = m.camera
        else:
            break
    return cam


def default_still_frames(pkg) -> list:
    """Representative frames covering the required visual beats of all six shots."""
    shots = pkg.manifest["shots"]
    by_num = {int(s["number"]): s for s in shots}
    fps = float(pkg.manifest["fps"])
    if shots[0]["style"] == "auto":
        return [1 + int((s["film_start"] + s["film_end"])*fps/2) for s in shots]
    frames = []
    # S1: early approach and mid road tracking
    for ft in (0.9, 2.8):
        frames.append(int(round(ft * fps)) + 1)
    # S2: bridge approach
    for ft in (4.8, 6.8):
        frames.append(int(round(ft * fps)) + 1)
    # S3: long-lens traverse start and near completion
    for ft in (9.2, 11.2):
        frames.append(int(round(ft * fps)) + 1)
    # S4: final lay, discharge flash frame, recoil peak frame, smoke cloud frame
    s4 = by_num[4]
    f_fire = float(s4.get("fire_film_time", 289.0 / 24))
    i_fire_idx = int(round(f_fire * fps))
    frames.extend([
        int(round((s4["film_start"] + 0.25) * fps)) + 1,
        i_fire_idx + 1,          # exact discharge frame
        i_fire_idx + 4,          # recoil peak (~3 frames after flash)
        i_fire_idx + 24,         # returning gun + smoke plume
    ])
    # S5: pre-impact approach, exact impact frame, fireball/fragments, smoke & wreck fire
    s5 = by_num[5]
    f_imp = float(s5.get("impact_film_time", 369.0 / 24))
    i_imp_idx = int(round(f_imp * fps))
    frames.extend([
        i_imp_idx - 3,           # shell approaching target
        i_imp_idx + 1,           # impact onset frame
        i_imp_idx + 7,           # fireball & sparks expansion
        i_imp_idx + 30,          # debris arcs, dust ring, hatch flames
        int(round((s5["film_end"] - 0.5) * fps)) + 1,  # late smoke column
    ])
    # S6: wide aftermath advance
    frames.extend([int(round(20.4 * fps)) + 1, int(round(23.0 * fps)) + 1])
    return sorted(set(f for f in frames if 1 <= f <= int(pkg.manifest["nFrames"])))


def shot_label_for_frame(pkg, frame_num: int) -> str:
    for s in pkg.manifest["shots"]:
        f0 = int(round(float(s["film_start"]) * float(pkg.manifest["fps"]))) + 1
        f1 = int(round(float(s["film_end"]) * float(pkg.manifest["fps"])))
        if f0 <= frame_num <= f1:
            return s["id"]
    return "UNKNOWN"


def main() -> int:
    args = parse_args()
    out_dir = args.out.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # Determine resolution:
    if args.preset:
        w, h = PRESETS[args.preset]
    else:
        w, h = [int(x) for x in args.res.lower().split("x")]
    w = max(16, int(round(w * args.scale)))
    h = max(16, int(round(h * args.scale)))

    scene = bpy.context.scene
    is_loaded_blend = bpy.data.filepath != ""

    if args.no_vfx and args.fx_mode in ("two-pass", "depth"):
        raise ValueError("Use --no-vfx with the default single pass")
    if not is_loaded_blend:
        from blender_scene import build_full_scene
        pkg = __import__("replay_io").ReplayPackage(args.package.resolve())
        build_info = build_full_scene(args.package.resolve(), res_x=w, res_y=h, samples=args.samples, device=args.device.upper(), with_vfx=not args.no_vfx and args.fx_mode != "depth")
        # build_full_scene called read_factory_settings which creates a new Scene datablock:
        scene = bpy.context.scene
        print("SCENE_BUILD_STATS", json.dumps(build_info["stats"]))
        print("SCENE_BUILD_TIMINGS", json.dumps(build_info["timings"]))
        print("MATRIX_VERIFY", json.dumps(build_info["matrix_verify"]))
        if not build_info["matrix_verify"]["pass"]:
            raise RuntimeError(f"Unit matrix verification failed: {build_info['matrix_verify']}")
        scene["ifc_package_dir"] = str(args.package.resolve())
    else:
        from replay_io import ReplayPackage
        pkg_dir = Path(bpy.context.scene.get("ifc_package_dir") or args.package.resolve())
        pkg = ReplayPackage(pkg_dir)

    if args.fps and args.fps != pkg.manifest["fps"]:
        raise ValueError("Re-export at the requested fps to keep motion, FX and sound in sync")
    args.fps = pkg.manifest["fps"]
    if args.fx_mode == "depth":
        if any("p_op" in o for o in scene.objects):
            raise ValueError("Rebuild for depth mode without native particle meshes")
        scene.view_layers[0].use_pass_z = True
        nodes = scene.node_tree.nodes
        output = nodes.new("CompositorNodeOutputFile")
        output.base_path = str(out_dir / "depth")
        output.format.file_format = "OPEN_EXR"
        output.format.color_depth = "32"
        output.file_slots[0].path = "z_"
        layers = next(n for n in nodes if n.type == "R_LAYERS")
        scene.node_tree.links.new(layers.outputs["Depth"], output.inputs[0])
    configure_device(scene, args.device, args.gpu_backend)
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.cycles.samples = int(args.samples)
    scene.cycles.use_adaptive_sampling = True
    if args.adaptive_threshold is not None:
        scene.cycles.adaptive_threshold = float(args.adaptive_threshold)
    if args.adaptive_min is not None:
        scene.cycles.adaptive_min_samples = int(args.adaptive_min)
    scene.render.fps = int(round(args.fps))
    scene.render.fps_base = 1.0
    scene.render.use_persistent_data = True
    scene.cycles.seed = 42
    scene.cycles.use_animated_seed = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"

    if args.save_blend is not None:
        args.save_blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(args.save_blend.resolve()), compress=True)
        print("Saved blend:", args.save_blend)

    if args.mode == "build":
        return 0

    manifest_frames = int(pkg.manifest["nFrames"])
    if args.mode == "stills":
        if args.frames.strip():
            frame_list = sorted(set(int(x) for x in args.frames.split(",") if x.strip()))
        else:
            frame_list = default_still_frames(pkg)
        jobs = [(f, out_dir / f"still_f{f:04d}_{shot_label_for_frame(pkg, f)}.png") for f in frame_list]
    else:
        start = max(1, args.start)
        end = args.end if args.end > 0 else manifest_frames
        end = min(end, manifest_frames)
        jobs = [(f, out_dir / f"frame_{f:04d}.png") for f in range(start, end + 1, args.frame_step)]

    if not jobs or any(f < 1 or f > manifest_frames for f, _ in jobs):
        raise ValueError("Invalid frame selection")
    controller = None
    if args.fx_mode == "two-pass":
        from two_pass import TwoPassController
        if not any("p_op" in o for o in scene.objects):
            raise ValueError("Two-pass needs native particle objects")
        controller = TwoPassController(scene)
    log_records = []
    t_all = time.time()
    for f, path in jobs:
        path.parent.mkdir(parents=True, exist_ok=True)
        depth = out_dir / "depth" / f"z_{f:04d}.exr"
        if args.resume and path.exists() and path.stat().st_size > 1024 and (args.fx_mode != "depth" or depth.exists()):
            print(f"SKIP frame {f} (exists): {path.name}", flush=True)
            log_records.append({"frame": f, "file": str(path), "skipped": True})
            continue
        scene.frame_set(int(f))
        cam = camera_for_frame(scene, int(f))
        scene.camera = cam
        scene.render.filepath = str(path)
        t0 = time.time()
        if controller:
            controller.render_frame(f, path, out_dir / "passes", bg_samples=args.samples, fx_samples=args.samples)
        else:
            bpy.ops.render.render(write_still=True)
        dt = time.time() - t0
        rec = {
            "frame": int(f),
            "shot": shot_label_for_frame(pkg, int(f)),
            "camera": cam.name,
            "file": str(path),
            "seconds": round(dt, 3),
            "samples": int(scene.cycles.samples),
            "resolution": [w, h],
            "skipped": False,
        }
        log_records.append(rec)
        print(f"RENDERED f{f:04d} cam={cam.name} time={dt:.2f}s -> {path.name}", flush=True)

    total_dt = time.time() - t_all
    rendered = [r for r in log_records if not r["skipped"]]
    summary = {
        "mode": args.mode,
        "n_requested": len(jobs),
        "n_rendered": len(rendered),
        "n_skipped": len(jobs) - len(rendered),
        "wall_seconds": round(total_dt, 2),
        "mean_seconds_per_rendered_frame": round(sum(r["seconds"] for r in rendered) / len(rendered), 3) if rendered else 0.0,
        "settings": {"resolution": [w, h], "samples": int(args.samples), "device": args.device, "fps": args.fps, "fx_mode":args.fx_mode},
        "frames": log_records,
    }
    log_path = args.log_json or (out_dir / f"render_log_{args.mode}.json")
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("RENDER_SUMMARY", json.dumps({k: v for k, v in summary.items() if k != "frames"}), flush=True)
    return 0


if __name__ == "__main__":
    main()
