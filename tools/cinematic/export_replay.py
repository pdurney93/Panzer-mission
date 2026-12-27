#!/usr/bin/env python3
"""Export a recorded WEGO engagement for offline Cycles rendering.

Pipeline role (spec section 14):
    Game simulation -> Recorded turn data -> Replay interchange package
    -> Blender scene reconstruction (blender_scene.py) -> Offline rendering.

What this script guarantees and verifies:
1. Orders are issued through the game's own planning APIs (autoPlotWegoPlayer,
   plotWegoAttack, plotWegoMove). Combat, movement, spotting and casualties are
   resolved by the authoritative engine (executeWegoTurn), never scripted here.
2. Re-executing the final round from its saved planning state with the recorded
   player and AI orders reproduces identical unit states and rngState.
3. Viewing/sampling the cinematic review never mutates engine.state.
4. Two fresh browser runs produce identical state hashes, step data and pivot
   matrices (deterministic replay and frame-rate-independent sampling).
5. Output geometry and per-frame local pivot transforms are stored in binary
   files plus a self-describing manifest.json; Blender rendering needs neither
   Chromium nor network access.

Usage (system Python with Playwright and Chromium installed):
    python3 tools/cinematic/export_replay.py
"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import argparse
import base64
import hashlib
import gzip
import json
import shutil
import re
import sys

import numpy as np
from playwright.sync_api import sync_playwright

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
sys.path.insert(0, str(TOOLS_DIR))

from time_mapping import plan_turn, save_plan  # noqa: E402

CHROMIUM_CANDIDATES = [
    shutil.which("chromium"),
    shutil.which("chromium-browser"),
    shutil.which("google-chrome"),
]


def _append_error(errors: list, exc) -> None:
    errors.append(str(exc))


def chromium_path() -> str:
    for p in CHROMIUM_CANDIDATES:
        if p and Path(p).exists():
            return p
    raise RuntimeError("Chromium executable not found on PATH")


def manual_clock(route) -> None:
    """Stop the rAF loop and expose window.game so sampling is frame-rate independent.

    Same technique as tests/smoke.py; applied only to the intercepted HTTP response
    in our test browser session, never written to the game bundle on disk.
    """
    code = route.fetch().text()
    if code.count("this.loop.start(),") != 1:
        raise RuntimeError("Unexpected bundle structure: this.loop.start() anchor not found once")
    code = code.replace("this.loop.start(),", "(window.game = this),")
    route.fulfill(status=200, body=code, content_type="text/javascript")


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        length = self.headers.get("Content-Length", "")
        if not length.isdecimal() or not 0 < int(length) <= 1024 * 1024:
            self.send_error(413)
            return
        if not self.path.startswith("/__ifc_save/"):
            self.send_response(404)
            self.end_headers()
            return
        name = self.path[len("/__ifc_save/"):]
        if not re.fullmatch(r"pass[12]_(scene|anim)_raw\.json", name):
            self.send_response(400)
            self.end_headers()
            return
        body = self.rfile.read(int(length))
        dest = self.server.sink_dir / name
        with dest.open("ab" if self.headers.get("X-Append") == "1" else "wb") as f:
            f.write(body)
        msg = f"OK {len(body)}".encode("ascii")
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(msg)))
        self.end_headers()
        self.wfile.write(msg)


def start_server(root: Path, sink: Path):
    handler = partial(QuietHandler, directory=str(root))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    server.sink_dir = sink
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_port}/"


class BlobPacker:
    """Accumulates aligned little-endian binary arrays into geometry.bin."""

    def __init__(self) -> None:
        self.buf = bytearray()

    def add(self, arr: np.ndarray, dtype: str) -> dict:
        while len(self.buf) % 4:
            self.buf.append(0)
        offset = len(self.buf)
        np_arr = np.ascontiguousarray(np.asarray(arr, dtype=np.dtype(dtype).newbyteorder("<")))
        raw = np_arr.tobytes()
        self.buf.extend(raw)
        return {
            "offset": offset,
            "count": int(np_arr.size),
            "shape": list(np_arr.shape),
            "dtype": dtype,
            "byteLength": len(raw),
        }


def b64_bytes(s: str) -> bytes:
    return base64.b64decode(s.encode("ascii"))


def pack_mesh_arrays(packer: BlobPacker, mesh_blob: dict, skip_nor: bool = False) -> dict:
    n = int(mesh_blob["n"])
    pos = np.frombuffer(b64_bytes(mesh_blob["pos"]), dtype="<f4").reshape(n, 3)
    nor = None if skip_nor else np.frombuffer(b64_bytes(mesh_blob["nor"]), dtype="<f4").reshape(n, 3)
    uv = np.frombuffer(b64_bytes(mesh_blob["uv"]), dtype="<f4").reshape(n, 2)
    col = np.frombuffer(b64_bytes(mesh_blob["col"]), dtype="<f4").reshape(n, 3) if mesh_blob.get("col") else None
    pat = np.frombuffer(b64_bytes(mesh_blob["pat"]), dtype="<f4").reshape(n, 3) if mesh_blob.get("pat") else None
    cov = np.frombuffer(b64_bytes(mesh_blob["cov"]), dtype="<f4").reshape(n, 3) if mesh_blob.get("cov") else None
    idx = np.frombuffer(b64_bytes(mesh_blob["idx"]), dtype="<u4")
    return {
        "n": n,
        "m": int(len(idx)),
        "pos": packer.add(pos, "f4"),
        "nor": packer.add(nor, "f4") if nor is not None else None,
        "uv": packer.add(uv, "f4"),
        "col": packer.add(col, "f4") if col is not None else None,
        "pat": packer.add(pat, "f4") if pat is not None else None,
        "cov": packer.add(cov, "f4") if cov is not None else None,
        "idx": packer.add(idx, "u4"),
    }


def convert_scene_to_binary(scene_raw: dict, out_dir: Path, manifest: dict) -> np.ndarray:
    packer = BlobPacker()
    grid_info = {}
    g = scene_raw["grid"]
    for key in ("heights", "travel", "road", "rut"):
        arr = np.frombuffer(b64_bytes(g[key]), dtype="<f4").reshape(g["n"], g["n"])
        grid_info[key] = packer.add(arr, "f4")
    manifest["grid"] = {k: g[k] for k in ("n", "gx0", "gz0", "gx1", "gz1")}
    manifest["grid"].update(grid_info)
    (out_dir / "road_mask.png").write_bytes(b64_bytes(scene_raw["roadMaskPng"]))

    statics_out = []
    for st in scene_raw["statics"]:
        statics_out.append({
            "role": st["role"],
            "index": st["index"],
            "material": st["material"],
            "worldMatrix": st["worldMatrix"],
            "mesh": pack_mesh_arrays(packer, st["mesh"], skip_nor=(st["role"] in ("terrain", "water"))),
        })
    manifest["statics"] = statics_out

    groups_out = []
    for grp in scene_raw["instancedGroups"]:
        mats = np.frombuffer(b64_bytes(grp["matricesB64"]), dtype="<f4").reshape(grp["count"], 16)
        parts_out = []
        for part in grp["parts"]:
            parts_out.append({
                "info": part["info"],
                "mesh": pack_mesh_arrays(packer, part["data"]),
            })
        groups_out.append({
            "count": grp["count"],
            "batchMatrix": grp["batchMatrix"],
            "matrices": packer.add(mats, "f4"),
            "bboxes": grp["bboxes"],
            "parts": parts_out,
        })
    manifest["instancedGroups"] = groups_out

    templates_out = {}
    for arch, tmpl in scene_raw["templates"].items():
        pivots_out = []
        for piv in tmpl["pivots"]:
            groups = []
            for grp in piv["groups"]:
                groups.append({
                    "matKey": grp["matKey"],
                    "material": grp["material"],
                    "meshes": [pack_mesh_arrays(packer, m) for m in grp["meshes"]],
                })
            pivots_out.append({
                "label": piv["label"],
                "path": piv["path"],
                "parentSlot": piv["parentSlot"],
                "groups": groups,
            })
        templates_out[arch] = {
            "archetype": arch,
            "imported": tmpl["imported"],
            "pivots": pivots_out,
            "track": tmpl.get("track"),
        }
    manifest["templates"] = templates_out
    (out_dir / "geometry.bin.gz").write_bytes(gzip.compress(bytes(packer.buf), compresslevel=6, mtime=0))
    return packer.buf


def pack_animation(anim_raw: dict, unit_order: list, n_frames: int, fps: float, review_times: list, shot_idx: list, plan: dict) -> dict:
    frames = anim_raw["frames"]
    assert len(frames) == n_frames, (len(frames), n_frames)

    # Build deterministic pivot layout from frame 0 (must be invariant in count).
    first_units = {u["id"]: u for u in frames[0]["units"]}
    ordered_ids = sorted(u for u in unit_order if u in first_units)
    unit_pivot_counts = {}
    pivot_layout = []
    flat_idx = 0
    for uid in ordered_ids:
        cnt = len(first_units[uid]["pivots"])
        unit_pivot_counts[uid] = cnt
        for slot in range(cnt):
            pivot_layout.append({"unitId": uid, "slot": slot, "flatIndex": flat_idx})
            flat_idx += 1
    total_pivots = flat_idx

    anim_buf = np.zeros((n_frames, total_pivots, 16), dtype="<f4")
    root_pos = np.full((n_frames, len(ordered_ids), 3), np.nan, dtype="<f4")
    muzzle_pos = np.full((n_frames, len(ordered_ids), 3), np.nan, dtype="<f4")
    muzzle_dir = np.full((n_frames, len(ordered_ids), 3), np.nan, dtype="<f4")
    visible = np.zeros((n_frames, len(ordered_ids)), dtype=np.uint8)
    wreck = np.zeros((n_frames, len(ordered_ids)), dtype=np.uint8)
    width = max((len(row["belts"][0]) for row in first_units.values() if row.get("belts")), default=1)
    slots = max(len(row["figures"]) for row in first_units.values())
    figures = np.zeros((n_frames, len(ordered_ids), slots), dtype=np.uint8)
    belts = np.zeros((n_frames, len(ordered_ids), 2, width), dtype="<f4")
    speed_env = np.zeros((n_frames, len(ordered_ids)), dtype="<f4")
    yaw = np.zeros((n_frames, len(ordered_ids)), dtype="<f4")
    in_move_info = np.zeros((n_frames, len(ordered_ids)), dtype=np.uint8)
    step_times_expected = plan["step_times_per_frame"]

    id_to_col = {uid: i for i, uid in enumerate(ordered_ids)}
    # Precompute flat slice per unit
    slices = {}
    cursor = 0
    for uid in ordered_ids:
        cnt = unit_pivot_counts[uid]
        slices[uid] = (cursor, cursor + cnt)
        cursor += cnt

    for fi, fr in enumerate(frames):
        assert abs(fr["r"] - review_times[fi]) < 1e-5, (fi, fr["r"], review_times[fi])
        assert abs(fr["stepTime"] - step_times_expected[fi]) < 1e-8, (fi, fr["stepTime"], step_times_expected[fi])
        seen = set()
        for urow in fr["units"]:
            uid = urow["id"]
            if uid not in id_to_col:
                continue
            seen.add(uid)
            col = id_to_col[uid]
            piv = urow["pivots"]
            assert all(m is not None for m in piv), f"Null pivot on unit {uid} frame {fi}"
            a, b = slices[uid]
            anim_buf[fi, a:b, :] = np.asarray(piv, dtype=np.float32)
            root_pos[fi, col] = np.asarray(urow["rootPos"], dtype=np.float32)
            if urow["muzzle"] is not None:
                muzzle_pos[fi, col] = np.asarray(urow["muzzle"]["pos"], dtype=np.float32)
                muzzle_dir[fi, col] = np.asarray(urow["muzzle"]["dir"], dtype=np.float32)
            visible[fi, col] = 1 if urow["visible"] else 0
            wreck[fi, col] = 1 if urow["wreck"] else 0
            figures[fi, col, :len(urow["figures"])] = urow["figures"]
            if urow.get("belts"):
                belts[fi, col, :, :len(urow["belts"][0])] = urow["belts"]
            speed_env[fi, col] = float(urow["speedEnv"])
            yaw[fi, col] = float(urow.get("yaw", 0.0))
            in_move_info[fi, col] = 1 if urow.get("inMoveInfo") else 0
        assert len(seen) == len(ordered_ids), f"Missing unit rows at frame {fi}"

    return {
        "anim_array": anim_buf,
        "npz": {
            "root_pos": root_pos,
            "muzzle_pos": muzzle_pos,
            "muzzle_dir": muzzle_dir,
            "visible": visible,
            "wreck": wreck,
            "speed_env": speed_env,
            "figures": figures,
            "belts": belts,
            "yaw": yaw,
            "in_move_info": in_move_info,
            "film_time": np.arange(n_frames, dtype=np.float64) / fps,
            "step_time": np.asarray(plan["step_times_per_frame"], dtype=np.float64),
            "review_clock": np.asarray(review_times, dtype=np.float64),
            "shot_index": np.asarray(shot_idx, dtype=np.int64),
            "unit_ids": np.asarray(ordered_ids, dtype=np.int64),
        },
        "pivot_layout": pivot_layout,
    }


def run_browser_pass(browser, url: str, js_source: str, opts: dict, plan_holder: dict, pass_idx: int, work_dir: Path):
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    errors = []
    page.on("pageerror", partial(_append_error, errors))
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url)
    page.wait_for_function("window.__IRON_DEBUG__!=null", timeout=120000)
    page.unroute("**/assets/index-*.js", manual_clock)
    page.evaluate(js_source)

    record = page.evaluate("(opts) => window.IFCExport.startRecording(opts)", opts)
    if opts["crewSight"] and (not json.loads(record["initialStateJSON"]).get("crewSight")
                             or not record["observations"]):
        raise RuntimeError("Requested crew spotting is missing from replay")

    if plan_holder.get("plan") is None:
        plan = plan_turn(record, opts["fps"])
        plan_holder["plan"] = plan
    else:
        plan = plan_holder["plan"]

    page.evaluate("(opts) => {window.IFCExport.exportGeometry(opts);}", {"gridN": opts.get("gridN", 256)})
    def save_browser_cache(key, name):
        page.evaluate("""async ([key, name]) => {
          const data = new TextEncoder().encode(JSON.stringify(window[key]));
          const size = 1024 * 1024;
          for(let i=0; i<data.length; i+=size) {
            const r = await fetch('/__ifc_save/'+name, {method:'POST',
                headers: {'X-Append':i?'1':'0'}, body:data.subarray(i,i+size)});
            if(!r.ok) throw Error("Export write failed: "+r.status);
          }
        }""", [key, name])

    save_browser_cache("__CINE_GEOM_CACHE__", f"pass{pass_idx}_scene_raw.json")
    r_list = plan["review_times_per_frame"]
    n_frames = page.evaluate(
        "rTimes => { window.__CINE_ANIM__ = window.IFCExport.sampleFrames(rTimes); return window.__CINE_ANIM__.frames.length; }",
        r_list,
    )
    assert n_frames == len(r_list)
    save_browser_cache("__CINE_ANIM__", f"pass{pass_idx}_anim_raw.json")
    strike_muzzles = page.evaluate("window.__CINE_ANIM__.strikeMuzzles")
    sim_verify = page.evaluate("(rec) => window.IFCExport.verifySimulation(rec)", {
        "rounds": record["rounds"],
        "ordersByRound": record["ordersByRound"],
        "aiOrdersByRound": record["aiOrdersByRound"],
        "beforeFinalRoundJSON": record["beforeFinalRoundJSON"],
        "postTurnStateJSON": record["postTurnStateJSON"],
    })
    state_after_viewing = page.evaluate("JSON.stringify(dbg.getState())")

    page.close()
    if errors:
        raise RuntimeError(f"Page errors during export pass {pass_idx}: {errors}")

    anim_raw = json.loads((work_dir / f"pass{pass_idx}_anim_raw.json").read_text())
    scene_raw = json.loads((work_dir / f"pass{pass_idx}_scene_raw.json").read_text())
    return {
        "record": record,
        "scene_raw": scene_raw,
        "anim_raw": anim_raw,
        "strikeMuzzles": strike_muzzles,
        "sim_verify": sim_verify,
        "state_after_viewing": state_after_viewing,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Export deterministic replay interchange package for Blender Cycles.")
    parser.add_argument("--scenario", default="havel-gate")
    parser.add_argument("--difficulty", choices=("standard", "veteran"), default="standard")
    parser.add_argument("--crew-sight", action="store_true")
    parser.add_argument("--metric", action="store_true", help="Capture the experimental full-scale map and minute clock")
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--order-plan", choices=("auto","havel-west-duel"), default=None)
    parser.add_argument("--fps", type=int, choices=(24,30), default=24)
    parser.add_argument("--grid-n", type=int, default=256)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--work-dir", type=Path, default=Path("/tmp/ifc_cine_export_work"))
    args = parser.parse_args()

    if args.order_plan is None:
        args.order_plan = "havel-west-duel" if args.scenario == "havel-gate" and not args.crew_sight and not args.metric else "auto"
    if args.out is None:
        if not re.fullmatch(r"[a-z0-9-]+", args.scenario):
            parser.error("Invalid scenario id")
        suffix = "-30fps" if args.fps == 30 else ""
        if args.order_plan == "auto" and args.scenario == "havel-gate":
            suffix += "-auto"
        if args.metric:
            suffix += "-metric"
        if args.crew_sight:
            suffix += "-crews"
        if args.difficulty == "veteran":
            suffix += "-veteran"
        args.out = REPO_ROOT / "cinematic" / "replays" / f"{args.scenario}-round{args.rounds}{suffix}"
    args.out.mkdir(parents=True, exist_ok=True)
    for stale in ("geometry.bin", "anim_pivots.bin"):
        (args.out / stale).unlink(missing_ok=True)
    args.work_dir.mkdir(parents=True, exist_ok=True)

    opts = {
        "scenario": args.scenario,
        "crewSight": args.crew_sight,
        "difficulty": args.difficulty,
        "rounds": args.rounds,
        "orderPlan": args.order_plan,
        "fps": args.fps,
        "gridN": args.grid_n,
    }

    js_source = (TOOLS_DIR / "browser_export.js").read_text(encoding="utf-8")
    server, url = start_server(REPO_ROOT, args.work_dir)
    if args.metric:
        url += "?metricGeometry=1"
    passes = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=chromium_path(),
                args=["--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl"],
            )
            try:
                plan_holder = {}
                for pass_idx in (1, 2):
                    print(f"Running browser export pass {pass_idx}...", flush=True)
                    p = run_browser_pass(browser, url, js_source, opts, plan_holder, pass_idx, args.work_dir)
                    passes.append(p)
                    print(f"  pass {pass_idx} post-turn state sha256: {hashlib.sha256(p['record']['postTurnStateJSON'].encode()).hexdigest()}", flush=True)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()

    r1, r2 = passes
    state_hash_1 = hashlib.sha256(r1["record"]["postTurnStateJSON"].encode()).hexdigest()
    state_hash_2 = hashlib.sha256(r2["record"]["postTurnStateJSON"].encode()).hexdigest()
    steps_hash_1 = hashlib.sha256(json.dumps(r1["record"]["steps"], sort_keys=True).encode()).hexdigest()
    steps_hash_2 = hashlib.sha256(json.dumps(r2["record"]["steps"], sort_keys=True).encode()).hexdigest()

    # Pack pass-1 animation and compare pivot arrays against pass 2 bit-for-bit.
    unit_order = sorted(u["id"] for u in r1["record"]["units"])
    plan = plan_holder["plan"]
    pack1 = pack_animation(r1["anim_raw"], unit_order, plan["n_frames"], args.fps, plan["review_times_per_frame"], plan["shot_index_per_frame"], plan)
    pack2 = pack_animation(r2["anim_raw"], unit_order, plan["n_frames"], args.fps, plan["review_times_per_frame"], plan["shot_index_per_frame"], plan)
    anim_hash_1 = hashlib.sha256(pack1["anim_array"].tobytes()).hexdigest()
    anim_hash_2 = hashlib.sha256(pack2["anim_array"].tobytes()).hexdigest()

    state_after_ok = r1["state_after_viewing"] == r1["record"]["postTurnStateJSON"] and r2["state_after_viewing"] == r2["record"]["postTurnStateJSON"]
    def geometry_hash(index):
        sha = hashlib.sha256()
        with (args.work_dir / f"pass{index}_scene_raw.json").open("rb") as raw:
            for chunk in iter(lambda: raw.read(1024*1024), b""):
                sha.update(chunk)
        return sha.hexdigest()
    scene1, scene2 = geometry_hash(1), geometry_hash(2)
    det_ok = (scene1 == scene2 and state_hash_1 == state_hash_2 and
              steps_hash_1 == steps_hash_2 and anim_hash_1 == anim_hash_2 and
              np.array_equal(pack1["npz"]["figures"], pack2["npz"]["figures"]) and
              np.array_equal(pack1["npz"]["belts"], pack2["npz"]["belts"]) and
              r1["record"]["observations"] == r2["record"]["observations"])

    print(f"Determinism: state={state_hash_1 == state_hash_2} steps={steps_hash_1 == steps_hash_2} anim={anim_hash_1 == anim_hash_2}")
    print(f"Simulation re-execution verify: {r1['sim_verify']}")
    print(f"Engine state untouched by review sampling: {state_after_ok}")

    if not state_after_ok or not all(p["sim_verify"]["ok"] for p in passes):
        raise RuntimeError("Re-simulation or state preservation failed")
    if not det_ok:
        raise RuntimeError("Determinism check FAILED across two fresh browser runs")

    record = r1["record"]
    manifest = {
        "schema": "ifc-replay-interchange/v1",
        "generator": "tools/cinematic/export_replay.py",
        "coordinateSystem": {
            "source": "Three.js right-handed Y-up scene units; u.root.matrixWorld etc. in scene units",
            "worldMetre": record["worldMetre"],
            "metreModellingUnitsPerMetre": record["metre"],
            "originSceneThree": record["originScene"],
            "blenderConversion": "Blender metres (Z-up) with world origin at originSceneThree: row0=[1/wm,0,0,-ox/wm], row1=[0,0,-1/wm,oz/wm], row2=[0,1/wm,0,-oy/wm], row3=[0,0,0,1]. Root pivot world matrix M_world_bl = C @ M_three_world @ B4_inv; child pivot local matrix M_basis_bl = B4 @ M_local_three @ B4_inv with B4 the axis map (x,-z,y) and prototype vertices v_bl = B_rot @ v_p.",
            "C": [
                [1.0 / record["worldMetre"], 0.0, 0.0, -record["originScene"][0] / record["worldMetre"]],
                [0.0, 0.0, -1.0 / record["worldMetre"], record["originScene"][2] / record["worldMetre"]],
                [0.0, 1.0 / record["worldMetre"], 0.0, -record["originScene"][1] / record["worldMetre"]],
                [0.0, 0.0, 0.0, 1.0],
            ],
            "B4": [
                [1.0, 0.0, 0.0, 0.0],
                [0.0, 0.0, -1.0, 0.0],
                [0.0, 1.0, 0.0, 0.0],
                [0.0, 0.0, 0.0, 1.0],
            ],
        },
        "scenario": record["scenario"],
        "difficulty": record["difficulty"],
        "roundsExecuted": record["rounds"],
        "clipRound": record["clipRound"],
        "weather": record["weather"],
        "orderPlan": record["orderPlan"],
        "orderLog": record["log"],
        "worldMetre": record["worldMetre"],
        "metre": record["metre"],
        "bridgeClear": record["bridgeClear"],
        "profiles": record["profiles"],
        "originScene": record["originScene"],
        "mapWidth": record["mapWidth"],
        "mapDepth": record["mapDepth"],
        "reviewDuration": record["reviewDuration"],
        "gameShotsReference": record["gameShots"],
        "crossings": record["crossings"],
        "lots": record["lots"],
        "roads": record["roads"],
        "tiles": record["tiles"],
        "units": record["units"],
        "steps": record["steps"],
        "effects": record["effects"],
        "strikeMuzzlesAtFire": r1["strikeMuzzles"],
        "simulationRecordFile": "simulation_record.json",
        "geometryFile": "geometry.bin.gz",
        "animPivotsFile": "anim_pivots.bin.gz",
        "tracksFile": "tracks.npz",
        "roadMaskFile": "road_mask.png",
        "fps": args.fps,
        "filmDuration": plan["duration"],
        "nFrames": plan["n_frames"],
        "shots": plan["shots"],
        "strikeEvents": plan["strike_events"],
        "effectWindows": plan["effect_windows"],
        "pivotLayout": pack1["pivot_layout"],
        "verification": {
            "determinism": {
                "pass": det_ok,
                "geometrySha256Run1": scene1,
                "geometrySha256Run2": scene2,
                "stateSha256Run1": state_hash_1,
                "stateSha256Run2": state_hash_2,
                "stepsSha256Run1": steps_hash_1,
                "stepsSha256Run2": steps_hash_2,
                "pivotAnimSha256Run1": anim_hash_1,
                "pivotAnimSha256Run2": anim_hash_2,
            },
            "reexecuteFinalTurnFromSavedPlanningState": r1["sim_verify"],
            "engineStateUnchangedByReviewSampling": state_after_ok,
        },
        "clockNote": (
            "Two clocks exist in field/director.js: director clock r (argument to v.updateCinema(r)) and step clock i "
            "(frame.time = v.elapsed, returned by sampleFilm(r)). Poses, infantry gait, muzzle flash/smoke ages (e.time), "
            "shell arcs, burn age and unitDeathTime all run on step clock i. Each film frame (Blender frame i+1 at package fps) "
            "samples v.updateCinema(r_i) with r_i = step_to_review(step_time_i); tracks.npz step_time records exact step clock "
            "and was verified in browser (assert |v.elapsed - step_time| < 1e-8 s per frame). review_clock records r_i. "
            "steps[].start/muzzleAt/impact, effects[].time/endTime and units[].deathReviewTime are all in step clock seconds. "
            "Shot boundaries are multicam cuts; per-shot monotone C1 PCHIP dilation adapts review compression to plausible screen speeds."
        ),
    }

    # Convert geometry (writes geometry.bin with packer).
    convert_scene_to_binary(r1["scene_raw"], args.out, manifest)
    (args.out / "anim_pivots.bin.gz").write_bytes(gzip.compress(pack1["anim_array"].tobytes(), compresslevel=6, mtime=0))
    np.savez_compressed(args.out / "tracks.npz", **pack1["npz"])

    sim_record = {
        "schema": "ifc-simulation-record/v1",
        "scenario": record["scenario"],
        "difficulty": record["difficulty"],
        "weather": record["weather"],
        "round": record["clipRound"],
        "seed": json.loads(record["initialStateJSON"])["seed"],
        "rngStateInitial": json.loads(record["initialStateJSON"])["rngState"],
        "rngStateFinal": json.loads(record["postTurnStateJSON"])["rngState"],
        "initialState": json.loads(record["initialStateJSON"]),
        "beforeFinalRoundState": json.loads(record["beforeFinalRoundJSON"]),
        "finalState": json.loads(record["postTurnStateJSON"]),
        "ordersByRound": record["ordersByRound"],
        "aiOrdersByRound": record["aiOrdersByRound"],
        "rawTurnEventsFinalRound": record["rawTurnEvents"],
        "fogSafeClipEvents": record["clipEvents"],
        "observations": record["observations"],
        "clipInitialUnits": record["clipInitialUnits"],
        "clipFinalUnits": record["clipFinalUnits"],
    }
    (args.out / "simulation_record.json").write_text(json.dumps(sim_record, indent=1) + "\n", encoding="utf-8")
    save_plan(plan, args.out / "shot_plan.json")
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")

    print(f"Wrote replay package to {args.out}")
    for f in sorted(args.out.iterdir()):
        if f.is_file():
            print(f"  {f.name:28s} {f.stat().st_size / 1e6:8.2f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
