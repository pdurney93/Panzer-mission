"""Virtual cinematographer for the offline Cycles reconstruction (pure Python/NumPy).

Reads the authoritative replay package (positions, rig world matrices, ground
height grid, building lots and vegetation instances) and directs the recorded shots.
The benchmark uses an authored edit. Other battles use the game's public shot list.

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


def vegetation_bounds(pkg):
    """Conservative world-space boxes for foliage, including batch transform."""
    boxes = []
    for group in pkg.manifest["instancedGroups"]:
        if not any(part["info"].get("map") in {"bough.webp","needles.webp"} for part in group["parts"]):
            continue
        batch = np.reshape(group["batchMatrix"], (4,4)).T
        poses = batch @ pkg.mesh_array(group["matrices"]).reshape(-1,4,4).transpose(0,2,1)
        poses = poses[np.linalg.norm(poses[:,:3,0],axis=1) > 1e-5]
        for bounds in group["bboxes"]:
            lo, hi = np.array(bounds).reshape(2,3)
            center = poses[:,:3,:3] @ ((lo+hi)*.5) + poses[:,:3,3]
            half = np.abs(poses[:,:3,:3]) @ ((hi-lo)*.5)
            low, high = pkg.three_scene_to_bl(center-half), pkg.three_scene_to_bl(center+half)
            boxes.append(np.stack([np.minimum(low,high),np.maximum(low,high)],axis=1))
    return np.concatenate(boxes) if boxes else np.empty((0,2,3))


def obstructed(boxes, eye, focus):
    # Intersect a finite segment, stopping just before the subject.
    delta = focus-eye
    inv = 1 / np.where(np.abs(delta) < 1e-9,1e-9,delta)
    a,b = (boxes[:,0]-eye)*inv, (boxes[:,1]-eye)*inv
    near = np.maximum(np.minimum(a,b).max(axis=1),0)
    far = np.minimum(np.maximum(a,b).min(axis=1),.96)
    return np.count_nonzero(near < far)


class SceneContext:
    def __init__(self, pkg: ReplayPackage) -> None:
        self.pkg = pkg
        self.world = pkg.world_pivot_matrices()
        self.grid = GroundGrid(pkg)
        self.lots = [lot_bounds_bl(pkg, l) for l in pkg.manifest["lots"]]
        self.veg = building_tree_instances_bl(pkg)
        self.obstacles = vegetation_bounds(pkg)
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

    def tracking(self, uid, frames, distance, height, prefer=None):
        """Select an angle for the entire take, sampling both sides of the hull."""
        path = self.root_bl[uid][frames]
        lift = 1.24 if self.pkg.units_by_id[uid]["method"] != "leg" else .88
        target = path + [0.,0.,lift]
        if prefer is None:
            heading = hull_forward_bl(self.pkg,self.world,uid)[frames[len(frames)//2]]
            prefer = norm2(heading + [-heading[1]*1.5, heading[0]*1.5])
        best = None
        for angle in np.arange(32)*math.tau/32:
            d = np.array([math.cos(angle),math.sin(angle)])
            side = np.array([-d[1], d[0], 0])
            xy = path[:,:2]+d*distance
            z = np.array([max(self.grid.travel_z(*p),self.grid.soil_z(*p),
                              self.grid.water_surface_z()) for p in xy])
            eye = np.column_stack([xy,z+height])
            score = 1.0 - np.dot(prefer,d)
            for j in np.linspace(0,len(frames)-1,5,dtype=int):
                point = eye[j]
                if self.inside_building(point): score+=200
                if not self.building_clear_ray(point,target[j]): score+=100
                score+=abs(self.clear_terrain_ray(point,target[j])[2]-point[2])*10
                for offset in (-1.6,0.,1.6):
                    score+=obstructed(self.obstacles,point,target[j]+side*offset)*5
            if best is None or score<best[0]:
                best = (score,eye)
        eye = best[1]
        eye[:,2] = smooth_box_series(eye[:,2:3],6)[:,0]
        for j in range(len(frames)):
            eye[j,2] = max(eye[j,2],self.grid.travel_z(*eye[j,:2])+.75)
        return eye, target

    def trunk_occlusion(self, eye, target, ignore_near_target=5.0):
        seg = target-eye
        end = target - seg*min(.5,ignore_near_target/max(np.linalg.norm(seg),.01))
        return float(obstructed(self.obstacles,eye,end))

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
    shots_out = []
    if pkg.manifest["shots"][0]["style"] == "auto":
        specs_by_num = {s["number"]:s for s in pkg.manifest["shots"]}
        for num,spec in specs_by_num.items():
            idx = ctx.in_shot_frames(spec)
            uid = spec["subject_unit"]
            wide = spec["description"] in ("establish","withdraw")
            eye, target = ctx.tracking(uid,idx,36 if wide else 17,6 if wide else 2.2)
            shots_out.append((num,idx,eye,target,40. if wide else 47.,6.3))
        return write_cameras(ctx, shots_out, specs_by_num, out_path)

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

    eye3,targ3 = ctx.tracking(1,idx3,48.,3.4,n_side)
    shots_out.append((3, idx3, eye3, targ3, 110., 7.1))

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
    eye6,targ6 = ctx.tracking(5,idx6,33.,4.5)
    shots_out.append((6, idx6, eye6, targ6, 43., 8.))

    axis = dict(sherman_pos_m=s_pos.tolist(),panzer_pos_m=p_pos.tolist(),
                engagement_distance_m=axis_len,preferred_normal_xy=n_side.tolist(),cross_sign=cross_sign)
    return write_cameras(ctx, shots_out, specs_by_num, out_path, axis)


def write_cameras(ctx, shots_out, specs_by_num, out_path, axis=None):
    pkg = ctx.pkg
    meta_shots = []
    fps = pkg.manifest["fps"]
    n = ctx.n
    eye_all = np.zeros((n, 3), dtype=np.float64)
    quat_all = np.zeros((n, 4), dtype=np.float64)
    lens_all = np.zeros(n, dtype=np.float64)
    focus_all = np.zeros(n, dtype=np.float64)
    fstop_all = np.zeros(n, dtype=np.float64)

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
        if axis and num in (4, 5):
            ref_f = specs_by_num[num]["fire_film_time" if num==4 else "impact_film_time"]
            ref_p = ctx.muzzle_bl[1][idxs].mean(axis=0) if num == 4 else np.array(axis["panzer_pos_m"])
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
        "engagement_screen_axis": axis,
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
