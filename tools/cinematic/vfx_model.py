"""Exact NumPy port of field/filmFX.js particle emitters + recorded ballistic streaks.

All ages and emitter positions use the game's step clock i (v.elapsed) and Three.js
scene units, exactly like field/filmFX.js (evaluated by plumeLayer at t = v.elapsed).
Positions are converted to Blender metres at output via pkg.three_scene_to_bl; quad widths
and heights are divided by pkg.wm (worldMetre = 0.06 scene units per metre).

Each emitted particle has a stable key tuple (group, emitter_or_unit_id, sub_index) that is
constant throughout its lifetime, and its lifetime within a shot is a contiguous interval
of integer Blender frames. That allows native Blender per-object F-curve keyframing with
zero frame-change handlers (fully scrub-safe and persistent-data compatible).

No Python lambdas; NumPy float64 math matches JS double precision.
"""
import math
import numpy as np

TAU = 2.0 * math.pi

DUST = np.array([0.24, 0.174, 0.106], dtype=np.float64)
SOIL = np.array([0.094, 0.061, 0.039], dtype=np.float64)
SMOKE = np.array([0.31, 0.324, 0.336], dtype=np.float64)
SOOT = np.array([0.039, 0.035, 0.033], dtype=np.float64)
FLASH = np.array([2.9, 1.15, 0.28], dtype=np.float64)
SPARK_COL = np.array([4.2, 1.27, 0.21], dtype=np.float64)
CLOD_COL = np.array([0.028, 0.019, 0.014], dtype=np.float64)
FLASH_CORE = np.array([1.0, 0.45, 0.108], dtype=np.float64)
SHELL_TRACER_COL = np.array([2.4, 1.05, 0.32], dtype=np.float64)
ATG_TRACER_COL = np.array([2.0, 0.82, 0.24], dtype=np.float64)


def js_random(k):
    """Exact port of filmFX random(k): fract(sin(k*447.81 + 12.66) * 19148.376)."""
    x = np.sin(np.asarray(k, dtype=np.float64) * 447.81 + 12.66) * 19148.376
    return x - np.floor(x)


def clamp01(x):
    return np.clip(x, 0.0, 1.0)


