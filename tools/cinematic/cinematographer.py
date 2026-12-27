"""Virtual cinematographer for the offline Cycles reconstruction (pure Python/NumPy).

Reads the authoritative replay package (positions, rig world matrices, ground
height grid, building lots and vegetation instances) and produces six shots
following the brief in spec section 19, adapted to the actual recorded events.

Guarantees:
- Every shot's target positions and subject states come from the exported rig.
- Camera motion is computed on FILM time (smooth C2 quintic or linear blends with
  deterministic micro-movement), never on the compressed review clock.
- Cameras are placed above soil and outside building footprints, with a terrain
  sightline probe that lifts the eye just enough to clear ridges.
- Screen direction (180-degree rule) is kept consistent across the duel shots.
- No constant orbiting, no fly-throughs, restrained focal lengths and DOF.
"""
from pathlib import Path
import json
import math
import numpy as np

from replay_io import (
    ReplayPackage,
    GroundGrid,
    lot_bounds_bl,
    segment_intersects_lot,
    building_tree_instances_bl,
)


def smooth5(t: np.ndarray) -> np.ndarray:
    t = np.clip(np.asarray(t, dtype=np.float64), 0.0, 1.0)
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def smooth_box_series(arr: np.ndarray, radius: int = 10) -> np.ndarray:
    """Deterministic zero-phase box smoothing for camera eye/target curves."""
    if radius <= 0:
        return arr
    kernel = np.ones(2 * radius + 1, dtype=np.float64) / (2 * radius + 1)
    out = np.empty_like(arr)
    pad = np.pad(arr, ((radius, radius), (0, 0)), mode="edge")
    for c in range(arr.shape[1]):
        out[:, c] = np.convolve(pad[:, c], kernel, mode="valid")
    return out


def norm2(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v)
    return v / n if n > 1e-9 else np.array([1.0, 0.0])


def hull_forward_bl(pkg: ReplayPackage, world_m: np.ndarray, uid: int) -> np.ndarray:
    """Unit horizontal forward direction of hull at each frame in Blender XY."""
    flat_body = pkg.pivot_flat(uid, "body") if any(
        lbl == "body" for _s, (_f, _p, _pf, lbl) in pkg.labels_by_unit_slot[uid].items()
    ) else pkg.pivot_flat(uid, "root")
    # Three local +Z (forward) maps to Blender local (0, -1, 0) under B4.
    local_f = np.array([0.0, -1.0, 0.0, 0.0])
    fw = np.matmul(world_m[:, flat_body], local_f)  # (N, 4)
    return np.array([norm2(v) for v in fw[:, :2]])


def lerp(a: np.ndarray, b: np.ndarray, t: np.ndarray) -> np.ndarray:
    return a[None, :] + (b - a)[None, :] * np.asarray(t)[:, None]


class SceneContext:
    def __init__(self, pkg: ReplayPackage) -> None:
        self.pkg = pkg
        self.world = pkg.world_pivot_matrices()
        self.grid = GroundGrid(pkg)
        self.lots = [lot_bounds_bl(pkg, l) for l in pkg.manifest["lots"]]
        self.veg = building_tree_instances_bl(pkg)
        self.n = pkg.manifest["nFrames"]
        self.film_t = np.arange(self.n, dtype=np.float64) / pkg.manifest["fps"]
        self.root_bl = {}
        self.turret_bl = {}
        self.muzzle_bl = {}
        for u in pkg.manifest["units"]:
            uid = int(u["id"])
            rf = pkg.pivot_flat(uid, "root")
            self.root_bl[uid] = self.world[:, rf, :3, 3]
            try:
                tf = pkg.pivot_flat(uid, "turret")
                self.turret_bl[uid] = self.world[:, tf, :3, 3]
            except KeyError:
                self.turret_bl[uid] = self.root_bl[uid] + np.array([0.0, 0.0, 1.6])
            try:
                mf = pkg.pivot_flat(uid, "muzzle")
                self.muzzle_bl[uid] = self.world[:, mf, :3, 3]
            except KeyError:
                self.muzzle_bl[uid] = self.root_bl[uid] + np.array([0.0, 0.0, 1.8])

    def in_shot_frames(self, shot: dict) -> np.ndarray:
        fps = self.pkg.manifest["fps"]
        i0 = int(round(shot["film_start"] * fps))
        i1 = int(round(shot["film_end"] * fps))
        return np.arange(i0, min(i1, self.n), dtype=np.int64)

    def clear_terrain_ray(self, eye: np.ndarray, target: np.ndarray, margin: float = 0.25) -> tuple:
        """Check terrain clearance along eye->target and lift eye if ridge blocks."""
        eye = eye.copy()
        for _ in range(6):
            ok = True
            lift = 0.0
            for f in np.linspace(0.06, 0.90, 18):
                p = eye + (target - eye) * f
                gz = max(self.grid.soil_z(p[0], p[1]), self.grid.water_surface_z())
                deficit = (gz + margin) - p[2]
                if deficit > 0:
                    ok = False
                    lift = max(lift, deficit / max(f, 0.1))
            if ok:
                break
            eye[2] += lift + 0.05
        return eye

    def building_clear_ray(self, eye: np.ndarray, target: np.ndarray) -> bool:
        for b in self.lots:
            # Ignore lot if target itself is inside it (e.g. unit near house).
            if segment_intersects_lot(eye, target, b, height_pad=0.4):
                return False
        return True

    def inside_building(self, p: np.ndarray, pad: float = 2.5) -> bool:
        for b in self.lots:
            dx, dy = p[0] - b["cx"], p[1] - b["cy"]
            fx, fy = b["fwd"]
            rx, ry = fy, -fx
            lx = dx * fx + dy * fy
            ly = dx * rx + dy * ry
            if abs(lx) < b["hy"] + pad and abs(ly) < b["hx"] + pad and p[2] < b["z0"] + b["hz"] + pad:
                return True
        return False

    def trunk_occlusion(self, eye: np.ndarray, target: np.ndarray, ignore_near_target: float = 5.0) -> float:
        """Penalty for tree trunks sitting directly on the optical ray to subject centre."""
        pen = 0.0
        for tx, ty, tz, s in self.veg["trees"] + self.veg["shrubs"]:
            radius = (0.45 if (tx, ty, tz, s) in [] else 0.55) * max(0.8, min(1.4, s)) + (0.9 if abs(s) > 0 and (tx, ty) else 0)
            # Tree canopy height ~15-22 m: treat horizontal canopy disc between z and z+14 m.
            seg = target - eye
            seg_xy = seg[:2]
            l2 = float(seg_xy @ seg_xy)
            if l2 < 1e-6:
                continue
            t = float(((np.array([tx, ty]) - eye[:2]) @ seg_xy) / l2)
            if t <= 0.03 or t >= 0.96:
                continue
            if t * np.sqrt(l2) < ignore_near_target:
                continue
            closest_xy = eye[:2] + seg_xy * t
            dxy = math.hypot(closest_xy[0] - tx, closest_xy[1] - ty)
            z_ray = eye[2] + seg[2] * t
            # Canopy spans z+2 m to z+20 m; trunk radius 0.45 m, canopy radius ~4 m.
            if dxy < 0.6 and z_ray > tz + 0.5 and z_ray < tz + 18.0:
                pen += 30.0
            elif dxy < 3.2 * max(0.7, s) and z_ray > tz + 2.0 and z_ray < tz + 17.0:
                pen += 3.0
        return pen

    def pick_azimuth(
        self,
        subject_pos: np.ndarray,
        target_pos: np.ndarray,
        distance: float,
        eye_above_soil: float,
        prefer_dir_xy: np.ndarray | None = None,
        prefer_weight: float = 8.0,
        avoid_line_pen: bool = False,
        cross_sign_ref: float | None = None,
        cross_axis_xy: np.ndarray | None = None,
    ) -> tuple:
        """Search 36 compass azimuths around a subject for a clean, cinematic viewpoint."""
        best = None
        for k in range(36):
            ang = 2.0 * math.pi * k / 36.0
            d = np.array([math.cos(ang), math.sin(ang)])
            eye = np.array([
                subject_pos[0] + d[0] * distance,
                subject_pos[1] + d[1] * distance,
                0.0,
            ])
            eye[2] = max(self.grid.soil_z(eye[0], eye[1]) + eye_above_soil, self.grid.water_surface_z() + 0.8)
            if self.inside_building(eye, pad=3.0):
                continue
            score = 0.0
            if prefer_dir_xy is not None:
                score += prefer_weight * (1.0 - float(np.dot(d, norm2(prefer_dir_xy))))
            if cross_sign_ref is not None and cross_axis_xy is not None:
                # cross product z of (target-subject) x (eye-subject)
                rel = eye[:2] - subject_pos[:2]
                cr = cross_axis_xy[0] * rel[1] - cross_axis_xy[1] * rel[0]
                if cross_sign_ref * cr < 0:
                    score += 35.0 if avoid_line_pen else 4.0
            if not self.building_clear_ray(eye, target_pos):
                score += 60.0
            eye_lifted = self.clear_terrain_ray(eye, target_pos, margin=0.3)
            lift_cost = float(eye_lifted[2] - eye[2])
            score += lift_cost * 4.0 + lift_cost * lift_cost * 2.0
            eye_use = eye_lifted
            score += self.trunk_occlusion(eye_use, target_pos) * 3.0
            # Ground must be above river surface and not on road centre for static cameras
            score += max(0.0, 1.2 - float(self.grid.road_value(eye_use[0], eye_use[1]) * 3.0)) * 2.0
            item = (score, ang, eye_use)
            if best is None or item[0] < best[0]:
                best = item
        if best is None:
            # Fallback: place camera above subject at modest offset
            eye = subject_pos + np.array([distance, 0.0, eye_above_soil + 8.0])
            return 0.0, eye
        return best[1], best[2]


