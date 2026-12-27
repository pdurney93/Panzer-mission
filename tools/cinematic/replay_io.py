"""Shared pure-Python/NumPy reader and geometry helpers for the replay package.

Used by cinematographer.py and render_audio.py (no Blender or browser required)
and by Blender-side builder modules inside Blender's bundled Python.

Coordinate conventions:
- Manifest `C` maps Three.js scene-unit homogeneous coordinates (x, y_up, z) to
  Blender metres (X, Y, Z_up) relative to originScene (West bridge centre).
- Manifest `B4` maps Three.js local axes (x, y_up, z) to Blender local axes (x, -z, y).
- Browser-exported 16-element matrices in anim_pivots.bin are column-major Three
  `Matrix4.elements`, so reshape((4,4)).T yields standard row-major matrices.
"""
from pathlib import Path
import gzip
import json
import numpy as np


class ReplayPackage:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.manifest = json.loads((self.path / "manifest.json").read_text(encoding="utf-8"))
        self.geom_buf = gzip.decompress((self.path / self.manifest["geometryFile"]).read_bytes())
        anim_raw = gzip.decompress((self.path / self.manifest["animPivotsFile"]).read_bytes())
        n_frames = int(self.manifest["nFrames"])
        self.anim = np.frombuffer(anim_raw, dtype="<f4").reshape(n_frames, -1, 16)
        with np.load(self.path / self.manifest["tracksFile"]) as npz:
            self.tracks = {k: npz[k] for k in npz.files}
        self.C = np.asarray(self.manifest["coordinateSystem"]["C"], dtype=np.float64)
        self.B4 = np.asarray(self.manifest["coordinateSystem"]["B4"], dtype=np.float64)
        self.B4_inv = np.linalg.inv(self.B4)
        self.wm = float(self.manifest["worldMetre"])
        self.origin = np.asarray(self.manifest["originScene"], dtype=np.float64)

        # Flat pivot lookup per unit id and label/slot.
        self.unit_pivot_flat = {}  # (uid, slot) -> flat index
        self.unit_base_pivots = {}  # uid -> list of (flat, slot, parent_flat)
        for row in self.manifest["pivotLayout"]:
            self.unit_pivot_flat[(int(row["unitId"]), int(row["slot"]))] = int(row["flatIndex"])

        self.units_by_id = {int(u["id"]): u for u in self.manifest["units"]}
        self.labels_by_unit_slot = {}
        for u in self.manifest["units"]:
            uid = int(u["id"])
            tmpl = self.manifest["templates"][u["archetype"]]
            slots = {}
            for s in range(len(tmpl["pivots"])):
                flat = self.unit_pivot_flat[(uid, s)]
                ps = int(tmpl["pivots"][s]["parentSlot"])
                parent_flat = self.unit_pivot_flat[(uid, ps)] if ps >= 0 else -1
                slots[s] = (flat, ps, parent_flat, tmpl["pivots"][s]["label"])
            self.labels_by_unit_slot[uid] = slots

        # Verify topological ordering (parent slot always appears before child slot).
        self.ordered_unit_slots = {}
        for uid, slots in self.labels_by_unit_slot.items():
            order = sorted(slots.keys(), key=self._topo_key(slots))
            self.ordered_unit_slots[uid] = order

        self._world_cache = None

    @staticmethod
    def _topo_key(slots: dict):
        # Slots were constructed parent-before-child; sort by depth from root for safety.
        def depth(s: int) -> int:
            d = 0
            cur = s
            while slots[cur][1] >= 0 and d < 100:
                d += 1
                cur = slots[cur][1]
            return d

        def key_fn(s: int) -> tuple:
            return (depth(s), s)

        return key_fn

    def mesh_array(self, desc: dict | None) -> np.ndarray | None:
        if desc is None:
            return None
        dt = np.dtype(desc["dtype"]).newbyteorder("<")
        arr = np.frombuffer(self.geom_buf, dtype=dt, count=int(desc["count"]), offset=int(desc["offset"]))
        return arr.reshape(tuple(desc["shape"]))

    def three_scene_to_bl(self, xyz: np.ndarray) -> np.ndarray:
        """Convert Three scene-unit coordinates (..., 3) to Blender metres."""
        a = np.asarray(xyz, dtype=np.float64)
        x = (a[..., 0] - self.origin[0]) / self.wm
        y = -(a[..., 2] - self.origin[2]) / self.wm
        z = (a[..., 1] - self.origin[1]) / self.wm
        return np.stack([x, y, z], axis=-1)

    def world_pivot_matrices(self) -> np.ndarray:
        """Compute exact Blender world 4x4 matrices for every flat pivot at every frame.

        Shape: (n_frames, total_flat_pivots, 4, 4). Pure linear algebra from the
        browser-exported local matrices; no Blender evaluation required.
        """
        if self._world_cache is not None:
            return self._world_cache
        n_frames = self.anim.shape[0]
        total = self.anim.shape[1]
        out = np.zeros((n_frames, total, 4, 4), dtype=np.float64)
        anim_m = self.anim.astype(np.float64).reshape(n_frames, total, 4, 4).transpose(0, 1, 3, 2)  # row-major math M
        for uid in sorted(self.labels_by_unit_slot.keys()):
            slots = self.labels_by_unit_slot[uid]
            for s in self.ordered_unit_slots[uid]:
                flat, ps, parent_flat, _label = slots[s]
                m_three = anim_m[:, flat]  # local to parent selected pivot (or world for root)
                if ps < 0 or parent_flat < 0:
                    # Root pivot: m_three is world Three matrix; convert to Blender metres:
                    out[:, flat] = (self.C @ m_three) @ self.B4_inv
                else:
                    m_basis = (self.B4 @ m_three) @ self.B4_inv
                    out[:, flat] = np.matmul(out[:, parent_flat], m_basis)
        self._world_cache = out
        return out

    def pivot_flat(self, uid: int, label: str) -> int:
        for s, (_f, _ps, _pf, lbl) in self.labels_by_unit_slot[uid].items():
            if lbl == label:
                return self.unit_pivot_flat[(uid, s)]
        raise KeyError(f"Unit {uid} has no pivot labelled {label}")

    def verify_self_consistency(self) -> dict:
        """Cross-check matrix chain against independent browser rootPos/muzzle samples."""
        wm = self.world_pivot_matrices()
        ids = [int(x) for x in self.tracks["unit_ids"]]
        root_err = 0.0
        muzzle_err = 0.0
        for col, uid in enumerate(ids):
            rf = self.pivot_flat(uid, "root")
            r_expected = self.three_scene_to_bl(self.tracks["root_pos"][:, col])
            r_got = wm[:, rf, :3, 3]
            root_err = max(root_err, float(np.max(np.abs(r_expected - r_got))))
            # Only compare frames where muzzle sample is finite and unit visible.
            mp = self.tracks["muzzle_pos"][:, col]
            finite = np.isfinite(mp[:, 0])
            try:
                mf = self.pivot_flat(uid, "muzzle")
            except KeyError:
                continue
            if np.any(finite):
                m_expected = self.three_scene_to_bl(mp[finite])
                m_got = wm[finite, mf, :3, 3]
                muzzle_err = max(muzzle_err, float(np.max(np.abs(m_expected - m_got))))
        return {
            "rootPosMaxAbsErrorMetres": root_err,
            "muzzlePosMaxAbsErrorMetres": muzzle_err,
            "pass": root_err < 1e-3 and muzzle_err < 1e-3,
        }