class PlumeEvaluator:
    def __init__(self, pkg, grid) -> None:
        self.pkg = pkg
        self.grid = grid
        m = pkg.manifest
        self.effects = m["effects"]
        self.wm = float(m["worldMetre"])
        self.ox, self.oy, self.oz = pkg.origin
        self.units_by_id = {int(u["id"]): u for u in m["units"]}
        self.death_step = {}
        for u in m["units"]:
            dt = u.get("deathReviewTime")
            if dt is not None:
                self.death_step[int(u["id"])] = float(dt)
        self.uid_to_col = {int(uid): i for i, uid in enumerate(pkg.tracks["unit_ids"])}
        self.uids = [int(uid) for uid in pkg.tracks["unit_ids"]]
        self._eff_rng = {}
        for e in self.effects:
            self._eff_rng[int(e["index"])] = self._build_effect_tables(e)

    def _build_effect_tables(self, e) -> dict:
        seed = float(e.get("seed") or 0)
        out = {}
        if e["kind"] == "muzzle":
            i14 = np.arange(14, dtype=np.float64)
            k = seed * 197 + i14 * 9
            out["smoke_a"] = TAU * js_random(k)
            out["smoke_r1"] = js_random(k + 1)
            out["smoke_lat"] = js_random(k + 2) - 0.5
            out["smoke_wmul"] = 0.71 + 0.47 * js_random(k + 4)
            out["smoke_tile"] = np.floor(js_random(k) * 16).astype(np.int32)
            ii7 = np.arange(7, dtype=np.float64)
            out["jet_tile"] = np.floor(js_random(ii7 + seed) * 16).astype(np.int32)
            k13 = seed * 871 + np.arange(13, dtype=np.float64)
            out["dust_ang_rand"] = js_random(k13)
            out["dust_tile"] = np.floor(js_random(k13) * 16).astype(np.int32)
        elif e["kind"] == "explosion":
            i72 = np.arange(72, dtype=np.float64)
            k = seed * 275 + i72 * 8
            out["frag_a"] = TAU * js_random(k)
            out["frag_speed"] = 0.25 + js_random(k + 1) * 1.6
            out["frag_up"] = 0.14 + js_random(k + 2) * 1.98
            out["frag_life_spark"] = 0.07 + 0.37 * js_random(k + 3)
            out["frag_life_clod"] = 0.4 + 0.89 * js_random(k + 3)
            out["frag_spanmul"] = 0.8 + js_random(k + 4)
            out["frag_spark"] = np.array([(i % 3 != 0) for i in range(72)], dtype=bool)

            i21 = np.arange(21, dtype=np.float64)
            k21 = seed * 137 + i21 * 7
            out["lobe_a"] = TAU * js_random(k21)
            out["lobe_d"] = 0.037 + 0.182 * js_random(k21 + 1)
            out["lobe_y"] = 0.026 + 0.173 * js_random(k21 + 2)
            out["lobe_wmul"] = 0.65 + 0.68 * js_random(k21 + 3)
            out["lobe_hrand"] = 1.1 + js_random(k21 + 4) * 2.45
            out["lobe_hasp"] = 0.98 + 0.29 * js_random(k21 + 5)
            out["lobe_tile"] = np.floor(js_random(k21) * 16).astype(np.int32)

            i7 = np.arange(7, dtype=np.float64)
            k7 = seed * 17 + i7 * 11
            out["arc_a"] = TAU * js_random(k7)
            out["arc_rmul"] = 0.115 + 0.32 * js_random(k7 + 1)
            out["arc_yrand"] = 0.11 + 0.39 * js_random(k7 + 7)
            out["arc_tile"] = np.floor(js_random(k7) * 16).astype(np.int32)

            i15 = np.arange(15, dtype=np.float64)
            k15 = seed * 257 + i15 * 11
            out["idust_a"] = TAU * js_random(k15)
            out["idust_r"] = 0.1 + 0.37 * js_random(k15 + 1)
            out["idust_ang"] = 0.4 * js_random(k15 + 2)
            out["idust_tile"] = np.floor(js_random(k15) * 16).astype(np.int32)
        return out

    def ground_scene_y_vec(self, x_scene: np.ndarray, z_scene: np.ndarray) -> np.ndarray:
        """filmGround(q) in scene Y from the exported filmGround grid (travel grid)."""
        n = self.grid.n
        u = np.clip((x_scene - self.grid.gx0) / (self.grid.gx1 - self.grid.gx0) * (n - 1), 0.0, n - 1.001)
        v = np.clip((z_scene - self.grid.gz0) / (self.grid.gz1 - self.grid.gz0) * (n - 1), 0.0, n - 1.001)
        i0 = u.astype(np.int64)
        j0 = v.astype(np.int64)
        du = u - i0
        dv = v - j0
        g = self.grid.h_travel
        return (
            (1 - du) * (1 - dv) * g[j0, i0]
            + du * (1 - dv) * g[j0, i0 + 1]
            + (1 - du) * dv * g[j0 + 1, i0]
            + du * dv * g[j0 + 1, i0 + 1]
        )

    def evaluate(self, i_step: float, eye_bl: np.ndarray, frame_idx: int, cam_right_bl: np.ndarray, cam_up_bl: np.ndarray, max_particles: int = 3600) -> dict:
        """Evaluate filmFX particles and recorded ballistic streaks at step clock i_step."""
        eye_scene = np.array([
            eye_bl[0] * self.wm + self.ox,
            eye_bl[2] * self.wm + self.oy,
            -eye_bl[1] * self.wm + self.oz,
        ], dtype=np.float64)

        buf = {
            "pos": [], "w": [], "h": [], "col": [], "op": [], "tile": [],
            "ang": [], "heat": [], "clock": [], "dist": [],
        }
        keys_all = []

        def emit(key_list, p_s, w, h, col, op, tile, ang, heat, clock, extra_mask=None, max_d2=180.0):
            op_arr = np.broadcast_to(np.asarray(op, dtype=np.float64), (len(key_list),)).copy() if np.ndim(op) == 0 else np.asarray(op, dtype=np.float64)
            n = len(op_arr)
            if n == 0 or len(key_list) != n:
                raise ValueError("emit key/op length mismatch")
            w_arr = np.full(n, float(w)) if np.ndim(w) == 0 else np.asarray(w, dtype=np.float64)
            h_arr = np.full(n, float(h)) if np.ndim(h) == 0 else np.asarray(h, dtype=np.float64)
            mask = (op_arr > 0.006) & (w_arr > 0) & (h_arr > 0)
            if extra_mask is not None:
                mask = mask & extra_mask
            if not np.any(mask):
                return
            idx = np.where(mask)[0]
            p_arr = np.asarray(p_s, dtype=np.float64).reshape(n, 3)[idx]
            d2 = np.sum((p_arr - eye_scene[None, :]) ** 2, axis=1)
            m2 = (d2 <= max_d2) & (d2 >= 0.004)
            if not np.any(m2):
                return
            idx = idx[m2]
            p_bl = self.pkg.three_scene_to_bl(p_arr[m2])
            buf["pos"].append(p_bl)
            buf["w"].append(w_arr[idx] / self.wm)
            buf["h"].append(h_arr[idx] / self.wm)
            col_arr = np.asarray(col, dtype=np.float64)
            buf["col"].append(np.broadcast_to(col_arr, (n, 3))[idx] if col_arr.ndim == 1 else col_arr[idx])
            buf["op"].append(op_arr[idx])
            t_arr = np.asarray(tile)
            buf["tile"].append((np.broadcast_to(t_arr, (n,))[idx] if t_arr.ndim == 0 else t_arr[idx]).astype(np.int32))
            a_arr = np.asarray(ang)
            buf["ang"].append((np.broadcast_to(a_arr, (n,))[idx] if a_arr.ndim == 0 else a_arr[idx]).astype(np.float64))
            ht_arr = np.asarray(heat)
            buf["heat"].append((np.broadcast_to(ht_arr, (n,))[idx] if ht_arr.ndim == 0 else ht_arr[idx]).astype(np.float64))
            ck_arr = np.asarray(clock)
            buf["clock"].append((np.broadcast_to(ck_arr, (n,))[idx] if ck_arr.ndim == 0 else ck_arr[idx]).astype(np.float64))
            buf["dist"].append(d2[m2])
            for k in idx:
                keys_all.append(key_list[int(k)])

        t = float(i_step)
        for e in self.effects:
            if e["time"] > t:
                continue
            if t >= e["endTime"]:
                continue
            age = t - e["time"]
            kind = e["kind"]
            eidx = int(e["index"])
            frm = np.asarray(e["from"], dtype=np.float64)
            to = np.asarray(e["to"], dtype=np.float64)
            # Allow bright muzzle/impact flashes to remain visible at long-lens distances up to ~425 m
            # (filmFX default culls at sqrt(165)/0.06 = 214 m, which would hide distant background shots
            # in a 300 mm observation lens); smoke/dust still cull at the exact filmFX 180 units^2 limit.
            if float(np.sum((eye_scene - frm) ** 2)) > 650.0:
                continue

            if kind == "muzzle":
                s = 0.19 if e.get("small") else 1.0
                along = to - frm
                along = along / max(float(np.linalg.norm(along)), 1e-12)
                rise = 1.0 - math.exp(-age * 13.0)
                jet = float(clamp01(1.0 - age / 0.064))
                tb = self._eff_rng[eidx]
                if jet > 0:
                    ii = np.arange(7, dtype=np.float64)
                    p_jet = frm[None, :] + along[None, :] * (s * (0.015 + ii * 0.023) * (0.68 + 0.5 * rise))[:, None]
                    wj = s * (0.052 + ii * 0.009)
                    p_jet[:, 1] += (js_random(ii + float(e["seed"])) - 0.5) * wj * 0.33
                    emit([("muzzle_jet", eidx, i) for i in range(7)], p_jet, wj, wj, FLASH, np.full(7, jet * 0.99),
                         tb["jet_tile"], ii * 2.1, np.full(7, 2.3 * jet), np.full(7, age * 12.0), max_d2=650.0)
                    emit([("muzzle_core", eidx, 0)], frm[None, :], 0.5 * s, 0.34 * s, FLASH_CORE, jet * 0.56, -2, 0.0, 0.0, 0.0, max_d2=650.0)
                fade = math.exp(-age * 1.63)
                p_sm = frm[None, :] + along[None, :] * (s * rise * (0.031 + 0.268 * tb["smoke_r1"]))[:, None]
                lateral = tb["smoke_lat"] * 0.237 * s * rise
                p_sm[:, 0] += along[2] * lateral + age * 0.095
                p_sm[:, 2] -= along[0] * lateral + age * 0.024
                p_sm[:, 1] += s * (0.071 * np.cos(tb["smoke_a"]) * rise + 0.075 * age)
                w_sm = s * (0.039 + 0.187 * rise + 0.12 * age) * tb["smoke_wmul"]
                emit([("muzzle_smoke", eidx, i) for i in range(14)], p_sm, w_sm, w_sm * 0.89, SMOKE,
                     np.full(14, 0.66 * fade), tb["smoke_tile"], tb["smoke_a"] + 0.45 * age, np.full(14, jet * 0.49), np.full(14, age * 1.6))

                if s == 1.0:
                    r_ring = 0.39 * (1.0 - math.exp(-age * 5.0))
                    ii13 = np.arange(13, dtype=np.float64)
                    p_d = np.repeat(frm[None, :], 13, axis=0)
                    p_d[:, 0] += r_ring * np.cos(ii13 * 2.4) + age * 0.08
                    p_d[:, 2] += r_ring * np.sin(ii13 * 2.4)
                    p_d[:, 1] = self.ground_scene_y_vec(p_d[:, 0], p_d[:, 2]) + 0.016 + 0.051 * age
                    wd = 0.095 + r_ring * 0.43
                    emit([("muzzle_dust", eidx, i) for i in range(13)], p_d, wd, wd * 0.55, DUST,
                         np.full(13, 0.48 * rise * fade), tb["dust_tile"], 0.3 * tb["dust_ang_rand"], 0.0, np.full(13, age))

            elif kind == "explosion":
                miss = e.get("outcome") == "miss"
                bounce = e.get("outcome") == "ricochet"
                tid = e.get("targetId")
                t_death = self.death_step.get(int(tid)) if tid is not None else None
                fatal = (t_death is not None) and (abs(t_death - e["time"]) < 1e-6)
                centre = frm.copy()
                app = e.get("approach")
                if miss:
                    a_s = float(e["seed"]) * 2.4
                    if app is not None:
                        av = np.asarray(app, dtype=np.float64)
                        centre = centre + av * 0.286
                        centre[0] += 0.061 * av[2]
                        centre[2] -= 0.061 * av[0]
                    else:
                        centre[0] += 0.29 * math.cos(a_s)
                        centre[2] += 0.29 * math.sin(a_s)
                    centre[1] = float(self.ground_scene_y_vec(np.array([centre[0]]), np.array([centre[2]]))[0]) + 0.014
                elif app is not None:
                    centre = centre + np.asarray(app, dtype=np.float64) * 0.087

                burst = float(clamp01(1.0 - age / 0.139))
                rise = 1.0 - math.exp(-age * 8.0)
                s = 0.61 if miss else (0.45 if bounce else (0.96 if fatal else 0.7))
                tb = self._eff_rng[eidx]
                if (not miss) and burst > 0:
                    q = centre.copy()
                    q[1] += 0.008
                    emit([("imp_flash", eidx, 0)], q[None, :], 0.19 * s, 0.14 * s, FLASH, (0.56 if fatal else 0.24) * burst, -2, 0.0, 0.0, 0.0, max_d2=650.0)

                if age < 1.28:
                    aa = tb["frag_a"]
                    speed = s * tb["frag_speed"]
                    up = s * tb["frag_up"]
                    spark = tb["frag_spark"] & (not miss)
                    life = np.where(spark, tb["frag_life_spark"], tb["frag_life_clod"])
                    d = speed * (1.0 - math.exp(-2.85 * age)) * 0.351
                    p_f = np.repeat(centre[None, :], 72, axis=0)
                    p_f[:, 0] += np.sin(aa) * d
                    p_f[:, 2] += np.cos(aa) * d
                    p_f[:, 1] += up * age - 1.39 * age * age
                    ground_ok = p_f[:, 1] >= (centre[1] - 0.098)
                    hs = speed * math.exp(-2.85 * age)
                    vx_sc = np.sin(aa) * hs
                    vy_sc = up - 2.78 * age
                    vz_sc = np.cos(aa) * hs
                    vb = np.stack([vx_sc, -vz_sc, vy_sc], axis=1) / self.wm
                    vx_scr = vb @ cam_right_bl
                    vy_scr = vb @ cam_up_bl
                    ang_f = np.arctan2(vy_scr, vx_scr)
                    span = np.where(spark, 0.029, 0.004) * s * tb["frag_spanmul"]
                    fcol = np.where(spark[:, None], SPARK_COL[None, :], CLOD_COL[None, :])
                    emit([("imp_frag", eidx, i) for i in range(72)], p_f, span, np.where(spark, 0.00185, 0.0029),
                         fcol, clamp01((life - age) * 7.0), -1, ang_f, 0.0, 0.0, extra_mask=ground_ok)

                d21 = rise * tb["lobe_d"] * s
                p_l = np.repeat(centre[None, :], 21, axis=0)
                p_l[:, 0] += np.sin(tb["lobe_a"]) * d21 + 0.093 * age
                p_l[:, 2] += np.cos(tb["lobe_a"]) * d21
                p_l[:, 1] += s * (rise * tb["lobe_y"] + 0.15 * age)
                wl = s * (0.047 + 0.17 * rise + 0.17 * age) * tb["lobe_wmul"]
                hot = np.zeros(21)
                if not miss and (fatal or e.get("outcome") == "penetration"):
                    hot = np.exp(-age * (6.2 if fatal else 15.0)) * tb["lobe_hrand"]
                lcol = SOIL if miss else (SOOT if fatal else SMOKE)
                emit([("imp_lobe", eidx, i) for i in range(21)], p_l, wl, wl * tb["lobe_hasp"], lcol,
                     np.full(21, 0.92 * math.exp(-age * (0.88 if fatal else 1.63))), tb["lobe_tile"],
                     tb["lobe_a"] - 0.42 * age, hot, np.full(21, age * 2.8), max_d2=900.0)

                if age < 1.14:
                    p_arc, w_arc, h_arc, t_arc, a_arc, k_list = [], [], [], [], [], []
                    for i7 in range(7):
                        kk = float(e["seed"]) * 17 + i7 * 11
                        for j5 in range(5):
                            f_v = (j5 + 1) / 5.0
                            rr = rise * f_v * s * (0.115 + 0.32 * float(js_random(kk + 1)))
                            qx = centre[0] + math.sin(float(tb["arc_a"][i7])) * rr + age * 0.04
                            qz = centre[2] + math.cos(float(tb["arc_a"][i7])) * rr
                            qy = centre[1] + s * f_v * max(0.0, rise * (0.11 + 0.39 * float(js_random(kk + 7))) - 0.21 * age * age)
                            ww = (0.091 - 0.047 * f_v + 0.078 * age) * s
                            p_arc.append([qx, qy, qz])
                            w_arc.append(ww)
                            h_arc.append(ww * 1.46)
                            t_arc.append(int(tb["arc_tile"][i7]))
                            a_arc.append(math.sin(float(tb["arc_a"][i7])) * 0.66)
                            k_list.append(("imp_arc", eidx, i7 * 5 + j5))
                    emit(k_list, np.array(p_arc), np.array(w_arc), np.array(h_arc), SOIL,
                         np.full(len(k_list), 0.72 * float(clamp01(1.0 - age * 1.11))),
                         t_arc, a_arc, 0.0, np.full(len(k_list), age * 2.0))

                if age < 1.1:
                    r15 = tb["idust_r"] * s * rise
                    p_id = np.repeat(centre[None, :], 15, axis=0)
                    p_id[:, 0] += np.sin(tb["idust_a"]) * r15
                    p_id[:, 2] += np.cos(tb["idust_a"]) * r15
                    p_id[:, 1] = self.ground_scene_y_vec(p_id[:, 0], p_id[:, 2]) + 0.012 + age * 0.063
                    wid = (0.13 + rise * 0.24) * s
                    emit([("imp_dust", eidx, i) for i in range(15)], p_id, wid, wid * 0.53, DUST,
                         0.58 * rise * clamp01(1.0 - age), tb["idust_tile"],
                         tb["idust_ang"], np.full(15, burst * 0.64), np.full(15, age * 2.0))

            elif kind in ("shell", "tracer"):
                dur = float(e.get("duration") or (e["endTime"] - e["time"]))
                m = float(clamp01(age / max(dur, 1e-9)))
                m2 = min(1.0, m + 0.03)
                arc = float(e.get("arc") or 0.0)
                p_a = frm + (to - frm) * m
                p_a[1] += math.sin(m * math.pi) * arc
                p_b = frm + (to - frm) * m2
                p_b[1] += math.sin(m2 * math.pi) * arc
                d_bl = self.pkg.three_scene_to_bl(p_b) - self.pkg.three_scene_to_bl(p_a)
                vx_s = float(d_bl @ cam_right_bl)
                vy_s = float(d_bl @ cam_up_bl)
                ang = math.atan2(vy_s, vx_s) if (abs(vx_s) + abs(vy_s)) > 1e-9 else 0.0
                is_shell = kind == "shell"
                length_s = 0.045 if is_shell else 0.06
                thick_s = 0.0016 if is_shell else 0.0011
                emit([("shell_streak" if is_shell else "tracer_streak", eidx, 0)], p_a[None, :], length_s, thick_s,
                     SHELL_TRACER_COL if is_shell else ATG_TRACER_COL, 0.85 if is_shell else 0.55, -2 if is_shell else -1, ang, 0.0, 0.0, max_d2=650.0)

        # Wrecks and moving vehicles (filmFX lines 441-467: burn XOR track):
        for uid in self.uids:
            col = self.uid_to_col[uid]
            vis = int(self.pkg.tracks["visible"][frame_idx, col])
            wrk = int(self.pkg.tracks["wreck"][frame_idx, col])
            uinfo = self.units_by_id[uid]
            if uinfo.get("method") == "leg" or not vis:
                continue
            p_root = self.pkg.tracks["root_pos"][frame_idx, col].astype(np.float64)
            dist2_root = float(np.sum((eye_scene - p_root) ** 2))
            # Smoke columns from burning wrecks are tall and visible kilometres away; widen the
            # filmFX close-camera LOD radius (sqrt(155) scene units = 207 m) to 500 m for wide shots.
            if wrk and uid in self.death_step and i_step >= self.death_step[uid] and dist2_root < 900.0:
                age_burn = float(i_step - self.death_step[uid])
                last = int(math.floor(age_burn * 13.0))
                i_ticks = np.arange(max(0, last - 43), last + 1, dtype=np.int64)
                t_age = age_burn - i_ticks / 13.0
                k_arr = float(uid) * 991.0 + i_ticks * 9.0
                q_b = np.repeat(p_root[None, :], len(i_ticks), axis=0)
                q_b[:, 1] += 0.134 + t_age * (0.29 + 0.13 * js_random(k_arr))
                q_b[:, 0] += t_age * 0.165 + (0.102 + 0.13 * t_age) * (js_random(k_arr + 1) - 0.5)
                q_b[:, 2] += 0.19 * (js_random(k_arr + 2) - 0.5) - t_age * 0.027
                w_b = (0.147 + 0.29 * t_age) * (0.62 + 0.6 * js_random(k_arr + 4))
                heat_b = clamp01(1.0 - 3.44 * t_age) * (0.47 + js_random(k_arr + 5) * 1.1)
                op_b = 0.96 * clamp01(1.0 - t_age / 3.3)
                emit([("burn", uid, int(n)) for n in i_ticks], q_b, w_b, w_b * 1.14, SOOT, op_b,
                     np.floor(js_random(k_arr) * 16).astype(np.int32), i_ticks * 1.43 - 0.27 * t_age, heat_b, 2.0 * t_age)
            elif not wrk:
                in_move = int(self.pkg.tracks["in_move_info"][frame_idx, col]) if "in_move_info" in self.pkg.tracks else 0
                speed_env = float(self.pkg.tracks["speed_env"][frame_idx, col])
                if in_move and speed_env > 0.0 and dist2_root < 15.0 and self.pkg.manifest.get("weather") != "rain":
                    yaw = float(self.pkg.tracks["yaw"][frame_idx, col])
                    rear_x = -math.sin(yaw)
                    rear_z = -math.cos(yaw)
                    last = int(math.floor(t * 31.0))
                    n_ticks = np.arange(last - 21, last + 1, dtype=np.int64)
                    age_t = t - n_ticks / 31.0
                    k_seed = n_ticks + uid * 72.0
                    side = np.where(n_ticks % 2 != 0, 1.0, -1.0) * (0.064 + 0.043 * js_random(k_seed + 34.0))
                    back = 0.12 + age_t * 0.92 + 0.09 * js_random(k_seed)
                    q_t = np.repeat(p_root[None, :], len(n_ticks), axis=0)
                    q_t[:, 0] += rear_x * back + rear_z * side
                    q_t[:, 2] += rear_z * back - rear_x * side
                    q_t[:, 1] = self.ground_scene_y_vec(q_t[:, 0], q_t[:, 2]) + 0.021 + 0.17 * age_t * js_random(k_seed + 15.0)
                    w_t = 0.145 + age_t * 0.38
                    emit([("track_dust", uid, int(n)) for n in n_ticks], q_t, w_t, 0.091 + age_t * 0.26, DUST,
                         0.56 * speed_env * clamp01(1.0 - age_t / 0.71),
                         np.floor(js_random(k_seed) * 16).astype(np.int32), js_random(k_seed + 44.0) - 0.5, 0.0, age_t * 2.0)

        n_total = len(keys_all)
        if n_total == 0:
            return {
                "pos_bl": np.zeros((0, 3)), "w": np.zeros(0), "h": np.zeros(0), "angle": np.zeros(0),
                "color": np.zeros((0, 3)), "opacity": np.zeros(0), "tile": np.zeros(0, dtype=np.int32),
                "heat": np.zeros(0), "clock": np.zeros(0), "keys": [], "n_before_cap": 0,
            }

        pos = np.concatenate(buf["pos"], axis=0)
        w = np.concatenate(buf["w"])
        h = np.concatenate(buf["h"])
        col = np.concatenate(buf["col"], axis=0)
        op = np.concatenate(buf["op"])
        tile = np.concatenate(buf["tile"])
        ang = np.concatenate(buf["ang"])
        heat = np.concatenate(buf["heat"])
        clk = np.concatenate(buf["clock"])
        dist = np.concatenate(buf["dist"])

        n_before = n_total
        if n_total > max_particles:
            # Keep nearest particles when above cap (smallest squared distance to camera).
            sel = np.argpartition(dist, max_particles)[:max_particles]
            keep_idx = np.sort(sel)
            pos, w, h, col, op, tile, ang, heat, clk = (
                pos[keep_idx], w[keep_idx], h[keep_idx], col[keep_idx], op[keep_idx],
                tile[keep_idx], ang[keep_idx], heat[keep_idx], clk[keep_idx],
            )
            keys_out = [keys_all[int(j)] for j in keep_idx]
        else:
            keys_out = keys_all

        return {
            "pos_bl": pos, "w": w, "h": h, "angle": ang,
            "color": col, "opacity": op, "tile": tile,
            "heat": heat, "clock": clk, "keys": keys_out,
            "n_before_cap": int(n_before),
        }
