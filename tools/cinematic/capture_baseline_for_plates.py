"""Capture matched v20 browser baseline frames and exact camera poses for before/after plates.

Runs the exact same recorded Havel Gate round-1..3 order plan as export_replay.py / fair_before.py,
then for each requested Blender showcase frame f reads review_clock r = tracks['review_clock'][f-1]
and calls v.updateCinema(r); v.render() on the unmodified game view (manual clock loop only).

Saves to --out:
  before_fXXXX.png          v20 browser canvas at that exact director clock r (1280x720, High tier)
  baseline_poses.json       browser camera world matrix, FOV, focal length, light/fog state, and
                            precomputed Blender camera matrix + vertical-fit lens for matched Cycles renders.

Must be run when no heavy Cycles job is saturating CPU cores (2-core machine contention slows both).
"""
from __future__ import annotations

import argparse
import base64
import contextlib
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import shutil
from threading import Thread

import numpy as np
from playwright.sync_api import sync_playwright

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
import sys

sys.path.insert(0, str(REPO_ROOT / "tests"))
sys.path.insert(0, str(TOOLS_DIR))
from smoke import LocalHandler, manual_clock  # noqa: E402
from replay_io import ReplayPackage  # noqa: E402


class QuietHandler(LocalHandler):
    def copyfile(self, source, outputfile):
        with contextlib.suppress(BrokenPipeError, ConnectionResetError):
            super().copyfile(source, outputfile)