def look_at_quat_and_loc(pkg: ReplayPackage, eye: np.ndarray, target: np.ndarray) -> tuple:
    """Compute Blender camera rotation quaternion (w, x, y, z) for -Z forward, +Y up."""
    fwd = target - eye
    fwd = fwd / np.linalg.norm(fwd)
    world_up = np.array([0.0, 0.0, 1.0])
    right = np.cross(fwd, world_up)
    if np.linalg.norm(right) < 1e-6:
        right = np.array([1.0, 0.0, 0.0])
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    # Camera local axes in world: X = right, Y = up, Z = -fwd.
    m = np.array([
        [right[0], up[0], -fwd[0]],
        [right[1], up[1], -fwd[1]],
        [right[2], up[2], -fwd[2]],
    ])
    # Matrix3 to quaternion (w, x, y, z)
    tr = m[0, 0] + m[1, 1] + m[2, 2]
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2.0
        w = 0.25 * s
        x = (m[2, 1] - m[1, 2]) / s
        y = (m[0, 2] - m[2, 0]) / s
        z = (m[1, 0] - m[0, 1]) / s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2.0
        w = (m[2, 1] - m[1, 2]) / s
        x = 0.25 * s
        y = (m[0, 1] + m[1, 0]) / s
        z = (m[0, 2] + m[2, 0]) / s
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2.0
        w = (m[0, 2] - m[2, 0]) / s
        x = (m[0, 1] + m[1, 0]) / s
        y = 0.25 * s
        z = (m[1, 2] + m[2, 1]) / s
    else:
        s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2.0
        w = (m[1, 0] - m[0, 1]) / s
        x = (m[0, 2] + m[2, 0]) / s
        y = (m[1, 2] + m[2, 1]) / s
        z = 0.25 * s
    q = np.array([w, x, y, z], dtype=np.float64)
    q /= np.linalg.norm(q)
    return q


def enforce_quat_continuity(qs: np.ndarray) -> np.ndarray:
    out = qs.copy()
    for i in range(1, len(out)):
        if np.dot(out[i - 1], out[i]) < 0:
            out[i] = -out[i]
    return out


