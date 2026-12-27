"""Blender geometry, instancing and unit-rig construction from the replay package.

Runs inside Blender 4.2+ Python. Imports bpy and mathutils only (plus NumPy).
All positions entering mesh data are converted from Three.js scene-unit local
coordinates to Blender local axes via B4 rotation: (x, y, z)_three -> (x, -z, y)_blender.
World placement uses exact 4x4 matrices from the browser (see replay_io.py).
"""
from pathlib import Path
import math
import numpy as np
import bpy
from mathutils import Matrix, Vector, Quaternion

from replay_io import ReplayPackage
import blender_materials as M


def swizzle_vec3(a: np.ndarray) -> np.ndarray:
    """Map Three local vector array (...,3) (x, y_up, z) to Blender (x, -z, y_up)."""
    a = np.asarray(a, dtype=np.float64)
    return np.stack([a[..., 0], -a[..., 2], a[..., 1]], axis=-1)


def mat4_three_to_bl_three_world(m_three: np.ndarray, pkg: ReplayPackage) -> np.ndarray:
    """Convert homogeneous matrix mapping Three-local -> Three-world into Blender local -> Blender world metres."""
    return pkg.C @ m_three @ pkg.B4_inv


def decompose_trs_vectorized(Ms: np.ndarray) -> tuple:
    """Batched decomposition of (N,4,4) matrices assumed pure TRS (R*S + T, det>0).

    Returns (loc (N,3), quat_wxyz (N,4), scale (N,3)).
    """
    Ms = np.asarray(Ms, dtype=np.float64)
    n = Ms.shape[0]
    loc = Ms[:, :3, 3].copy()
    A = Ms[:, :3, :3]
    sx = np.linalg.norm(A[:, :, 0], axis=1)
    sy = np.linalg.norm(A[:, :, 1], axis=1)
    sz = np.linalg.norm(A[:, :, 2], axis=1)
    scale = np.stack([sx, sy, sz], axis=1)
    scale = np.where(np.abs(scale) < 1e-12, 1e-12, scale)
    R = A / scale[:, None, :]
    # Fix negative determinant if present:
    det = (
        R[:, 0, 0] * (R[:, 1, 1] * R[:, 2, 2] - R[:, 1, 2] * R[:, 2, 1])
        - R[:, 0, 1] * (R[:, 1, 0] * R[:, 2, 2] - R[:, 1, 2] * R[:, 2, 0])
        + R[:, 0, 2] * (R[:, 1, 0] * R[:, 2, 1] - R[:, 1, 1] * R[:, 2, 0])
    )
    neg = det < 0
    if np.any(neg):
        scale[neg, 0] *= -1.0
        R[neg] = A[neg] / scale[neg][:, None, :]

    # Shepperd's method (vectorised) -> quaternion (x, y, z, w)
    q = np.zeros((n, 4), dtype=np.float64)
    m00, m10, m20 = R[:, 0, 0], R[:, 1, 0], R[:, 2, 0]
    m01, m11, m21 = R[:, 0, 1], R[:, 1, 1], R[:, 2, 1]
    m02, m12, m22 = R[:, 0, 2], R[:, 1, 2], R[:, 2, 2]
    tr = m00 + m11 + m22

    # Branch 1: trace > 0
    b1 = tr > 0.0
    s = np.sqrt(np.maximum(tr[b1] + 1.0, 1e-12)) * 2.0
    q[b1, 3] = 0.25 * s
    q[b1, 0] = (m21[b1] - m12[b1]) / s
    q[b1, 1] = (m02[b1] - m20[b1]) / s
    q[b1, 2] = (m10[b1] - m01[b1]) / s

    # Branch 2: m00 largest
    b2 = (~b1) & (m00 > m11) & (m00 > m22)
    s = np.sqrt(np.maximum(1.0 + m00[b2] - m11[b2] - m22[b2], 1e-12)) * 2.0
    q[b2, 3] = (m21[b2] - m12[b2]) / s
    q[b2, 0] = 0.25 * s
    q[b2, 1] = (m01[b2] + m10[b2]) / s
    q[b2, 2] = (m02[b2] + m20[b2]) / s

    # Branch 3: m11 largest
    b3 = (~b1) & (~b2) & (m11 > m22)
    s = np.sqrt(np.maximum(1.0 + m11[b3] - m00[b3] - m22[b3], 1e-12)) * 2.0
    q[b3, 3] = (m02[b3] - m20[b3]) / s
    q[b3, 0] = (m01[b3] + m10[b3]) / s
    q[b3, 1] = 0.25 * s
    q[b3, 2] = (m12[b3] + m21[b3]) / s

    # Branch 4: m22 largest
    b4 = (~b1) & (~b2) & (~b3)
    s = np.sqrt(np.maximum(1.0 + m22[b4] - m00[b4] - m11[b4], 1e-12)) * 2.0
    q[b4, 3] = (m10[b4] - m01[b4]) / s
    q[b4, 0] = (m02[b4] + m20[b4]) / s
    q[b4, 1] = (m12[b4] + m21[b4]) / s
    q[b4, 2] = 0.25 * s

    norm = np.linalg.norm(q, axis=1, keepdims=True)
    q = q / np.maximum(norm, 1e-12)
    # Convert (x,y,z,w) -> (w,x,y,z) for Blender
    quat_wxyz = np.stack([q[:, 3], q[:, 0], q[:, 1], q[:, 2]], axis=1)
    # Hemisphere continuity along frame axis:
    if n > 1:
        for i in range(1, n):
            if float(np.dot(quat_wxyz[i], quat_wxyz[i - 1])) < 0.0:
                quat_wxyz[i] = -quat_wxyz[i]
    return loc, quat_wxyz, scale