class GroundGrid:
    """Bilinear lookup over exported height, travel-surface and road-mask grids."""

    def __init__(self, pkg: ReplayPackage) -> None:
        self.pkg = pkg
        m = pkg.manifest
        g = m["grid"]
        self.n = int(g["n"])
        self.gx0, self.gz0, self.gx1, self.gz1 = float(g["gx0"]), float(g["gz0"]), float(g["gx1"]), float(g["gz1"])
        self.h_soil = pkg.mesh_array(g["heights"]).astype(np.float64)
        self.h_travel = pkg.mesh_array(g["travel"]).astype(np.float64)
        self.road = pkg.mesh_array(g["road"]).astype(np.float64)
        self.rut = pkg.mesh_array(g["rut"]).astype(np.float64)

    def _scene_frac(self, x_b: float, y_b: float) -> tuple:
        wm, ox, oz = self.pkg.wm, self.pkg.origin[0], self.pkg.origin[2]
        xs = x_b * wm + ox
        zs = -y_b * wm + oz
        u = (xs - self.gx0) / (self.gx1 - self.gx0) * (self.n - 1)
        v = (zs - self.gz0) / (self.gz1 - self.gz0) * (self.n - 1)
        return u, v

    def _bilinear(self, grid: np.ndarray, u: float, v: float) -> float:
        u = float(np.clip(u, 0.0, self.n - 1.001))
        v = float(np.clip(v, 0.0, self.n - 1.001))
        i, j = int(u), int(v)
        du, dv = u - i, v - j
        return float(
            (1 - du) * (1 - dv) * grid[j, i]
            + du * (1 - dv) * grid[j, i + 1]
            + (1 - du) * dv * grid[j + 1, i]
            + du * dv * grid[j + 1, i + 1]
        )

    def scene_z_to_bl(self, y_scene: float) -> float:
        return (y_scene - self.pkg.origin[1]) / self.pkg.wm

    def soil_z(self, x_b: float, y_b: float) -> float:
        u, v = self._scene_frac(x_b, y_b)
        return self.scene_z_to_bl(self._bilinear(self.h_soil, u, v))

    def travel_z(self, x_b: float, y_b: float) -> float:
        u, v = self._scene_frac(x_b, y_b)
        return self.scene_z_to_bl(self._bilinear(self.h_travel, u, v))

    def road_value(self, x_b: float, y_b: float) -> float:
        u, v = self._scene_frac(x_b, y_b)
        return self._bilinear(self.road, u, v)

    def water_surface_z(self) -> float:
        # River water plane sits at scene y = 0.11 (field/renderer.js water geometry).
        return self.scene_z_to_bl(0.11)


