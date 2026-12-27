#!/usr/bin/env python3
"""Phase 2 offline cinematic QA verification (spec section 20).

Pure-Python package/scene checks (system Python):
  python3 tools/cinematic/verify_cinematic.py --package cinematic/replays/havel-gate-round3 \
      [--video path.mp4] [--wav path.wav] [--out qa_report.json]

Blender-evaluated world-pivot / muzzle accuracy check on saved .blend:
  blender -b scene.blend -P tools/cinematic/verify_cinematic.py -- --blender-check --blender-out blender_verify.json
"""
from pathlib import Path
import argparse
import json
import sys
import numpy as np

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from replay_io import ReplayPackage  # noqa: E402
from cinematographer import SceneContext, obstructed
from render_audio import quat_to_rot
from video_qa import probe_video
from review_clock import review_to_step  # noqa: E402


def point_in_oriented_lot(px, py, b, margin: float = 0.0) -> bool:
    fx, fy = b["fwd"]
    rx, ry = fy, -fx
    dx, dy = px - b["cx"], py - b["cy"]
    local_f = dx * fx + dy * fy
    local_r = dx * rx + dy * ry
    return abs(local_f) <= (b["hy"] - margin) and abs(local_r) <= (b["hx"] - margin) and (b["z0"] - 0.5) <= b["_pz"] <= (b["z0"] + b["hz"] + margin)


def wreck_transition(before, at):
    return (before, at) == (0, 1)


def aligned_pose(hull, muzzle, wreck):
    """Only a live, forward-facing bore can measure the gun-forward envelope."""
    a, b = hull[:, :3, 1], muzzle[:, :3, 1]
    cosine = np.sum(a*b, axis=1) / (np.linalg.norm(a, axis=1)*np.linalg.norm(b, axis=1))
    indices = np.flatnonzero((wreck == 0) & (cosine > 1-1e-7))
    if not len(indices):
        raise ValueError("No aligned intact pose in the benchmark")
    return int(indices[0])