class FCurveWriter:
    """Fast direct F-curve builder using foreach_set (no keyframe_insert overhead)."""

    def __init__(self, id_block):
        if id_block.animation_data is None:
            id_block.animation_data_create()
        action = id_block.animation_data.action
        if action is None:
            action = bpy.data.actions.new(f"{id_block.name}_Action")
            id_block.animation_data.action = action
        self.action = action
        self.cache = {}

    def write(self, data_path: str, index: int, frames: np.ndarray, values: np.ndarray, interp: int = 1):
        """interp: 1 = LINEAR, 0 = CONSTANT (stepped, for hide_render)."""
        frames = np.asarray(frames, dtype=np.float64)
        values = np.asarray(values, dtype=np.float64)
        n = len(frames)
        if n == 0:
            return
        key = (data_path, index)
        fc = self.cache.get(key)
        if fc is None:
            fc = self.action.fcurves.new(data_path, index=index)
            self.cache[key] = fc
        n_old = len(fc.keyframe_points)
        co = np.empty(2 * (n_old + n), dtype=np.float32)
        if n_old > 0:
            fc.keyframe_points.foreach_get("co", co[:2 * n_old])
        co[2 * n_old::2] = frames
        co[2 * n_old + 1::2] = values
        fc.keyframe_points.add(n)
        fc.keyframe_points.foreach_set("co", co)
        interp_arr = np.full(n_old + n, int(interp), dtype=np.int32)
        fc.keyframe_points.foreach_set("interpolation", interp_arr)
        fc.update()


_WRITER_CACHE: dict = {}


def object_fcurve_writer(obj) -> FCurveWriter:
    key = obj.as_pointer()
    w = _WRITER_CACHE.get(key)
    if w is None:
        w = FCurveWriter(obj)
        _WRITER_CACHE[key] = w
    return w


def keyframe_object_transforms(obj, frames: np.ndarray, loc=None, quat=None, scale=None, hide_render=None):
    w = object_fcurve_writer(obj)
    f = np.asarray(frames, dtype=np.float64)
    if loc is not None:
        for i, ch in enumerate(("x", "y", "z")):
            w.write("location", i, f, loc[:, i])
    if quat is not None:
        for i in range(4):
            w.write("rotation_quaternion", i, f, quat[:, i])
    if scale is not None:
        for i in range(3):
            w.write("scale", i, f, scale[:, i])
    if hide_render is not None:
        w.write("hide_render", 0, f, np.asarray(hide_render, dtype=np.float64), interp=0)