def lot_bounds_bl(pkg: ReplayPackage, lot: dict) -> dict:
    """Approximate oriented footprint and height of a village lot in Blender metres."""
    wm, ox, oz = pkg.wm, pkg.origin[0], pkg.origin[2]
    x_b = (lot["x"] - ox) / wm
    y_b = -(lot["z"] - oz) / wm
    # structures.js local dims: kind 0 [0.584,0.274,0.381], kind 1 [0.492,0.473,0.37], kind 2 [0.583,0.278,0.414]
    dims = [(0.584, 0.44, 0.381), (0.492, 0.61, 0.37), (0.583, 0.50, 0.414)][int(lot["kind"])]
    s = float(lot.get("s", 1.0))
    hx = dims[0] * 0.5 * s / wm + 0.4
    hy = dims[2] * 0.5 * s / wm + 0.4
    hz = dims[1] * s / wm
    # Three local +Z is house front and lot rot is angle - side*pi/2 around Three Y.
    # Convert Three Y rotation `rot` to heading in Blender XY: forward (0,-1,0) rotated by yaw (rot).
    # In Three world, local +Z maps to (sin(rot), 0, cos(rot)) -> Blender (sin(rot), -cos(rot)).
    yaw_bl = float(lot["rot"])
    fwd_x, fwd_y = np.sin(yaw_bl), -np.cos(yaw_bl)
    return {
        "cx": x_b, "cy": y_b, "hx": hx, "hy": hy, "hz": hz,
        "z0": pkg_z0(pkg, lot), "fwd": (fwd_x, fwd_y), "yaw": yaw_bl,
    }


def pkg_z0(pkg: ReplayPackage, lot: dict) -> float:
    return (float(lot["y"]) - pkg.origin[1]) / pkg.wm