def run_package_checks(package_dir: Path, video_path: Path | None = None, wav_path: Path | None = None, start=1, end=None) -> dict:
    pkg = ReplayPackage(package_dir.resolve())
    m = pkg.manifest
    ctx = SceneContext(pkg)
    grid = ctx.grid
    checks = {}
    metrics = {}

    # 1. Determinism & simulation integrity (from recorded two-pass browser verification):
    v = m.get("verification", {})
    det = v.get("determinism", {})
    fields = ["state", "steps", "pivotAnim"]
    if "geometrySha256Run1" in det or "geometrySha256Run2" in det:
        fields.append("geometry")
    checks["two_pass_determinism"] = bool(det.get("pass")) and all(
        det.get(k + "Sha256Run1") and det.get(k + "Sha256Run1") == det.get(k + "Sha256Run2")
        for k in fields
    )
    checks["reexecute_final_turn_ok"] = bool(v.get("reexecuteFinalTurnFromSavedPlanningState", {}).get("ok"))
    checks["engine_state_unchanged_by_viewing"] = bool(v.get("engineStateUnchangedByReviewSampling"))
    metrics["state_sha256"] = det.get("stateSha256Run1")
    metrics["expected_rng_state"] = v.get("reexecuteFinalTurnFromSavedPlanningState", {}).get("expectedRng")

    # 2. Coordinate/matrix self-consistency:
    sc = pkg.verify_self_consistency()
    checks["matrix_self_consistency_lt_1mm"] = bool(sc["pass"])
    metrics["self_consistency"] = sc

    # 3. Clock domain consistency across all frames:
    st = pkg.tracks["step_time"]
    rc = pkg.tracks["review_clock"]
    shots_ref = m["gameShotsReference"]
    i_from_r = review_to_step(shots_ref, rc)
    clock_err = float(np.max(np.abs(i_from_r - st)))
    checks["step_clock_from_review_clock_exact"] = clock_err < 1e-9
    metrics["step_from_review_clock_max_err_s"] = clock_err

    # Strict monotonicity inside each shot:
    shot_arr = pkg.tracks["shot_index"]
    checks["film_length_matches_fps"] = len(st) == m["nFrames"] == round(m["filmDuration"]*m["fps"])
    checks["frame_times_match_fps"] = np.allclose(
        pkg.tracks["film_time"], np.arange(len(st))/m["fps"], rtol=0, atol=1e-8)
    mono_ok = True
    min_d_step = 1e9
    for sn in np.unique(shot_arr):
        sub = st[shot_arr == sn]
        d = np.diff(sub)
        if d.size:
            min_d_step = min(min_d_step, float(d.min()))
        if np.any(d <= 0):
            mono_ok = False
    checks["step_time_strictly_monotone_within_shots"] = mono_ok
    metrics["min_step_time_increment_s"] = min_d_step

    # 4. Exact event frame anchors:
    by_num = {int(s["number"]): s for s in m["shots"]}
    uids = list(map(int, pkg.tracks["unit_ids"]))
    W = ctx.world
    benchmark = by_num[1]["id"] == "S1_ROAD_ADVANCE"
    if benchmark:
        s4 = by_num[4]
        f_fire_idx = int(round(float(s4["fire_film_time"]) * float(m["fps"])))
        st_at_fire = float(st[f_fire_idx])
        checks["s4_discharge_on_exact_frame_step_time"] = abs(st_at_fire - float(s4["step_time_fire"])) < 1e-9
        s5 = by_num[5]
        f_imp_idx = int(round(float(s5["impact_film_time"]) * float(m["fps"])))
        st_at_imp = float(st[f_imp_idx])
        p12_col = uids.index(12)
        w_before = int(pkg.tracks["wreck"][f_imp_idx - 1, p12_col])
        w_at = int(pkg.tracks["wreck"][f_imp_idx, p12_col])
        checks["s5_impact_on_exact_frame_step_time"] = abs(st_at_imp - float(s5["step_time_impact"])) < 1e-9
        metrics["s4_discharge_blender_frame"] = f_fire_idx + 1
        metrics["s4_discharge_step_time"] = st_at_fire
        metrics["s5_impact_blender_frame"] = f_imp_idx + 1
        metrics["s5_impact_step_time"] = st_at_imp
        metrics["panzer12_wreck_before_and_at_impact_frame"] = [w_before, w_at]
        checks["panzer12_wreck_transition_at_impact"] = wreck_transition(w_before, w_at)

        # 5. Vehicle dimensions vs SCALE.md / profiles:
        # Compute exact metric local coordinates per slot: p_local_m = (W_slot[:3,:3]/colScale)^T @ (p_world_m - t_slot).
        # For imported hull body we measure the hull mesh slot ('full0') along its local axes (same convention
        # as tests/smoke.py body.geometry.boundingBox * (1/metre)), converted to metres.
        dim_results = {}
        for uid, label, hull_label in ((1, "Sherman M4A3", "full0"), (12, "Panzer IV H", "full0"), (5, "M10 Wolverine", "suspension")):
            tmpl = m["templates"][m["units"][uids.index(uid)]["archetype"]]
            hull_slot = None
            for s_key, (_fl, _ps, _pf, lbl) in pkg.labels_by_unit_slot[uid].items():
                if lbl == hull_label:
                    hull_slot = s_key
                    break
            flat_h = pkg.unit_pivot_flat[(uid, hull_slot)]
            f_idx = aligned_pose(W[:, flat_h], W[:, pkg.pivot_flat(uid, "muzzle")],
                                 pkg.tracks["wreck"][:, uids.index(uid)])
            M_h = W[f_idx, flat_h]
            A_h = M_h[:3, :3]
            col_sc = float(np.mean(np.linalg.norm(A_h, axis=0)))
            R_h = A_h / col_sc  # unit rotation

            # Local metric extents of hull body mesh:
            hull_pts_m = []
            for p in tmpl["pivots"]:
                if p["label"] != hull_label:
                    continue
                for g in p["groups"]:
                    for md in g["meshes"]:
                        pos = pkg.mesh_array(md["pos"])
                        vb = np.stack([pos[:, 0], -pos[:, 2], pos[:, 1], np.ones(len(pos))], axis=1)
                        pw = (vb @ M_h.T)[:, :3]
                        pl = (pw - M_h[:3, 3][None, :]) @ R_h  # row vector * rotation
                        hull_pts_m.append(pl)
            hp = np.concatenate(hull_pts_m, axis=0)
            ext = hp.max(axis=0) - hp.min(axis=0)
            # In Blender local axes of pivot: width along X, length along Y (= -z_three), height along Z:
            width_m = float(min(ext[0], ext[1]))
            length_m = float(max(ext[0], ext[1]))
            height_m = float(ext[2])

            # Gun-forward envelope: project hull world points along horizontal bore direction from rear bumper to muzzle:
            # Collect all chassis body points in world (excluding turret/gun/barrel meshes):
            chassis_w = []
            for p in tmpl["pivots"]:
                lbl = p["label"]
                if lbl.startswith("full") and lbl in ("full1", "full2"):
                    continue
                if lbl in ("turret", "gun", "recoilSlide", "muzzle"):
                    continue
                for s_key, (_fl, _ps, _pf, l2) in pkg.labels_by_unit_slot[uid].items():
                    if l2 != lbl:
                        continue
                    flat = pkg.unit_pivot_flat[(uid, s_key)]
                    for g in p["groups"]:
                        for md in g["meshes"]:
                            pos = pkg.mesh_array(md["pos"])
                            vb = np.stack([pos[:, 0], -pos[:, 2], pos[:, 1], np.ones(len(pos))], axis=1)
                            chassis_w.append((vb @ W[f_idx, flat].T)[:, :3])
            cw = np.concatenate(chassis_w, axis=0)

            col_u = uids.index(uid)
            d = pkg.tracks["muzzle_dir"][f_idx, col_u]
            gdir = np.array([d[0], -d[2]], dtype=np.float64)  # scene dx, dz -> blender dx, dy = -dz
            gdir /= np.linalg.norm(gdir)
            muz_w = W[f_idx, pkg.pivot_flat(uid, "muzzle"), :3, 3]
            gun_forward_m = float(muz_w[:2] @ gdir - (cw[:, :2] @ gdir).min())

            prof = m["profiles"][m["units"][uids.index(uid)]["archetype"]]
            dim_results[label] = {
                "aligned_frame": f_idx + 1,
                "hull_mesh_local_bbox_length_m": round(length_m, 4),
                "hull_mesh_local_bbox_width_m": round(width_m, 4),
                "hull_mesh_local_bbox_height_m": round(height_m, 4),
                "measured_chassis_width_m": round(width_m, 4),
                "measured_gun_forward_m": round(gun_forward_m, 4),
                "profile_nominal_length_m": float(prof[0]),
                "profile_nominal_width_m": float(prof[1]),
                "profile_gun_forward_m": float(prof[2]),
                "gun_forward_delta_m": round(gun_forward_m - float(prof[2]), 4),
            }
            checks[f"dim_length_within_1pct_u{uid}"] = abs(length_m - float(prof[0])) / float(prof[0]) < 0.01

            checks[f"gun_forward_within_2pct_u{uid}"] = abs(gun_forward_m / prof[2] - 1) <= .02
        metrics["vehicle_dimensions"] = dim_results

        # Bridge clear width:
        bridge_clear_m = float(m["bridgeClear"]) / float(m["worldMetre"])
        sh_w = float(dim_results["Sherman M4A3"]["measured_chassis_width_m"])
        metrics["bridge"] = {
            "clear_width_m": round(bridge_clear_m, 4),
            "sherman_margin_per_side_m": round((bridge_clear_m - float(dim_results["Sherman M4A3"]["measured_chassis_width_m"])) * 0.5, 4),
            "deck_length_m_expected": 37.33,
        }
        checks["bridge_clear_width_4_26m"] = abs(bridge_clear_m - 4.26) < 0.02
        checks["sherman_bridge_margin_over_0_6m_per_side"] = (bridge_clear_m - sh_w) * 0.5 > 0.6

    # 6. Camera clearances (ground, water, buildings):
    cine = np.load(package_dir / "cinematography.npz")
    eye = cine["eye"]
    min_ground_clear = 1e9
    min_water_clear = 1e9
    lot_hits = 0
    lots = ctx.lots
    for i in range(len(eye)):
        x, y, z = float(eye[i, 0]), float(eye[i, 1]), float(eye[i, 2])
        gz = grid.soil_z(x, y)
        tz = grid.travel_z(x, y)
        wz = grid.water_surface_z()
        min_ground_clear = min(min_ground_clear, z - gz, z - tz)
        if grid.road_value(x, y) < 0.2:
            min_water_clear = min(min_water_clear, z - wz)
        for b in lots:
            b["_pz"] = z
            if point_in_oriented_lot(x, y, b, margin=0.0):
                lot_hits += 1
    metrics["camera_clearances"] = {
        "min_above_soil_or_deck_m": round(min_ground_clear, 3),
        "min_above_water_m": round(min_water_clear, 3),
        "frames_inside_building_lot_volume": lot_hits,
    }
    checks["camera_above_water"] = min_water_clear > 0
    checks["camera_ground_clearance_over_0_25m"] = min_ground_clear > 0.25
    checks["camera_never_inside_building_lot"] = lot_hits == 0

    # 7. Subject speeds & visibility per shot:
    shot_motion = {}
    rotations = [quat_to_rot(q) for q in cine["quat"]]
    lenses = cine["lens"]
    subj_map = {sn: int(s["subject_unit"]) for sn, s in by_num.items()}
    for sn, uid in subj_map.items():
        idxs = np.where(shot_arr == sn)[0]
        rf = pkg.pivot_flat(uid, "root")
        p = W[idxs, rf, :3, 3]
        spd = np.linalg.norm(np.diff(p, axis=0), axis=1) * float(m["fps"])
        vis = float(pkg.tracks["visible"][idxs, uids.index(uid)].mean())
        # Project a chest/turret point through the actual horizontal 36 mm sensor.
        # Canopy bounds are conservative, so report their count separately.
        lift = .88 if pkg.units_by_id[uid]["method"] == "leg" else 1.24
        inside = clear = foliage = 0
        for i, target in zip(idxs, p + [0., 0., lift]):
            x, y, z = (target - eye[i]) @ rotations[i]
            if -z <= 0 or max(abs(x), abs(y)*16/9)*lenses[i] > -18*z:
                continue
            inside += 1
            if (ctx.building_clear_ray(eye[i], target) and
                    ctx.clear_terrain_ray(eye[i], target, 0)[2] <= eye[i,2] + .001):
                clear += 1
                foliage += bool(obstructed(ctx.obstacles, eye[i], target))
        shot_motion[f"S{sn}"] = {
            "in_frame_fraction_16_9": round(inside/len(idxs), 4),
            "unblocked_by_terrain_or_lots_fraction": round(clear/len(idxs), 4),
            "frames_crossing_foliage_bounds": foliage,
            "unit": uid,
            "median_speed_m_s": round(float(np.median(spd)), 3) if len(spd) else 0.0,
            "max_speed_m_s": round(float(np.max(spd)), 3) if len(spd) else 0.0,
            "displacement_m": round(float(np.linalg.norm(p[-1, :2] - p[0, :2])), 2),
            "visible_fraction": round(vis, 4),
        }
        if not benchmark or sn in (3, 4, 5, 6):
            checks[f"s{sn}_subject_framed"] = inside == len(idxs) and clear == len(idxs)
            checks[f"s{sn}_subject_visible"] = vis == 1.
        if benchmark and sn == 3:
            checks["s3_clear_of_tree_bounds"] = foliage == 0
    if benchmark:
        checks["s1_m10_road_speed_plausible"] = 2.5 <= shot_motion["S1"]["median_speed_m_s"] <= 9.0
        checks["s1_s2_s3_subject_visible_all_frames"] = all(shot_motion[k]["visible_fraction"] == 1.0 for k in ("S1", "S2", "S3"))

    metrics["shot_subject_motion"] = shot_motion

    # 8. Optional audio & video QA:
    if wav_path is not None:
        import wave
        try:
            with wave.open(str(wav_path), "rb") as wf:
                ch, sr, nf = wf.getnchannels(), wf.getframerate(), wf.getnframes()
                if wf.getsampwidth() != 2:
                    raise ValueError("Expected 16-bit PCM")
                pcm = np.frombuffer(wf.readframes(nf), "<i2").astype(float)
                peak = float(np.max(np.abs(pcm)) / 32768)
            rep = json.loads(wav_path.with_suffix(".audio_report.json").read_text())
            error = max((abs(ev["sound_delay_s"] - ev["distance_m"]/343.)
                         for ev in rep["events"]), default=0.)
            metrics["audio"] = {"channels": ch, "sample_rate": sr, "duration_s": nf/sr,
                                "max_delay_formula_err_s": error, "peak": peak}
            checks["audio_stereo_48k_matches_duration"] = (
                ch == 2 and sr == 48000 and nf == round(m["filmDuration"]*sr) and pcm.size == nf*ch)
            checks["audio_sync_speed_of_sound_delay_exact"] = error < .001
            checks["audio_no_clipping"] = 0 < peak <= .86 and abs(peak - rep["postNormalisationPeakLinear"]) < .001
        except (OSError, EOFError, wave.Error, ValueError, KeyError) as exc:
            checks["audio_readable"] = False
            metrics["audio"] = {"error": str(exc)}

    if video_path is not None:
        end = len(st) if end is None else end
        checks["valid_frame_range"] = 1 <= start <= end <= len(st)
        metrics["frame_range"] = [start, end]
        metrics["video"] = probe_video(video_path, end-start+1, m["fps"])
        checks["video_container_and_sync_checks_pass"] = metrics["video"]["pass"]

    checks = {str(k): bool(val) for k, val in checks.items()}
    all_pass = all(checks.values())
    return {"all_pass": all_pass, "checks": checks, "metrics": metrics}