def build_mesh_from_desc(pkg: ReplayPackage, md: dict, name: str, include_uv: bool = True, custom_normals: bool = True):
    """Build a bpy.types.Mesh with vertices in Blender local axes (from Three local)."""
    pos = pkg.mesh_array(md["pos"]).astype(np.float32)
    idx = pkg.mesh_array(md["idx"]).astype(np.int32).ravel()
    n_v = pos.shape[0]
    m_i = idx.shape[0]
    if m_i % 3 != 0:
        raise ValueError(f"{name}: index count {m_i} not divisible by 3")
    pos_bl = swizzle_vec3(pos).astype(np.float32)

    me = bpy.data.meshes.new(name)
    me.vertices.add(n_v)
    me.vertices.foreach_set("co", pos_bl.ravel())
    me.loops.add(m_i)
    me.loops.foreach_set("vertex_index", idx)
    n_tri = m_i // 3
    me.polygons.add(n_tri)
    loop_starts = np.arange(0, m_i, 3, dtype=np.int32)
    me.polygons.foreach_set("loop_start", loop_starts)
    me.polygons.foreach_set("loop_total", np.full(n_tri, 3, dtype=np.int32))

    # Validate topology and build caches BEFORE custom attributes/normals.
    # me.validate() may drop degenerate triangles, so loop-domain arrays must be
    # indexed by actual loop vertex indices afterwards.
    me.validate()
    me.update()
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))

    n_loops_actual = len(me.loops)
    loop_vi = np.empty(n_loops_actual, dtype=np.int32)
    me.loops.foreach_get("vertex_index", loop_vi)

    # Compute normal array first but apply custom split normals AFTER all attributes and final update(),
    # because me.update() after normals_split_custom_set_from_vertices can overwrite custom normals.
    nor_bl = None
    if custom_normals and md.get("nor") is not None:
        nor = pkg.mesh_array(md["nor"])
        if nor is not None and nor.shape == pos.shape and len(nor) == n_v:
            nor_bl = swizzle_vec3(nor).astype(np.float32)
            norm_len = np.linalg.norm(nor_bl, axis=1, keepdims=True)
            bad = (norm_len[:, 0] < 1e-8) | ~np.isfinite(norm_len[:, 0])
            nor_bl = nor_bl / np.maximum(norm_len, 1e-8)
            nor_bl[bad] = np.array([0.0, 0.0, 1.0], dtype=np.float32)

    if include_uv and md.get("uv") is not None:
        uv = pkg.mesh_array(md["uv"])
        if uv is not None and uv.shape[0] == n_v:
            uvl = me.uv_layers.new(name="UVMap")
            uv_loop = uv[loop_vi]
            uvl.data.foreach_set("uv", uv_loop.astype(np.float32).ravel())

    # Colour attributes on CORNER domain (exact per-face baked vertex colours / patina / cover):
    def write_color_attr(attr_name, arr):
        if arr is None or arr.shape[0] != n_v:
            return
        a = me.color_attributes.new(name=attr_name, type="FLOAT_COLOR", domain="CORNER")
        rgba = np.ones((n_loops_actual, 4), dtype=np.float32)
        rgba[:, :3] = arr[loop_vi]
        a.data.foreach_set("color", rgba.ravel())

    write_color_attr("Col", pkg.mesh_array(md["col"]))
    write_color_attr("patina", pkg.mesh_array(md["pat"]))
    write_color_attr("cover", pkg.mesh_array(md["cov"]))

    me.update()
    if nor_bl is not None:
        me.normals_split_custom_set_from_vertices(nor_bl)
    return me


def make_material_for_info(info: dict, pkg: ReplayPackage, unit_scale: float = 4.0, mat_cache: dict | None = None):
    """Choose an appropriate material builder for an exported Three material descriptor."""
    key = info.get("matKey", repr(sorted(info.items())))
    ck = (round(unit_scale, 4), key)
    if mat_cache is not None and ck in mat_cache:
        return mat_cache[ck]

    fmap = info.get("map") or ""
    alpha_test = float(info.get("alphaTest") or 0.0)
    field_dir = Path(__file__).resolve().parents[2] / "field"

    # Foliage cards by map name:
    foliage_maps = {
        "bough.webp": ((0.82, 0.88, 0.76), 0.78, 0.32),
        "needles.webp": ((0.72, 0.80, 0.68), 0.8, 0.28),
        "sward.webp": ((0.78, 0.84, 0.62), 0.78, 0.32),
        "fern.webp": ((0.72, 0.82, 0.58), 0.8, 0.32),
    }
    if fmap in foliage_maps:
        tint, sat, trans = foliage_maps[fmap]
        p = field_dir / fmap
        thresh = alpha_test if alpha_test > 0.01 else 0.4
        mat = M.build_foliage_material(p, tint=tint, sat=sat, thresh=thresh, translucency=trans)
    elif info.get("hasPatina") and info.get("vertexColors"):
        mat, _char = M.build_armour_material(f"IFC_Armour_{hashlib_digest_short(key)}", axis=True)
    elif info.get("map"):
        mat = M.build_structure_part_material(info, unit_scale=unit_scale)
    else:
        mat = M.build_procedural_unit_material(info)
        # Procedural unit parts are in modelling units (0.25/m) or scene units; use neutral box scale:
        mat.name = f"IFC_Part_{hashlib_digest_short(key)}"

    if mat_cache is not None:
        mat_cache[ck] = mat
    return mat


def hashlib_digest_short(s: str) -> str:
    import hashlib
    return hashlib.sha256(s.encode()).hexdigest()[:12]


def add_char_darkening(mat, char_value: float = 0.0):
    """Insert a charring multiply node before the Principled BSDF Base Color input.

    Returns the Value node so its default_value can be driven by F-curves per unit.
    """
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        return None
    val = nt.nodes.new("ShaderNodeValue")
    val.name = "CharAmount"
    val.label = "CharAmount"
    val.outputs[0].default_value = char_value
    link = bsdf.inputs["Base Color"].links[0] if bsdf.inputs["Base Color"].links else None
    if link is None:
        return val
    src = link.from_socket
    nt.links.remove(link)
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    nt.links.new(src, mix.inputs[6])
    # Burn multiplier colour = (1 - 0.88*char) per channel via Map Range on Value:
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.0
    mr.inputs["From Max"].default_value = 1.0
    mr.inputs["To Min"].default_value = 1.0
    mr.inputs["To Max"].default_value = 0.08
    nt.links.new(val.outputs[0], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    return val