def segment_intersects_lot(p0, p1, b: dict, height_pad: float = 0.0) -> bool:
    """2D oriented-box test on XY (with height slab check)."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = float(np.hypot(dx, dy))
    if length < 1e-6:
        return False
    ux, uy = dx / length, dy / length
    fx, fy = b["fwd"]  # local +Z in Blender XY
    # Local right vector: rotate fwd by +90 deg in XY -> (fy? derive from Three)
    # In Blender, local axes of a yaw-rotated frame: local forward = fwd, local X (right) = (-fy, fx)?
    # Use cross with Z: right = fwd x Z -> (fy*1? cross((fx,fy,0),(0,0,1)) = (fy, -fx, 0)).
    rx, ry = fy, -fx
    # Slab test along segment parameter t in [0, length]
    tmin, tmax = 0.0, length
    for centre_c, dir_c, half in (
        ((p0[0] - b["cx"]) * fx + (p0[1] - b["cy"]) * fy, ux * fx + uy * fy, b["hy"]),
        ((p0[0] - b["cx"]) * rx + (p0[1] - b["cy"]) * ry, ux * rx + uy * ry, b["hx"]),
    ):
        if abs(dir_c) < 1e-9:
            if abs(centre_c) > half:
                return False
        else:
            ta = (-half - centre_c) / dir_c
            tb = (half - centre_c) / dir_c
            lo, hi = min(ta, tb), max(ta, tb)
            tmin = max(tmin, lo)
            tmax = min(tmax, hi)
            if tmin > tmax:
                return False
    # Also check Z overlap conservatively along interval (approx via midpoint)
    tm = 0.5 * (tmin + tmax)
    zm = p0[2] + (p1[2] - p0[2]) * (tm / length)
    ztop = b["z0"] + b["hz"] + height_pad
    return zm <= ztop and max(p0[2], p1[2]) >= b["z0"] - 1.0


def building_tree_instances_bl(pkg: ReplayPackage) -> dict:
    """Extract tree/shrub/foliage positions in Blender metres for placement & occlusion checks."""
    out = {"trees": [], "shrubs": [], "rocks": []}
    for grp in pkg.manifest["instancedGroups"]:
        mats = pkg.mesh_array(grp["matrices"]).reshape(int(grp["count"]), 16)
        maps = [p["info"]["map"] for p in grp["parts"]]
        if not {"bough.webp", "needles.webp"}.intersection(maps):
            continue
        height = max(bounds[4] - bounds[1] for bounds in grp["bboxes"])
        key = "trees" if height > .8 or "needles.webp" in maps else "shrubs"
        for row in mats:
            m = row.reshape(4, 4).T  # Three local instance matrix
            p = m[:3, 3]  # instance translation in scene coords (assuming identity batchMatrix)
            bm = np.asarray(grp["batchMatrix"], dtype=np.float64).reshape(4, 4).T
            pw = bm @ np.array([p[0], p[1], p[2], 1.0])
            xyz = pkg.three_scene_to_bl(np.array([pw[0], pw[1], pw[2]]))
            scale = float(np.hypot(m[0, 0], m[1, 0]))
            out[key].append((float(xyz[0]), float(xyz[1]), float(xyz[2]), scale))
    return out


def shoe_poses(track, samples, metre):
    """Reconstruct joint positions from the game's arc-length table in local Blender axes."""
    count = track["count"]
    arc, z_path, y_path = np.asarray(track["path"]).T
    road = np.asarray(track["road"])
    phase = np.arange(count+1) * track["pitch"]
    for side in range(2):
        joints = (phase[None, :] - samples[:, side, 0, None]) % arc[-1]
        z = np.interp(joints, arc, z_path)
        y = np.interp(joints, arc, y_path)
        low = np.clip(np.searchsorted(road, z) - 1, 0, len(road)-2)
        f = np.clip((z-road[low])/(road[low+1]-road[low]), 0, 1)
        flex = samples[:, side, 1:]
        y += (np.take_along_axis(flex, low, axis=1)*(1-f)
              + np.take_along_axis(flex, low+1, axis=1)*f) * np.maximum(0, 1-y/.35)
        angle = -np.arctan2(np.diff(y, axis=1), np.diff(z, axis=1))
        x = (2*side-1)*track["offset"]
        for i in range(count):
            loc = np.empty((len(samples),3))
            loc[:, 0] = x*metre
            loc[:, 1] = -track["rear"]-(z[:,i]+z[:,i+1])*.5*metre
            loc[:, 2] = (y[:,i]+y[:,i+1])*.5*metre
            half = np.unwrap(angle[:,i])*.5
            quat = np.zeros((len(samples),4))
            quat[:, 0], quat[:, 1] = np.cos(half), np.sin(half)
            yield loc, quat