def camera_three_to_blender(matrix_world_col_major, C):
    """Convert Three camera matrixWorld to Blender camera matrix_world (metres, Z-up).

    Three camera local basis is (right=+X, up=+Y, back=+Z); Blender camera local basis is the same
    (right=+X, up=+Y, back=+Z, looks down -Z). Applying C's linear map to basis columns and converting
    translation to metres preserves local axes semantics (re-orthonormalised via SVD).
    """
    m = np.asarray(matrix_world_col_major, dtype=np.float64).reshape(4, 4).T  # row-major math matrix
    r3 = m[:3, :3]
    # Orthonormal map (x, y, z)_three -> (x, -z, y)_blender (det +1 rotation):
    s_rot = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]], dtype=np.float64)
    r_bl = s_rot @ r3
    u, _s, vt = np.linalg.svd(r_bl)
    r_bl = u @ vt
    if np.linalg.det(r_bl) < 0:
        u[:, -1] *= -1.0
        r_bl = u @ vt
    p_bl = C @ np.array([m[0, 3], m[1, 3], m[2, 3], 1.0], dtype=np.float64)
    m_bl = np.eye(4, dtype=np.float64)
    m_bl[:3, :3] = r_bl
    m_bl[:3, 3] = p_bl[:3]
    return m_bl


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", type=Path, default=REPO_ROOT / "cinematic" / "replays" / "havel-gate-round3")
    ap.add_argument("--out", type=Path, default=Path("/tmp/baseline_matched"))
    ap.add_argument("--frames", type=str, default="48,140,228,290,370,525")
    args = ap.parse_args()

    pkg = ReplayPackage(args.package)
    rc = pkg.tracks["review_clock"]
    st = pkg.tracks["step_time"]
    frames = [int(x) for x in args.frames.split(",") if x.strip()]
    reqs = [{"frame": f, "r": float(rc[f - 1]), "step_expected": float(st[f - 1])} for f in frames]

    args.out.mkdir(parents=True, exist_ok=True)
    handler = partial(QuietHandler, directory=str(REPO_ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl"],
        )
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.route("**/assets/index-*.js", manual_clock)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.wait_for_function("window.__IRON_DEBUG__!=null", timeout=120000)
            out = page.evaluate(
                """async (reqs) => {
                window.dbg = __IRON_DEBUG__; window.v = game.view;
                const bestRoadMove = (id, targetX, targetZ) => {
                    const eng = game.engine, u = eng.getUnit(id);
                    if (!u || u.strength <= 0) return;
                    const reach = eng.computeReachable(id);
                    let bestK = null, bestScore = 1e9;
                    for (const k of Object.keys(reach)) {
                        const t = eng.getTile(k), e = reach[k];
                        if (!t || e.cost <= 0 || (t.type==='river' && !t.bridge)) continue;
                        const w = v.worldForKey(k, eng);
                        const score = Math.hypot(w.x - targetX, w.z - targetZ) - (t.road ? 4.0 : 0) + e.cost * 0.2;
                        if (score < bestScore) { bestScore = score; bestK = k; }
                    }
                    if (bestK) dbg.plotWegoMove(id, bestK);
                };
                dbg.startMission("havel-gate", "standard");
                for (let round = 1; round <= 3; round++) {
                    dbg.autoPlotWegoPlayer();
                    if (round === 1) { bestRoadMove(1, 12.68, 14.64); bestRoadMove(4, 21.13, 16.47); bestRoadMove(5, 14.79, 20.13); }
                    else {
                        for (const sid of [1,4,5,7]) {
                            const ok12 = dbg.plotWegoAttack(sid, 12);
                            if (!ok12.ok) dbg.plotWegoAttack(sid, 13);
                        }
                        if (round === 3) bestRoadMove(5, 13.5, 18.3);
                    }
                    const r = dbg.executeWego(true);
                    if (round < 3) { dbg.watchTurnReview(); dbg.skipPlayback(); }
                }
                dbg.watchTurnReview();
                window.saved = JSON.stringify(dbg.getState());
                dbg.watchTurnReview();
                window.c = v.cinema;
                await Promise.all(v.battlefieldTextures.map(t=>t.userData.pending?.decode?.()));
                v.sun.shadow.mapSize.set(1024,1024);
                v.setQuality("high");
                v.resize(1280, 720);
                game.refreshView();
                v.resize(1280, 720);
                const snaps = [];
                for (const q of reqs) {
                    v.updateCinema(q.r);
                    v.render();
                    const cam = v.camera;
                    cam.updateMatrixWorld(true);
                    const uinfo = {};
                    for (const id of [0,1,5,12]) {
                        const u = v.unitVisuals.get(id);
                        if (!u) continue;
                        uinfo[id] = {
                            visible: u.root.visible,
                            detail0: u.rig.detail ? u.rig.detail.full[0].visible : null,
                            proxy0: u.rig.detail ? u.rig.detail.proxy[0].visible : null,
                            camDistSq: u.root.position.distanceToSquared(cam.position),
                        };
                    }
                    snaps.push({
                        frame: q.frame, r: q.r, i_actual: v.elapsed,
                        png: game.canvas.toDataURL('image/png').split(',')[1],
                        camMatrixWorld: Array.from(cam.matrixWorld.elements),
                        camFov: cam.fov, camNear: cam.near, camFar: cam.far,
                        quality: v.qualityTier, shadowMap: [v.sun.shadow.mapSize.x, v.sun.shadow.mapSize.y],
                        units: uinfo,
                    });
                }
                return {snaps, filmDuration: c.film.duration, weather: v.weather,
                        savedSame: JSON.stringify(dbg.getState())===window.saved};
            }""",
                reqs,
            )

            snaps_meta = []
            max_i_err = 0.0
            for s in out["snaps"]:
                f = int(s["frame"])
                png_bytes = base64.b64decode(s.pop("png"))
                (args.out / f"before_f{f:04d}.png").write_bytes(png_bytes)
                i_err = abs(float(s["i_actual"]) - reqs[[q["frame"] for q in reqs].index(f)]["step_expected"])
                max_i_err = max(max_i_err, i_err)
                m_bl = camera_three_to_blender(s["camMatrixWorld"], pkg.C)
                # Blender vertical-fit lens for sensor_height = 24 mm:
                fov_v_rad = np.radians(float(s["camFov"]))
                sensor_h = 24.0
                lens_v = (sensor_h * 0.5) / np.tan(fov_v_rad * 0.5)
                s["i_step_expected"] = float(st[f - 1])
                s["step_clock_abs_error"] = float(i_err)
                s["blender_camera_matrix"] = m_bl.tolist()
                s["blender_lens_mm_vertical_sensor24"] = float(lens_v)
                s["blender_sensor_height_mm"] = sensor_h
                snaps_meta.append(s)
                print(
                    f"Captured baseline f={f} r={s['r']:.4f} i_actual={s['i_actual']:.6f} (err {i_err:.2e}) "
                    f"camFov={s['camFov']:.2f} deg lens~{lens_v:.1f}mm shadowMap={s['shadowMap']} "
                    f"u1_detail={s['units'].get('1', {}).get('detail0')}",
                    flush=True,
                )
            meta = {
                "filmDuration": out["filmDuration"],
                "weather": out["weather"],
                "savedSame": out["savedSame"],
                "max_step_clock_abs_error_s": max_i_err,
                "baseline_conditions": "v20 browser, High quality tier, shadow map 1024x1024, 1280x720 canvas, updateCinema(r) at exact review_clock of matching Cycles frame",
                "snaps": snaps_meta,
            }
            (args.out / "baseline_poses.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
            print("Wrote baseline_poses.json with", len(snaps_meta), "poses; max step clock error:", max_i_err)
        finally:
            browser.close()
            server.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