def run_blender_check(out_path: Path) -> dict:
    import bpy
    sys.path.insert(0, str(TOOLS_DIR))
    from replay_io import ReplayPackage

    scene = bpy.context.scene
    pkg_dir = Path(scene.get("ifc_package_dir", ""))
    if not pkg_dir.exists():
        # Fallback to default package inside repo:
        pkg_dir = TOOLS_DIR.parents[1] / "cinematic" / "replays" / "havel-gate-round3"
    pkg = ReplayPackage(pkg_dir)
    m = pkg.manifest
    fps = float(m["fps"])
    uids = [int(x) for x in pkg.tracks["unit_ids"]]
    # Sample frames including exact discharge & impact and all shot middles:
    samples = {1, int(m["nFrames"])}
    for shot in m["shots"]:
        samples.add(1 + int(fps*(shot["film_start"] + shot["film_end"])/2))
        for key in ("fire_film_time", "impact_film_time"):
            if key in shot:
                samples.update(round(shot[key]*fps) + n for n in (0,1,2))
    sample_blender_frames = sorted(samples)
    max_root_err = 0.0
    max_muz_err = 0.0
    per_frame = []
    for f_bl in sample_blender_frames:
        scene.frame_set(int(f_bl))
        dg = bpy.context.evaluated_depsgraph_get()
        fi = int(f_bl) - 1
        f_root_err = 0.0
        f_muz_err = 0.0
        for u in m["units"]:
            uid = int(u["id"])
            col = uids.index(uid)
            if not pkg.tracks["visible"][fi, col]:
                continue
            # Find root empty by name prefix U{uid:02d}_S00_:
            prefix = f"U{uid:02d}_S"
            root_emp = None
            muz_emp = None
            for obj in scene.objects:
                if obj.name.startswith(prefix):
                    if obj.name.endswith("_root"):
                        root_emp = obj
                    elif obj.name.endswith("_muzzle"):
                        muz_emp = obj
            if root_emp is None:
                raise ValueError(f"Missing visible unit {uid}")
            emp_eval = root_emp.evaluated_get(dg)
            emp_pos = np.array(emp_eval.matrix_world.translation, dtype=np.float64)
            ref_root = pkg.three_scene_to_bl(pkg.tracks["root_pos"][fi, col])
            err_r = float(np.linalg.norm(emp_pos - ref_root))
            f_root_err = max(f_root_err, err_r)
            max_root_err = max(max_root_err, err_r)
            if muz_emp is not None and np.all(np.isfinite(pkg.tracks["muzzle_pos"][fi, col])):
                mp_eval = muz_emp.evaluated_get(dg)
                mp_bl = np.array(mp_eval.matrix_world.translation, dtype=np.float64)
                ref_mp = pkg.three_scene_to_bl(pkg.tracks["muzzle_pos"][fi, col])
                err_m = float(np.linalg.norm(mp_bl - ref_mp))
                f_muz_err = max(f_muz_err, err_m)
                max_muz_err = max(max_muz_err, err_m)
        per_frame.append({"frame": f_bl, "root_err_m": f_root_err, "muzzle_err_m": f_muz_err})

    res = {
        "pass": max_root_err < 0.001 and max_muz_err < 0.001,
        "max_root_pos_error_m": max_root_err,
        "max_muzzle_pos_error_m": max_muz_err,
        "tolerance_m": 0.001,
        "frames_checked": len(sample_blender_frames),
        "per_frame": per_frame,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    print("BLENDER_QA_RESULT", json.dumps({k: v for k, v in res.items() if k != "per_frame"}))
    return res


def _json_default(o):
    if isinstance(o, np.generic):
        return o.item()
    if isinstance(o, np.ndarray):
        return o.tolist()
    raise TypeError(f"Not serializable: {type(o)}")


def main() -> int:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", type=Path, default=TOOLS_DIR.parents[1] / "cinematic" / "replays" / "havel-gate-round3")
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int)
    ap.add_argument("--video", type=Path, default=None)
    ap.add_argument("--wav", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--blender-check", action="store_true")
    ap.add_argument("--blender-out", type=Path, default=Path("blender_verify.json"))
    args = ap.parse_args(argv)

    if args.blender_check:
        res = run_blender_check(args.blender_out.resolve())
        return 0 if res["pass"] else 1

    res = run_package_checks(args.package, args.video, args.wav, args.start, args.end)
    out_p = args.out or (args.package / "qa_report.json")
    out_p.parent.mkdir(parents=True, exist_ok=True)
    out_p.write_text(json.dumps(res, indent=2, default=_json_default) + "\n", encoding="utf-8")
    print(json.dumps({"all_pass": res["all_pass"], "checks": res["checks"]}, indent=2))
    return 0 if res["all_pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
