#!/usr/bin/env python3
"""Sample authoritative unit poses on a uniform review-time grid via v.updateCinema(r).

Used to place cinematic shot knots on real recorded events (moves, turret traverse,
fire, impact, retreats) and verify physically plausible on-screen speeds.

Writes a compact .npz probe to --work-dir (work-disk scratch, not a deliverable).
"""
from pathlib import Path
from functools import partial
import argparse
import sys
import numpy as np
from playwright.sync_api import sync_playwright

TOOLS_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DIR.parents[1]
sys.path.insert(0, str(TOOLS_DIR))

import export_replay as E  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--r0", type=float, default=3.0)
    ap.add_argument("--r1", type=float, default=9.0)
    ap.add_argument("--dr", type=float, default=0.004)
    ap.add_argument("--order-plan", default="havel-west-duel")
    ap.add_argument("--work-dir", type=Path, default=Path("/tmp/ifc_cine_export_work"))
    ap.add_argument("--out", type=Path, default=Path("/tmp/ifc_cine_export_work/uniform_probe.npz"))
    args = ap.parse_args()

    args.work_dir.mkdir(parents=True, exist_ok=True)
    server, url = E.start_server(REPO_ROOT, args.work_dir)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=E.chromium_path(),
                args=["--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl"],
            )
            page = browser.new_page(viewport={"width": 960, "height": 540})
            errs = []
            page.on("pageerror", partial(E._append_error, errs))
            page.route("**/assets/index-*.js", E.manual_clock)
            page.goto(url)
            page.wait_for_function("window.__IRON_DEBUG__!=null", timeout=120000)
            page.evaluate((TOOLS_DIR / "browser_export.js").read_text(encoding="utf-8"))
            record = page.evaluate(
                "(opts) => window.IFCExport.startRecording(opts)",
                {"scenario": "havel-gate", "difficulty": "standard", "rounds": 3, "orderPlan": args.order_plan},
            )
            film_shots = page.evaluate(
                """() => {
                    const { c } = window.__CINE_SESSION__;
                    return {
                        shots: c.film.shots.map(s => ({at: s.at, length: s.length, start: s.start, end: s.end, active: s.active === undefined ? null : s.active})),
                        duration: c.film.duration,
                        cDuration: c.duration,
                    };
                }"""
            )
            fs = film_shots["shots"]

            def i_to_r(i_val: float) -> float:
                for s in fs:
                    if i_val <= s["end"] + 1e-12:
                        start, end = s["start"], s["end"]
                        act = s["active"] if s["active"] is not None else end
                        k = 0.86 if act < end else 1.0
                        if i_val <= act or k == 1.0:
                            t = k * (i_val - start) / max(1e-12, act - start)
                        else:
                            t = k + (1.0 - k) * (i_val - act) / max(1e-12, end - act)
                        return float(s["at"] + t * s["length"])
                return float(fs[-1]["at"] + fs[-1]["length"])

            n_r = int(round((args.r1 - args.r0) / args.dr)) + 1
            i_targets = [round(args.r0 + i * args.dr, 6) for i in range(n_r)]
            r_list = [i_to_r(iv) for iv in i_targets]
            # Sample in chunks of 250 to bound JSON payload sizes:
            all_rows = []
            for k0 in range(0, n_r, 250):
                chunk = r_list[k0:k0 + 250]
                rows = page.evaluate(
                    """(rTimes) => {
                        const { v, c } = window.__CINE_SESSION__;
                        const V3 = v.unitVisuals.values().next().value.root.position.constructor;
                        const out = [];
                        const sortedIds = [...v.unitVisuals.keys()].sort((a,b)=>a-b);
                        for (const r of rTimes) {
                            v.updateCinema(r);
                            v.scene.updateMatrixWorld(true);
                            const urows = [];
                            for (const id of sortedIds) {
                                const u = v.unitVisuals.get(id);
                                const rp = u.root.position.clone();
                                const rq = u.root.getWorldQuaternion(u.root.quaternion.clone());
                                const tq = u.rig && u.rig.turret ? u.rig.turret.getWorldQuaternion(u.rig.turret.quaternion.clone()) : null;
                                const mp = u.rig && u.rig.muzzle ? u.rig.muzzle.getWorldPosition(new V3()) : rp;
                                urows.push({
                                    id,
                                    rp: [rp.x, rp.y, rp.z],
                                    rq: [rq.x, rq.y, rq.z, rq.w],
                                    tq: tq ? [tq.x, tq.y, tq.z, tq.w] : null,
                                    mp: [mp.x, mp.y, mp.z],
                                    vis: u.root.visible ? 1 : 0,
                                    wreck: u.wreckApplied ? 1 : 0,
                                    se: c.unitMoveInfo.get(id) ? c.unitMoveInfo.get(id).speedEnv : 0,
                                });
                            }
                            out.push({ r, iActual: v.elapsed, units: urows });
                        }
                        return out;
                    }""",
                    chunk,
                )
                all_rows.extend(rows)
            state_after = page.evaluate("JSON.stringify(dbg.getState())")
            same_state = state_after == record["postTurnStateJSON"]
            browser.close()
            if errs:
                raise RuntimeError(f"Page errors: {errs}")
    finally:
        server.shutdown()

    i_arr = np.array([f["iActual"] for f in all_rows], dtype=np.float64)
    max_i_err = float(np.max(np.abs(i_arr - np.array(i_targets, dtype=np.float64))))
    if max_i_err > 1e-10:
        raise RuntimeError(f"Step clock mismatch: max error {max_i_err}")
    print(f"Step clock i verified against browser v.elapsed: max error {max_i_err:.3e} s")
    r = i_arr  # downstream 'r' array in npz is the STEP CLOCK i in seconds
    ids = np.array([u["id"] for u in all_rows[0]["units"]], dtype=np.int64)
    U = len(ids)
    root_pos = np.zeros((len(r), U, 3), dtype=np.float64)
    root_quat = np.zeros((len(r), U, 4), dtype=np.float64)
    tur_quat = np.zeros((len(r), U, 4), dtype=np.float64)
    has_tur = np.zeros(U, dtype=bool)
    muzzle_pos = np.zeros((len(r), U, 3), dtype=np.float64)
    visible = np.zeros((len(r), U), dtype=np.uint8)
    wreck = np.zeros((len(r), U), dtype=np.uint8)
    speed_env = np.zeros((len(r), U), dtype=np.float64)
    for i, f in enumerate(all_rows):
        for j, u in enumerate(f["units"]):
            root_pos[i, j] = u["rp"]
            root_quat[i, j] = u["rq"]
            if u["tq"] is not None:
                tur_quat[i, j] = u["tq"]
                has_tur[j] = True
            muzzle_pos[i, j] = u["mp"]
            visible[i, j] = u["vis"]
            wreck[i, j] = u["wreck"]
            speed_env[i, j] = u["se"]

    np.savez_compressed(
        args.out,
        r=r, review_clock_r=np.array([f["r"] for f in all_rows], dtype=np.float64),
        unit_ids=ids, root_pos=root_pos, root_quat=root_quat, tur_quat=tur_quat,
        muzzle_pos=muzzle_pos, visible=visible, wreck=wreck, speed_env=speed_env,
    )
    print(f"Saved uniform probe ({len(r)} samples) to {args.out}; engine state unchanged={same_state}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