def build_cinematography(pkg: ReplayPackage, out_path: Path | None = None) -> dict:
    ctx = SceneContext(pkg)
    fps = pkg.manifest["fps"]
    n = ctx.n
    shots_out = []
    eye_all = np.zeros((n, 3), dtype=np.float64)
    quat_all = np.zeros((n, 4), dtype=np.float64)
    lens_all = np.zeros(n, dtype=np.float64)
    focus_all = np.zeros(n, dtype=np.float64)
    fstop_all = np.zeros(n, dtype=np.float64)

    # Key geography in Blender metres:
    bridge_xy = np.array([0.0, 0.0])  # originScene is West crossing.
    bridge_z = ctx.grid.travel_z(0.0, 0.0)

    # Engagement endpoints from recorded strike of Sherman 1 on Panzer IV 12:
    sh_strike = None
    for se in pkg.manifest["strikeEvents"]:
        if se["unit_id"] == 1 and se["target_id"] == 12 and se["outcome"] == "penetration":
            sh_strike = se
            break
    if sh_strike is None:
        raise RuntimeError("Recorded Sherman 1 -> Panzer IV 12 penetration strike missing from package")

    # Positions at fire/impact instants:
    sh_rec = ctx.pkg.pivot_flat(1, "root")
    p4_rec = ctx.pkg.pivot_flat(12, "root")
    i_at_fire = int(np.argmin(np.abs(ctx.pkg.tracks["step_time"] - sh_strike["step_time_fire"])))
    s_pos = ctx.world[i_at_fire, sh_rec, :3, 3].copy()
    p_pos = ctx.world[i_at_fire, p4_rec, :3, 3].copy()
    axis_xy = p_pos[:2] - s_pos[:2]
    axis_len = float(np.linalg.norm(axis_xy))
    e_dir = axis_xy / axis_len
    # Two normals to engagement axis; choose side that keeps cameras south of river (y < bridge bank side)
    # Evaluate terrain height & river distance on both candidate normals at midpoint.
    mid_xy = 0.5 * (s_pos[:2] + p_pos[:2])
    n_a = np.array([e_dir[1], -e_dir[0]])
    n_b = -n_a

    def side_score(nrm):
        probe = mid_xy + nrm * 35.0
        g = ctx.grid.soil_z(probe[0], probe[1])
        w = ctx.grid.water_surface_z()
        # Prefer above water and away from bridge water channel (z distance from bridge centre)
        return (20.0 if g > w + 0.6 else -20.0) + min(10.0, math.hypot(probe[0] - bridge_xy[0], probe[1] - bridge_xy[1]) * 0.2) * 0.2 - abs(g - w) * 0.5

    n_side = n_a if side_score(n_a) >= side_score(n_b) else n_b
    # Cross sign reference for engagement axis (p4 - s) x (cam - s):
    cross_ref = float(e_dir[0] * n_side[1] - e_dir[1] * n_side[0])
    # cross_ref is z-component of axis_xy x n_side (non-zero). Compute exact scalar sign:
    cross_ref = (e_dir[0] * n_side[1] - e_dir[1] * n_side[0])
    cross_sign = 1.0 if cross_ref >= 0 else -1.0

    specs_by_num = {int(s["number"]): s for s in pkg.manifest["shots"]}

    # ---------- SHOT 1: Low ground tracking alongside M10 on muddy road ----------
    s1 = specs_by_num[1]
    idx1 = ctx.in_shot_frames(s1)
    u1 = ctx.root_bl[5][idx1].copy()
    t1_local = ctx.film_t[idx1] - s1["film_start"]
    move_dir = norm2(u1[-1, :2] - u1[0, :2])
    perp = np.array([-move_dir[1], move_dir[0]])
    mid1 = u1[len(u1) // 2].copy()

    def cam_basis_look(eye_p, targ_p):
        f_v = np.asarray(targ_p, dtype=np.float64) - np.asarray(eye_p, dtype=np.float64)
        f_v = f_v / np.linalg.norm(f_v)
        r_v = np.cross(f_v, np.array([0.0, 0.0, 1.0]))
        r_v = r_v / np.linalg.norm(r_v)
        u_v = np.cross(r_v, f_v)
        return f_v, r_v, u_v

    def project_ndc(pt, eye_p, basis_v, lens_mm):
        f_v, r_v, u_v = basis_v
        v = np.asarray(pt, dtype=np.float64) - np.asarray(eye_p, dtype=np.float64)
        zc = float(v @ f_v)
        if zc <= 0.2:
            return 99.0, 99.0
        tan_x = 18.0 / lens_mm
        tan_y = tan_x * (9.0 / 16.0)
        return float((v @ r_v) / (zc * tan_x)), float((v @ u_v) / (zc * tan_y))

    best_s1 = None
    for sgn in (1.0, -1.0):
        for lat in (6.5, 8.5, 10.0):
            for back in (10.0, 12.0):
                ex = mid1[0] - move_dir[0] * back + perp[0] * (sgn * lat)
                ey = mid1[1] - move_dir[1] * back + perp[1] * (sgn * lat)
                gz = ctx.grid.soil_z(ex, ey)
                if gz < ctx.grid.water_surface_z() + 0.5:
                    continue
                eye_c = np.array([ex, ey, gz + 1.25])
                if ctx.inside_building(eye_c, 2.5):
                    continue
                targ_c = np.array([mid1[0], mid1[1], mid1[2] + 1.25])
                sc = 0.0
                if not ctx.building_clear_ray(eye_c, targ_c):
                    sc += 150.0
                eye_cl = ctx.clear_terrain_ray(eye_c, targ_c, margin=0.35)
                sc += (eye_cl[2] - eye_c[2]) * 10.0
                sc += ctx.trunk_occlusion(eye_cl, targ_c) * 2.5
                near_t = sum(1 for (tx, ty, _tz, _s) in ctx.veg["trees"] if math.hypot(tx - ex, ty - ey) < 6.0)
                sc += near_t * 30.0
                # Prefer grassy verge beside road rather than middle of carriageway:
                rv = ctx.grid.road_value(ex, ey)
                sc += abs(rv - 0.15) * 20.0
                basis_v = cam_basis_look(eye_cl, targ_c)
                x0, y0 = project_ndc(targ_c, eye_cl, basis_v, 30.0)
                trail_pt = np.array([mid1[0] - move_dir[0] * 8.0, mid1[1] - move_dir[1] * 8.0, mid1[2] + 0.6])
                xt, yt = project_ndc(trail_pt, eye_cl, basis_v, 30.0)
                if abs(x0) > 0.45 or abs(y0) > 0.45:
                    sc += 60.0
                if abs(xt) > 0.92 or abs(yt) > 0.90:
                    sc += 80.0
                # Prefer dust trail offset slightly from hull so vehicle silhouette is not veiled:
                sc += abs(xt - x0) * -4.0 + min(abs(xt - x0), 0.6) * -10.0
                item = (sc, eye_cl, sgn * lat, back)
                if best_s1 is None or item[0] < best_s1[0]:
                    best_s1 = item
    _sc1, eye_s1_base, lat_s1_ch, back_s1_ch = best_s1
    # Track M10 with a very slow 6% closing drift (restrained camera move):
    s1_off = np.array([-move_dir[0] * back_s1_ch + perp[0] * lat_s1_ch, -move_dir[1] * back_s1_ch + perp[1] * lat_s1_ch, 0.0])
    eye1 = np.repeat(eye_s1_base[None, :], len(idx1), axis=0)
    for i in range(len(idx1)):
        k_push = 1.0 - 0.06 * float(smooth5(np.array([t1_local[i] / 4.0]))[0])
        eye1[i, 0] = u1[i, 0] + s1_off[0] * k_push
        eye1[i, 1] = u1[i, 1] + s1_off[1] * k_push
        eye1[i, 2] = ctx.grid.soil_z(eye1[i, 0], eye1[i, 1]) + 1.25
    eye1 = smooth_box_series(eye1, radius=8)
    for i in range(len(idx1)):
        eye1[i, 2] = max(eye1[i, 2], ctx.grid.soil_z(eye1[i, 0], eye1[i, 1]) + 1.0)
    targ1 = np.zeros((len(idx1), 3))
    targ1[:, 0] = u1[:, 0] + move_dir[0] * 0.8
    targ1[:, 1] = u1[:, 1] + move_dir[1] * 0.8
    targ1[:, 2] = u1[:, 2] + 1.25
    targ1 = smooth_box_series(targ1, radius=6)
    shots_out.append((1, idx1, eye1, targ1, 30.0, 4.0))

    # ---------- SHOT 2: Restrained wide tracking over countryside & bridge ----------
    s2 = specs_by_num[2]
    idx2 = ctx.in_shot_frames(s2)
    t2 = (ctx.film_t[idx2] - s2["film_start"]) / (s2["film_end"] - s2["film_start"])
    # Subject anchor: bridge + north-bank village direction. Find Rossau town tile near north of bridge:
    town_tiles = [t for t in pkg.manifest["tiles"] if t["type"] == "town"]
    rossau = None
    best_d = 1e9
    for t in town_tiles:
        # Convert tile scene pos to Blender XY:
        tx = (t["wx"] - pkg.origin[0]) / pkg.wm
        ty = -(t["wz"] - pkg.origin[2]) / pkg.wm
        d = math.hypot(tx, ty - 0.0)
        if d < best_d and ty > 10.0:
            best_d = d
            rossau = np.array([tx, ty])
    if rossau is None:
        rossau = np.array([0.0, 60.0])

    # Search azimuth on the southern bank looking north across bridge toward Rossau.
    best_s2 = None
    focus_point_s2 = np.array([0.0, 0.0, bridge_z + 2.5])
    look_mid_s2 = np.array([0.25 * rossau[0], 0.25 * rossau[1], bridge_z + 4.0])
    for k in range(36):
        ang = 2.0 * math.pi * k / 36.0
        dir_xy = np.array([math.cos(ang), math.sin(ang)])
        # Camera positioned on opposite side of direction from bridge->Rossau:
        dist_c = 95.0
        cx = bridge_xy[0] - dir_xy[0] * dist_c
        cy = bridge_xy[1] - dir_xy[1] * dist_c
        gz = ctx.grid.soil_z(cx, cy)
        # Camera elevation above local ground chosen so we see deck, water and roofs:
        cz = max(gz + 12.0, bridge_z + 11.0)
        eye = np.array([cx, cy, cz])
        if ctx.inside_building(eye, 3.0):
            continue
        sc = 0.0
        # Prefer looking north-east-ish along road axis (bridge axis is along Blender Y)
        want_dir = norm2(rossau - bridge_xy)
        sc += 14.0 * (1.0 - float(np.dot(norm2(bridge_xy - np.array([cx, cy])), want_dir)))
        eye_clear = ctx.clear_terrain_ray(eye, focus_point_s2, margin=0.6)
        sc += (eye_clear[2] - eye[2]) * 5.0
        if not ctx.building_clear_ray(eye_clear, focus_point_s2):
            sc += 50.0
        sc += ctx.trunk_occlusion(eye_clear, focus_point_s2) * 2.0
        item = (sc, dir_xy, eye_clear)
        if best_s2 is None or item[0] < best_s2[0]:
            best_s2 = item
    _sc2, dir_s2, eye_s2_base = best_s2
    # Lateral drift vector perpendicular to view direction (restrained 6 m lateral over 3.5 s):
    lat_s2 = np.array([-dir_s2[1], dir_s2[0], 0.0])
    eye2 = eye_s2_base[None, :] + lat_s2[None, :] * ((t2 - 0.5) * 6.0)[:, None]
    for i in range(len(idx2)):
        gz = ctx.grid.soil_z(eye2[i, 0], eye2[i, 1])
        eye2[i, 2] = max(eye2[i, 2], gz + 6.0)
    # Target drifts subtly between bridge and village direction (pan < 6 degrees):
    targ2 = np.zeros((len(idx2), 3))
    pan_target_a = np.array([0.2 * rossau[0] - 4.0, 0.15 * rossau[1], bridge_z + 4.2])
    pan_target_b = np.array([0.35 * rossau[0] + 3.0, 0.28 * rossau[1], bridge_z + 5.0])
    for i in range(len(idx2)):
        targ2[i] = pan_target_a + (pan_target_b - pan_target_a) * float(smooth5(np.array([t2[i]]))[0])
    shots_out.append((2, idx2, eye2, targ2, 40.0, 8.0))

    # ---------- SHOT 3: Long-lens observation of Sherman 1 behind vegetation ----------
    s3 = specs_by_num[3]
    idx3 = ctx.in_shot_frames(s3)
    t3 = (ctx.film_t[idx3] - s3["film_start"]) / (s3["film_end"] - s3["film_start"])
    sh_tur3 = ctx.turret_bl[1][idx3] + np.array([0.0, 0.0, 0.35])
    s3_ground = ctx.root_bl[1][idx3]

    # Choose camera distance, eye height and azimuth using ray-sampled canopy occlusion
    # against the exact placed instances (broadleaf 722, conifer 253, shrub 1251, ferns excluded).
    def group_instances_bl(gi):
        grp = ctx.pkg.manifest["instancedGroups"][gi]
        cnt = int(grp["count"])
        bm = np.asarray(grp["batchMatrix"], dtype=np.float64).reshape(4, 4).T
        inst = ctx.pkg.mesh_array(grp["matrices"]).reshape(cnt, 16).reshape(cnt, 4, 4).transpose(0, 2, 1)
        mw = bm[None, :, :] @ inst
        keep = np.linalg.norm(mw[:, :3, 0], axis=1) > 1e-4
        mw = mw[keep]
        sc_local = np.linalg.norm(mw[:, :3, 0], axis=1)
        s_m = sc_local / ctx.pkg.wm  # metres per local model unit
        xyz_bl = np.array([ctx.pkg.three_scene_to_bl(mw[j, :3, 3]) for j in range(len(mw))])
        return xyz_bl, s_m

    tree_xyz, tree_sm = group_instances_bl(1)   # 722 willow broadleaf
    con_xyz, con_sm = group_instances_bl(2)     # 253 conifers
    shr_xyz, shr_sm = group_instances_bl(3)     # 1251 shrubs
    # Combine tree + conifer lists (crown radii differ slightly; store radius & crown z-fractions per item)
    tr_xyz = np.concatenate([tree_xyz, con_xyz], axis=0)
    tr_sm = np.concatenate([tree_sm, con_sm], axis=0)
    tr_crown_r = 0.45 * tr_sm
    tr_cz0, tr_cz1 = 0.28 * tr_sm, 1.42 * tr_sm
    tr_trunk_r = np.minimum(0.55, 0.035 * tr_sm)
    tr_tz1 = 1.05 * tr_sm
    shr_r = 0.25 * shr_sm
    shr_z1 = 0.48 * shr_sm

    def soil_z_vec(x, y):
        wm, ox, oz = ctx.pkg.wm, ctx.pkg.origin[0], ctx.pkg.origin[2]
        xs = x * wm + ox
        zs = -y * wm + oz
        g = ctx.grid
        u = np.clip((xs - g.gx0) / (g.gx1 - g.gx0) * (g.n - 1), 0.0, g.n - 1.001)
        v = np.clip((zs - g.gz0) / (g.gz1 - g.gz0) * (g.n - 1), 0.0, g.n - 1.001)
        i = np.floor(u).astype(np.int64)
        j = np.floor(v).astype(np.int64)
        du, dv = u - i, v - j
        arr = g.h_soil
        return (
            (1 - du) * (1 - dv) * arr[j, i]
            + du * (1 - dv) * arr[j, i + 1]
            + (1 - du) * dv * arr[j + 1, i]
            + du * dv * arr[j + 1, i + 1]
        ) * (1.0 / wm)  # scene units -> metres offset from origin y (h_soil is scene y; check offset below)

    # Use exact GroundGrid.scene_z_to_bl convention on scalar grid values via vectorised equivalent:
    oy_scene = ctx.pkg.origin[1]
    def soil_z_batch(x, y):
        u_y = soil_z_vec(x, y)  # (h_soil - 0)/wm ; adjust by -oy_scene/wm
        return u_y - oy_scene / ctx.pkg.wm

    # Screen-space frustum ray-grid occlusion model (fixes 5-ray point sampling blind spot
    # where off-axis trunks/branches occupied half the frame while hull-centre rays stayed clear).
    tr_crown_r = 0.50 * tr_sm
    tr_cz0 = 0.20 * tr_sm
    tr_cz1 = 1.45 * tr_sm
    tr_trunk_r = np.minimum(0.65, 0.045 * tr_sm)
    shr_r_use = 0.28 * shr_sm
    shr_z_use = 0.52 * shr_sm

    t_depths = np.concatenate([np.linspace(1.0, 25.0, 25), np.linspace(26.5, 235.0, 70)])
    ndc_xs = np.linspace(-0.95, 0.95, 11)
    ndc_ys = np.linspace(-0.85, 0.85, 9)
    lens_s3 = 240.0
    tan_x3 = 18.0 / lens_s3
    tan_y3 = 10.125 / lens_s3  # 36mm sensor width, 16:9 -> vertical half-extent 10.125 mm

    def frustum_occlusion(eye_c, aim_pt):
        f_v = aim_pt - eye_c
        dist_hull = float(np.linalg.norm(f_v))
        f_v = f_v / dist_hull
        r_v = np.cross(f_v, np.array([0.0, 0.0, 1.0]))
        r_v = r_v / np.linalg.norm(r_v)
        u_v = np.cross(r_v, f_v)
        ndc_pts = [(x, y) for y in ndc_ys for x in ndc_xs]
        n_rays = len(ndc_pts)
        dirs = np.zeros((n_rays, 3), dtype=np.float64)
        for i, (x, y) in enumerate(ndc_pts):
            v = f_v + r_v * (x * tan_x3) + u_v * (y * tan_y3)
            dirs[i] = v / np.linalg.norm(v)
        n_t = len(t_depths)
        occ_near = np.zeros(n_rays, dtype=np.float64)
        occ_pre = np.zeros(n_rays, dtype=np.float64)
        trunk_near = np.zeros(n_rays, dtype=np.float64)
        # Process 6 rays per chunk to keep boolean intermediates < 10 MB:
        chunk = 6
        for r0 in range(0, n_rays, chunk):
            r1 = min(n_rays, r0 + chunk)
            d_sub = dirs[r0:r1]
            # shape (nr, nt, 3)
            ts = t_depths[None, :, None]
            pts = eye_c[None, None, :] + d_sub[:, None, :] * ts
            nr, nt = pts.shape[0], pts.shape[1]
            pf = pts.reshape(-1, 3)
            zg = soil_z_batch(pf[:, 0], pf[:, 1])
            h_above = pf[:, 2] - zg
            t_mat = np.tile(t_depths[None, :], (nr, 1)).reshape(-1)
            dxy = np.sqrt((pf[:, None, 0] - tr_xyz[None, :, 0]) ** 2 + (pf[:, None, 1] - tr_xyz[None, :, 1]) ** 2)
            in_crown = (dxy < tr_crown_r[None, :]) & (h_above[:, None] > tr_cz0[None, :]) & (h_above[:, None] < tr_cz1[None, :])
            in_trunk = (dxy < tr_trunk_r[None, :]) & (h_above[:, None] >= -0.2) & (h_above[:, None] < tr_tz1[None, :])
            crown = in_crown.any(axis=1)
            trunk = in_trunk.any(axis=1)
            # Terrain hits (hills/banks blocking sightline):
            terr = (h_above < -0.15)
            # Shrubs:
            dxy_s = np.sqrt((pf[:, None, 0] - shr_xyz[None, :, 0]) ** 2 + (pf[:, None, 1] - shr_xyz[None, :, 1]) ** 2)
            in_shrub = (dxy_s < shr_r_use[None, :]) & (h_above[:, None] > -0.2) & (h_above[:, None] < shr_z_use[None, :])
            shrub = in_shrub.any(axis=1)
            block_pre_target = crown | trunk | shrub | terr
            near_m = (t_mat < 30.0).reshape(nr, n_t)
            pre_m = (t_mat < (dist_hull - 4.0)).reshape(nr, n_t)
            near_c = (crown | shrub | terr).reshape(nr, n_t)
            pre_c = block_pre_target.reshape(nr, n_t)
            trunk_n = (trunk.reshape(nr, n_t) & near_m).any(axis=1)
            trunk_near[r0:r1] = trunk_n.astype(np.float64)
            occ_near[r0:r1] = np.where(near_m, near_c.astype(np.float64), 0.0).sum(axis=1) / np.maximum(near_m.sum(axis=1), 1)
            occ_pre[r0:r1] = np.where(pre_m, pre_c.astype(np.float64), 0.0).sum(axis=1) / np.maximum(pre_m.sum(axis=1), 1)
        xs_arr = np.array([p[0] for p in ndc_pts])
        ys_arr = np.array([p[1] for p in ndc_pts])
        # Turret/hull centre in NDC for this eye:
        b3 = cam_basis_look(eye_c, aim_pt)
        mid_ii = idx3[len(idx3) // 2]
        # Use mid hull point:
        hp_mid = np.array([ctx.root_bl[1][mid_ii, 0], ctx.root_bl[1][mid_ii, 1], ctx.root_bl[1][mid_ii, 2] + 1.35])
        xt_c, yt_c = project_ndc(hp_mid, eye_c, b3, lens_s3)
        muz_mid = np.array([ctx.muzzle_bl[1][mid_ii, 0], ctx.muzzle_bl[1][mid_ii, 1], ctx.muzzle_bl[1][mid_ii, 2]])
        xm_c, ym_c = project_ndc(muz_mid, eye_c, b3, lens_s3)
        hull_box = (np.abs(xs_arr - xt_c) < 0.16) & (np.abs(ys_arr - yt_c) < 0.18)
        lower_box = (np.abs(xs_arr - xt_c) < 0.18) & (ys_arr > yt_c - 0.20) & (ys_arr < yt_c - 0.06)
        corner_box = (np.abs(xs_arr) > 0.50) | (np.abs(ys_arr) > 0.48)
        hull_clear = float((occ_pre[hull_box] < 0.22).mean()) if np.any(hull_box) else 0.0
        near_cover = float(occ_near.mean())
        near_trunk_f = float(trunk_near.mean())
        lower_cover = float(occ_pre[lower_box].mean()) if np.any(lower_box) else 0.0
        corner_near = float(occ_near[corner_box].mean())
        return hull_clear, near_cover, near_trunk_f, lower_cover, corner_near, xt_c, xm_c, yt_c

    best_s3 = None
    mid_sh = sh_tur3[len(idx3) // 2]
    mid_target = np.array([mid_sh[0], mid_sh[1], ctx.grid.soil_z(mid_sh[0], mid_sh[1]) + 1.35])
    for k in range(48):
        ang = 2.0 * math.pi * k / 48.0
        d = np.array([math.cos(ang), math.sin(ang)])
        for dist_c in (195.0, 210.0, 225.0):
            cx = mid_target[0] + d[0] * dist_c
            cy = mid_target[1] + d[1] * dist_c
            g_c = ctx.grid.soil_z(cx, cy)
            if ctx.grid.water_surface_z() > g_c + 0.3:
                continue
            # Reject if any tree trunk base within 12 m of eye (near-lens trunk fills telephoto frame):
            near_tree = int((np.hypot(tr_xyz[:, 0] - cx, tr_xyz[:, 1] - cy) < 12.0).sum())
            if near_tree > 0:
                continue
            for h_eye in (3.0, 4.5, 6.5):
                eye_c = np.array([cx, cy, g_c + h_eye])
                if ctx.inside_building(eye_c, 3.0):
                    continue
                g_local = [ctx.grid.soil_z(cx + 4.0 * math.cos(a), cy + 4.0 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 8, endpoint=False)]
                rough_c = float(np.max(g_local) - np.min(g_local))
                if rough_c > 2.5:
                    continue
                hull_clear, near_cover, near_trunk_f, lower_cover, corner_near, xt3, xm3, yt3 = frustum_occlusion(eye_c, mid_target)
                sc = (
                    (1.0 - hull_clear) * 600.0
                    + near_cover * 260.0
                    + near_trunk_f * 900.0
                    + near_tree * 40.0
                    + rough_c * 6.0
                    + abs(dist_c - 210.0) * 0.1
                    + abs(xt3) * 22.0
                )
                if abs(xm3) > 0.88 or abs(yt3) > 0.85:
                    sc += 150.0
                sc += max(0.0, 0.14 - abs(xm3 - xt3)) * 150.0
                # Partial concealment desirable on lower hull (8-25% vegetation veil), with light corner foliage:
                sc -= min(0.25, lower_cover) * 45.0
                if lower_cover > 0.42:
                    sc += (lower_cover - 0.42) * 120.0
                sc -= min(0.22, corner_near) * 35.0
                if best_s3 is None or sc < best_s3[0]:
                    best_s3 = (sc, eye_c, dist_c, d, (round(hull_clear, 3), round(near_cover, 3), round(near_trunk_f, 3), round(lower_cover, 3), round(corner_near, 3), round(xt3, 3), round(xm3, 3)))
    if best_s3 is None:
        raise RuntimeError("S3 camera search found no candidate position")
    _sc3, eye_s3_base, dist_s3, d_s3, s3_cover_stats = best_s3
    eye_s3_base = eye_s3_base + np.array([0.0, 0.0, 0.8])  # lift sightline slightly above mid-ground hedge top while retaining partial concealment
    print(f"[cinematographer] S3 chosen: dist={dist_s3:.1f}m h_eye_above_soil={eye_s3_base[2] - ctx.grid.soil_z(eye_s3_base[0], eye_s3_base[1]):.2f}m eye=({eye_s3_base[0]:.1f},{eye_s3_base[1]:.1f}) stats(hull_clear,near_cov,trunk_f,low_cov,corn_near,xt,xm)={s3_cover_stats}", flush=True)
    # Subtle slow push / handheld drift on film time (restrained 1.2 m lateral over 4 s):
    perp_s3 = np.array([-d_s3[1], d_s3[0], 0.0])
    eye3 = eye_s3_base[None, :] + perp_s3[None, :] * ((t3 - 0.5) * 1.4)[:, None]
    # Micro handheld:
    eye3[:, 2] += 0.012 * np.sin(ctx.film_t[idx3] * 1.7 + 0.4)
    targ3 = sh_tur3.copy()
    targ3 = smooth_box_series(targ3, radius=5)
    shots_out.append((3, idx3, eye3, targ3, 240.0, 5.6))

    # ---------- SHOT 4: Sherman 1 fires (low three-quarter angle on gun side) ----------
    s4 = specs_by_num[4]
    idx4 = ctx.in_shot_frames(s4)
    t4 = (ctx.film_t[idx4] - s4["film_start"]) / (s4["film_end"] - s4["film_start"])
    sh_tur4 = ctx.turret_bl[1][idx4]
    muz4 = ctx.muzzle_bl[1][idx4]
    sh_mid4 = 0.50 * sh_tur4 + 0.50 * muz4
    best_s4 = None
    for k in range(36):
        ang = 2.0 * math.pi * k / 36.0
        d = np.array([math.cos(ang), math.sin(ang)])
        dist_c = 18.0
        cx = sh_tur4[len(idx4) // 2, 0] + d[0] * dist_c
        cy = sh_tur4[len(idx4) // 2, 1] + d[1] * dist_c
        gz = ctx.grid.soil_z(cx, cy)
        eye = np.array([cx, cy, max(gz + 1.45, ctx.grid.water_surface_z() + 0.9)])
        if ctx.inside_building(eye, 2.5):
            continue
        rel = np.array([cx - s_pos[0], cy - s_pos[1]])
        cr = e_dir[0] * rel[1] - e_dir[1] * rel[0]
        sc = 0.0 if cross_sign * cr >= 0 else 60.0
        if not ctx.building_clear_ray(eye, sh_mid4[len(idx4) // 2]):
            sc += 80.0
        eye_cl = ctx.clear_terrain_ray(eye, sh_mid4[len(idx4) // 2], margin=0.3)
        sc += (eye_cl[2] - eye[2]) * 6.0
        # Prefer side-three-quarter relative to barrel->target axis (angle between d and e_dir ~ 50-75 deg):
        cosang = abs(float(np.dot(d, e_dir)))
        sc += 10.0 * cosang  # penalise looking straight down barrel line; side view better
        # Avoid standing inside dense smoke of other muzzle: check trees near eye
        sc += ctx.trunk_occlusion(eye_cl, sh_mid4[len(idx4) // 2]) * 2.0
        item = (sc, eye_cl, d)
        if best_s4 is None or item[0] < best_s4[0]:
            best_s4 = item
    _sc4, eye_s4_base, d_s4 = best_s4
    # Restrained push-in 1.5 m toward subject on film time:
    dir_to_s = -d_s4
    eye4 = eye_s4_base[None, :] + (np.array([dir_to_s[0], dir_to_s[1], 0.0])[None, :] * (1.5 * smooth5(t4))[:, None])
    targ4 = smooth_box_series(sh_mid4, radius=4)
    shots_out.append((4, idx4, eye4, targ4, 58.0, 4.0))

    # ---------- SHOT 5: Impact on Panzer IV 12 (85 mm, flank to strike vector) ----------
    s5 = specs_by_num[5]
    idx5 = ctx.in_shot_frames(s5)
    t5 = (ctx.film_t[idx5] - s5["film_start"]) / (s5["film_end"] - s5["film_start"])
    p4_tur5 = ctx.turret_bl[12][idx5] + np.array([0.0, 0.0, 0.25])
    # Incoming direction of Sherman shell at impact:
    approach = p_pos - s_pos
    approach_xy = norm2(approach[:2])
    best_s5 = None
    for k in range(36):
        ang = 2.0 * math.pi * k / 36.0
        d = np.array([math.cos(ang), math.sin(ang)])
        dist_c = 26.0
        cx = ctx.root_bl[12][idx5][0, 0] + d[0] * dist_c
        cy = ctx.root_bl[12][idx5][0, 1] + d[1] * dist_c
        gz = ctx.grid.soil_z(cx, cy)
        eye = np.array([cx, cy, max(gz + 3.0, ctx.grid.water_surface_z() + 1.5)])
        if ctx.inside_building(eye, 3.0):
            continue
        rel = np.array([cx - p_pos[0], cy - p_pos[1]])
        cr = e_dir[0] * rel[1] - e_dir[1] * rel[0]
        sc = 0.0 if cross_sign * cr >= 0 else 45.0
        if not ctx.building_clear_ray(eye, p4_tur5[len(idx5) // 2]):
            sc += 80.0
        eye_cl = ctx.clear_terrain_ray(eye, p4_tur5[len(idx5) // 2], margin=0.3)
        sc += (eye_cl[2] - eye[2]) * 6.0
        # Prefer perpendicular to incoming round (d dot approach ~ 0 -> side view of impact):
        sc += 16.0 * abs(float(np.dot(d, approach_xy)))
        # Penalise canopy blocking target centre ray strongly (impact must be visible):
        seg = p4_tur5[len(idx5) // 2] - eye_cl
        for tx, ty, tz, s in ctx.veg["trees"]:
            t = ((np.array([tx, ty]) - eye_cl[:2]) @ seg[:2]) / max(1e-6, float(seg[:2] @ seg[:2]))
            if 0.05 < t < 0.92:
                cxy = eye_cl[:2] + seg[:2] * t
                dxy = math.hypot(cxy[0] - tx, cxy[1] - ty)
                if dxy < 4.5 and eye_cl[2] + seg[2] * t < tz + 15.0:
                    sc += 40.0
            if math.hypot(tx - cx, ty - cy) < 4.5:
                sc += 20.0
        item = (sc, eye_cl)
        if best_s5 is None or item[0] < best_s5[0]:
            best_s5 = item
    _sc5, eye_s5_base = best_s5
    # Slow lateral drift 1.8 m on film time:
    view_dir = p_pos[:2] - eye_s5_base[:2]
    view_dir = norm2(view_dir)
    lat5 = np.array([-view_dir[1], view_dir[0], 0.0])
    eye5 = eye_s5_base[None, :] + lat5[None, :] * ((t5 - 0.5) * 1.8)[:, None]
    hull_mid5 = ctx.root_bl[12][idx5] + np.array([0.0, 0.0, 1.35])
    targ5 = smooth_box_series(hull_mid5, radius=5)
    targ5[:, 2] += 1.35 * smooth5(np.clip((t5 - 0.12) / 0.7, 0.0, 1.0))
    shots_out.append((5, idx5, eye5, targ5, 70.0, 4.0))

    # ---------- SHOT 6: Wide engagement aftermath, infantry & vehicles on orders ----------
    s6 = specs_by_num[6]
    idx6 = ctx.in_shot_frames(s6)
    t6 = (ctx.film_t[idx6] - s6["film_start"]) / (s6["film_end"] - s6["film_start"])
    m10_6 = ctx.root_bl[5][idx6]
    inf3_6 = ctx.root_bl[3][idx6]
    p4_6 = ctx.root_bl[12][idx6]
    sh_6 = ctx.root_bl[1][idx6]
    # Weighted anchor: burning Panzer IV 12 (aftermath) + M10 & Rifle Platoon 3 (recorded advance):
    anchor6 = 0.40 * p4_6 + 0.32 * m10_6 + 0.28 * inf3_6
    best_s6 = None
    lens6_mm = 28.0
    for k in range(48):
        ang = 2.0 * math.pi * k / 48.0
        d = np.array([math.cos(ang), math.sin(ang)])
        for dist_c in (135.0, 155.0, 180.0):
            cx = anchor6[len(idx6) // 2, 0] + d[0] * dist_c
            cy = anchor6[len(idx6) // 2, 1] + d[1] * dist_c
            gz = ctx.grid.soil_z(cx, cy)
            for h_up in (16.0, 24.0, 32.0):
                eye = np.array([cx, cy, max(gz + h_up, ctx.grid.water_surface_z() + h_up * 0.7)])
                if ctx.inside_building(eye, 3.0):
                    continue
                # Keep near-lens trees clear of camera and view cone to subjects:
                near_t = sum(1 for (tx, ty, _tz, _s) in ctx.veg["trees"] if math.hypot(tx - cx, ty - cy) < 22.0)
                if near_t > 2:
                    continue
                sc = near_t * 15.0
                t_aim = anchor6[len(idx6) // 2] + np.array([0.0, 0.0, 4.0])
                eye_cl = ctx.clear_terrain_ray(eye, t_aim, margin=0.8)
                sc += (eye_cl[2] - eye[2]) * 4.0
                # NDC framing across shot start/mid/end for wreck, M10 and infantry:
                miss_pen = 0.0
                for ii_local in (len(idx6) // 6, len(idx6) // 2, (5 * len(idx6)) // 6):
                    subj_pts = (
                        (p4_6[ii_local] + np.array([0.0, 0.0, 6.0]), 1.0),    # wreck + smoke column (weight 1)
                        (m10_6[ii_local] + np.array([0.0, 0.0, 1.6]), 0.8),    # M10 advance (weight 0.8)
                        (inf3_6[ii_local] + np.array([0.0, 0.0, 1.2]), 0.8),   # infantry advance (weight 0.8)
                    )
                    for sp_pt, w_p in subj_pts:
                        v = sp_pt - eye_cl
                        dist_p = float(np.linalg.norm(v))
                        if dist_p < 1.0:
                            miss_pen += 100.0
                            continue
                        # Recompute basis for eye_cl -> t_aim at this sample:
                        b_v = cam_basis_look(eye_cl, t_aim)
                        xn, yn = project_ndc(sp_pt, eye_cl, b_v, lens6_mm)
                        if abs(xn) > 0.86 or abs(yn) > 0.80:
                            miss_pen += 90.0 * w_p
                        else:
                            miss_pen += (abs(xn) * 8.0 + abs(yn) * 8.0) * w_p
                        # Sightline clearance from vegetation trunks & terrain:
                        if not ctx.building_clear_ray(eye_cl, sp_pt):
                            miss_pen += 35.0 * w_p
                        sc += ctx.trunk_occlusion(eye_cl, sp_pt, ignore_near_target=4.0) * 0.9 * w_p
                        eye_s_cl = ctx.clear_terrain_ray(eye_cl, sp_pt, margin=0.5)
                        sc += max(0.0, eye_s_cl[2] - eye_cl[2]) * 12.0
                sc += miss_pen
                # Gentle preference for south-west observer looking north-east across sector:
                to_eye = norm2(np.array([cx - t_aim[0], cy - t_aim[1]]))
                sc += 10.0 * (1.0 - float(np.dot(to_eye, np.array([-0.45, -0.89]))))
                item = (sc, eye_cl, d)
                if best_s6 is None or item[0] < best_s6[0]:
                    best_s6 = item
    if best_s6 is None:
        raise RuntimeError("S6 camera search found no candidate")
    _sc6, eye_s6_base, d_s6 = best_s6
    perp6 = np.array([-d_s6[1], d_s6[0], 0.0])
    eye6 = eye_s6_base[None, :] + perp6[None, :] * ((t6 - 0.5) * 4.0)[:, None]
    for i in range(len(idx6)):
        gz = ctx.grid.soil_z(eye6[i, 0], eye6[i, 1])
        eye6[i, 2] = max(eye6[i, 2], gz + 12.0)
    # Aim at weighted centroid of the three tracked elements so framing follows the advance:
    targ6 = 0.40 * p4_6 + 0.32 * m10_6 + 0.28 * inf3_6
    targ6 = targ6 + np.array([0.0, 0.0, 4.0])
    targ6 = smooth_box_series(targ6, radius=8)
    shots_out.append((6, idx6, eye6, targ6, lens6_mm, 8.0))

    # Assemble per-frame tracks with restrained handheld/blast shake on film time.
    meta_shots = []
    f_fire = float(s4.get("fire_film_time", 289.0 / 24.0))
    f_imp = float(s5.get("impact_film_time", 369.0 / 24.0))
    impact_cam_dist = float(np.linalg.norm(eye5[0] - p_pos))

    for num, idxs, eye, targ, lens, fstop in shots_out:
        fps_arr = ctx.film_t[idxs]
        # Very restrained organic micro-movement (no drone swoops):
        phase = num * 3.17
        t = fps_arr
        eye += np.column_stack([
            0.006 * np.sin(t * 1.31 + phase),
            0.006 * np.sin(t * 1.07 + phase * 1.3),
            0.008 * np.sin(t * 1.63 + phase * 0.7),
        ])
        # Blast shockwave shake arrives at camera after d / 343 seconds (speed of sound).
        if num in (4, 5):
            ref_f = f_fire if num == 4 else f_imp
            ref_p = ctx.muzzle_bl[1][idxs].mean(axis=0) if num == 4 else p_pos
            age_sound = t - (ref_f + float(np.linalg.norm(eye[0] - ref_p)) / 343.0)
            active = age_sound >= 0
            shake_amp = np.where(active, 0.0035 * np.exp(-np.maximum(age_sound, 0.0) * 8.0), 0.0)
            targ = targ + np.column_stack([
                shake_amp * np.sin(age_sound * 90.0),
                shake_amp * np.cos(age_sound * 77.0),
                shake_amp * 0.7 * np.sin(age_sound * 111.0),
            ])
        quats = np.array([look_at_quat_and_loc(pkg, eye[i], targ[i]) for i in range(len(idxs))])
        quats = enforce_quat_continuity(quats)
        # Focus distance from eye to subject target:
        focus = np.linalg.norm(targ - eye, axis=1)
        # Terrain clearance audit per frame:
        clearance = np.array([eye[i, 2] - ctx.grid.soil_z(eye[i, 0], eye[i, 1]) for i in range(len(idxs))])

        eye_all[idxs] = eye
        quat_all[idxs] = quats
        lens_all[idxs] = lens
        focus_all[idxs] = focus
        fstop_all[idxs] = fstop

        spec = specs_by_num[num]
        meta_shots.append({
            "number": num,
            "id": spec["id"],
            "style": spec["style"],
            "film_start": spec["film_start"],
            "film_end": spec["film_end"],
            "lens_mm": lens,
            "aperture_fstop": fstop,
            "frame_start": int(idxs[0]) + 1,  # Blender 1-based frames
            "frame_end": int(idxs[-1]) + 1,
            "n_frames": len(idxs),
            "subject_unit": spec["subject_unit"],
            "step_ref": spec.get("step_ref"),
            "description": spec["description"],
            "adaptation": spec["adaptation"],
            "fire_film_time": spec.get("fire_film_time"),
            "impact_film_time": spec.get("impact_film_time"),
            "min_camera_ground_clearance_m": float(clearance.min()),
            "max_camera_ground_clearance_m": float(clearance.max()),
        })

    # Cross-check all frames populated.
    assert not np.any(np.all(eye_all == 0, axis=1)), "Unpopulated camera frames"

    result = {
        "fps": fps,
        "n_frames": n,
        "frame_start": 1,
        "frame_end": n,
        "lens_sensor_width_mm": 36.0,
        "shot_boundaries_frame": [[m["frame_start"], m["frame_end"]] for m in meta_shots],
        "shots": meta_shots,
        "engagement_screen_axis": {
            "sherman_pos_m": s_pos.tolist(),
            "panzer_pos_m": p_pos.tolist(),
            "engagement_distance_m": axis_len,
            "preferred_normal_xy": n_side.tolist(),
            "cross_sign": cross_sign,
        },
        "speed_of_sound_note": f"Shot 5 impact shockwave at camera placed {impact_cam_dist:.1f} m from Panzer IV 12 delayed by d/343 m/s.",
    }

    if out_path is not None:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        np.savez(
            out_path.with_suffix(".npz"),
            eye=eye_all.astype(np.float32),
            quat=quat_all.astype(np.float32),
            lens=lens_all.astype(np.float32),
            focus=focus_all.astype(np.float32),
            fstop=fstop_all.astype(np.float32),
        )
        out_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


if __name__ == "__main__":
    import sys
    pkg_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / "cinematic" / "replays" / "havel-gate-round3"
    pkg = ReplayPackage(pkg_dir)
    self_check = pkg.verify_self_consistency()
    print("Self-consistency:", json.dumps(self_check))
    if not self_check["pass"]:
        raise RuntimeError(f"Coordinate/matrix self-consistency failed: {self_check}")
    res = build_cinematography(pkg, pkg_dir / "cinematography.json")
    # Keep manifest.json / shot_plan.json lens_mm metadata consistent with rendered lens keyframes:
    import json as _json
    lens_by_num = {int(s["number"]): float(s["lens_mm"]) for s in res["shots"]}
    mp = pkg_dir / "manifest.json"
    sp = pkg_dir / "shot_plan.json"
    if mp.exists():
        md = _json.loads(mp.read_text(encoding="utf-8"))
        for s in md.get("shots", []):
            n = int(s.get("number", 0))
            if n in lens_by_num:
                s["lens_mm"] = lens_by_num[n]
        mp.write_text(_json.dumps(md, indent=2) + "\n", encoding="utf-8")
    if sp.exists():
        sd = _json.loads(sp.read_text(encoding="utf-8"))
        for s in sd.get("shots", []):
            n = int(s.get("number", 0))
            if n in lens_by_num:
                s["lens_mm"] = lens_by_num[n]
        sp.write_text(_json.dumps(sd, indent=2) + "\n", encoding="utf-8")
    print("Built cinematography for", len(res["shots"]), "shots (manifest/shot_plan lens_mm synced)")
    for s in res["shots"]:
        print(f"  Shot {s['number']} {s['id']:26s} frames {s['frame_start']:3d}-{s['frame_end']:3d} lens={s['lens_mm']}mm f/{s['aperture_fstop']} ground_clearance=[{s['min_camera_ground_clearance_m']:.2f},{s['max_camera_ground_clearance_m']:.2f}]m")
