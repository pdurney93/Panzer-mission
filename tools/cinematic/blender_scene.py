"""Master Cycles scene reconstruction from replay interchange package.

Runs inside Blender 4.2+ Python. Separates simulation (replay package) from
presentation (materials, lighting, atmosphere, cameras, VFX).

Placement math (verified to ~1e-14 m root consistency against browser world positions):
- Mesh vertex positions from exporter are in Three local units (pivot-local or instance-local
  or static-object-local). Convert to Blender local axes by (x, -z, y) via swizzle_vec3.
- Object world matrix for a Three matrix M_three mapping local -> Three world scene units:
      M_bl = C @ M_three @ B4_inv
  For parented unit pivot Empties, local matrix basis is:
      root:   L = C @ m_three @ B4_inv
      child:  L = B4 @ m_three @ B4_inv
  which satisfies L_parent @ L_child == W_bl_child by exact linear algebra.
"""
from pathlib import Path
import math
import numpy as np
import bpy
from mathutils import Matrix, Vector, Quaternion

from replay_io import ReplayPackage, GroundGrid
import blender_materials as M
from blender_assets import (
    FCurveWriter, swizzle_vec3, decompose_trs_vectorized, keyframe_object_transforms,
    object_fcurve_writer, hashlib_digest_short,
)
import blender_vfx as VFX
from vfx_model import PlumeEvaluator

ROOT_DIR = Path(__file__).resolve().parents[2]
FIELD_DIR = ROOT_DIR / "field"
ASSETS_DIR = ROOT_DIR / "cinematic" / "assets"


def new_collection(name: str, parent=None):
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def keyframe_bool_steps(w: FCurveWriter, data_path: str, index: int, frames_1based: np.ndarray, values_bool: np.ndarray):
    vals = np.asarray(values_bool, dtype=bool)
    f = np.asarray(frames_1based, dtype=np.float64)
    change = np.zeros(len(vals), dtype=bool)
    change[0] = True
    change[1:] = vals[1:] != vals[:-1]
    idx = np.where(change)[0]
    w.write(data_path, index, f[idx], vals[idx].astype(np.float64), interp=0)


def make_mesh_from_arrays(name, pos_bl, idx, nor_bl=None, uv=None, col=None, pat=None, cov=None, tint_rand=None, smooth: bool = True):
    pos_bl = np.asarray(pos_bl, dtype=np.float32)
    idx = np.asarray(idx, dtype=np.int32).ravel()
    n_v = pos_bl.shape[0]
    m_i = idx.shape[0]
    n_tri = m_i // 3
    me = bpy.data.meshes.new(name)
    me.vertices.add(n_v)
    me.vertices.foreach_set("co", pos_bl.ravel())
    me.loops.add(m_i)
    me.loops.foreach_set("vertex_index", idx)
    me.polygons.add(n_tri)
    me.polygons.foreach_set("loop_start", np.arange(0, m_i, 3, dtype=np.int32))
    me.polygons.foreach_set("loop_total", np.full(n_tri, 3, dtype=np.int32))
    me.validate()
    me.update()
    me.polygons.foreach_set("use_smooth", np.full(len(me.polygons), bool(smooth), dtype=bool))

    n_loops_actual = len(me.loops)
    loop_vi = np.empty(n_loops_actual, dtype=np.int32)
    me.loops.foreach_get("vertex_index", loop_vi)

    # NOTE: normals_split_custom_set_from_vertices must run AFTER all structural edits,
    # use_smooth changes and the final me.update(), otherwise Blender overwrites custom normals.
    if uv is not None and len(uv) == n_v:
        uvl = me.uv_layers.new(name="UVMap")
        uvl.data.foreach_set("uv", np.asarray(uv[loop_vi], dtype=np.float32).ravel())

    def add_color_attr(attr_name, arr):
        if arr is None or len(arr) != n_v:
            return
        a = me.color_attributes.new(name=attr_name, type="FLOAT_COLOR", domain="CORNER")
        rgba = np.ones((n_loops_actual, 4), dtype=np.float32)
        rgba[:, :3] = np.asarray(arr[loop_vi], dtype=np.float32)
        a.data.foreach_set("color", rgba.ravel())

    add_color_attr("Col", col)
    add_color_attr("patina", pat)
    add_color_attr("cover", cov)
    if tint_rand is not None and len(tint_rand) == n_v:
        a = me.attributes.new(name="tint_rand", type="FLOAT", domain="POINT")
        vals_full = np.asarray(tint_rand, dtype=np.float32)
        if len(me.vertices) == n_v:
            a.data.foreach_set("value", vals_full)
        else:
            # If validate removed unreferenced vertices, gather via vertex indices is unavailable here;
            # fall back to valid prefix-safe fill:
            a.data.foreach_set("value", vals_full[:len(me.vertices)])
    if nor_bl is not None and len(nor_bl) == n_v:
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
    me.update()
    if nor_bl is not None and len(nor_bl) == n_v:
        n_arr = np.asarray(nor_bl, dtype=np.float32)
        n_len = np.linalg.norm(n_arr, axis=1, keepdims=True)
        n_arr = n_arr / np.maximum(n_len, 1e-12)
        me.normals_split_custom_set_from_vertices(n_arr)
    return me


def swizzle_normals(nor):
    return swizzle_vec3(nor)


def merge_instances_into_meshes(pkg, md, mats_three, name_prefix: str, max_verts_per_obj: int = 120000, want_tint_rand: bool = False, upward_normals: bool = False):
    """Merge instanced prototypes into chunked mesh datablocks with exact world transforms.

    mats_three: (count, 4, 4) row-major Three matrices mapping prototype local -> Three world scene units.
    Returns list of (mesh_datablock, approx_centre_bl).
    """
    pos = pkg.mesh_array(md["pos"]).astype(np.float64)
    idx0 = pkg.mesh_array(md["idx"]).astype(np.int32).ravel()
    nor = pkg.mesh_array(md["nor"])
    uv = pkg.mesh_array(md["uv"])
    col = pkg.mesh_array(md["col"])
    nv = pos.shape[0]
    per_inst_matrices_bl = (pkg.C[None, :, :] @ mats_three @ pkg.B4_inv[None, :, :])

    # Local vertices/normals in Blender local axes:
    v_local_bl = swizzle_vec3(pos)
    n_local_bl = swizzle_normals(nor) if (nor is not None and nor.shape == pos.shape) else None

    chunk_n = max(1, min(len(mats_three), max_verts_per_obj // max(nv, 1)))
    out = []
    n_inst = len(mats_three)
    for start in range(0, n_inst, chunk_n):
        end = min(n_inst, start + chunk_n)
        M_chunk = per_inst_matrices_bl[start:end]  # (k, 4, 4)
        k = end - start
        A = M_chunk[:, :3, :3]
        t = M_chunk[:, :3, 3]
        # Guard singular (zero-scale) instance matrices defensively:
        det_a = np.linalg.det(A)
        sing = np.abs(det_a) < 1e-12
        if np.any(sing):
            A = A.copy()
            A[sing] = np.eye(3)

        v_w = np.einsum("v j, k i j -> k v i".replace(" ", ""), v_local_bl, A) + t[:, None, :]
        # Inverse-transpose normal matrix = A^{-T}; row vector n_world = n_local @ A^{-1}:
        A_inv = np.linalg.inv(A)
        if n_local_bl is not None and not upward_normals:
            n_w = np.einsum("v j, k j i -> k v i", n_local_bl, A_inv)
            n_w /= np.maximum(np.linalg.norm(n_w, axis=2, keepdims=True), 1e-12)
        elif upward_normals:
            n_w = np.zeros((k, nv, 3), dtype=np.float64)
            n_w[:, :, 2] = 1.0
        else:
            n_w = None

        v_flat = v_w.reshape(k * nv, 3)
        n_flat = n_w.reshape(k * nv, 3) if n_w is not None else None
        uv_flat = np.tile(uv, (k, 1)) if uv is not None and len(uv) == nv else None
        col_flat = np.tile(col, (k, 1)) if col is not None and len(col) == nv else None
        idx_flat = (idx0[None, :] + (np.arange(k, dtype=np.int32) * nv)[:, None]).ravel()

        # Deterministic per-instance brightness variation without Python hash:
        inst_idx = np.arange(start, end, dtype=np.float64)
        rnd = np.mod(np.sin(inst_idx * 12.9898 + 4.1414) * 43758.5453, 1.0)
        rnd = np.where(rnd < 0, rnd + 1.0, rnd)
        tr_flat = np.repeat(rnd, nv) if want_tint_rand else None

        me = make_mesh_from_arrays(f"{name_prefix}_{start}", v_flat, idx_flat, nor_bl=n_flat, uv=uv_flat, col=col_flat, tint_rand=tr_flat, smooth=(True if upward_normals else (n_flat is not None)))
        out.append(me)
    return out


def set_foliage_baked_rand(mat):
    # build_foliage_material(baked_rand=True) is built directly where used; helper kept for clarity.
    return mat


def build_statics_and_instances(pkg, cols):
    m = pkg.manifest
    wm = pkg.wm
    road_mask_png = pkg.path / m["roadMaskFile"]
    stats = {"static_meshes": 0, "merged_instance_objects": 0, "merged_verts_total": 0}

    mat_terrain = M.build_terrain_material(road_mask_png)
    mat_horizon = M.build_horizon_material()
    mat_water = M.build_water_material()

    for st in m["statics"]:
        me = M_build_single(pkg, st["mesh"], f"Static_{st['role']}")
        me.materials.append(mat_terrain if st["role"] == "terrain" else (mat_horizon if st["role"] == "horizon" else mat_water))
        obj = bpy.data.objects.new(f"Static_{st['role']}", me)
        wm_three = np.asarray(st["worldMatrix"], dtype=np.float64).reshape(4, 4).T
        m_bl = pkg.C @ wm_three @ pkg.B4_inv
        loc, quat, scale = decompose_trs_vectorized(m_bl[None, :, :])
        obj.location = loc[0]
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = quat[0]
        obj.scale = scale[0]
        target_col = cols["terrain"] if st["role"] != "horizon" else cols["backdrop"]
        target_col.objects.link(obj)
        if st["role"] == "horizon":
            # Keep horizon out of shadow casting onto battlefield (it surrounds it):
            try:
                obj.visible_shadow = False
            except Exception:
                pass
        stats["static_meshes"] += 1

    # Instanced groups:
    # Group roles by texture composition:
    foliage_role_names = {
        "fern.webp": "Ferns",
        "sward.webp": "Grass",
        "bough.webp": "Trees_Shrubs",
        "needles.webp": "Conifers",
        "bark_willow_diff.jpg": "Trees_Shrubs",
        "rock_moss_set_01.jpg": "Rocks",
        "old_stone_wall_02_diff.jpg": "Buildings",
    }
    mat_cache = {}
    for gi, grp in enumerate(m["instancedGroups"]):
        count = int(grp["count"])
        # undergrowth.js builds a dynamic camera-windowed blade patch with unexported instanceColor
        # hues and a camera-distance vertex-shader shrink; its static snapshot is unrepresentative.
        if count >= 5000 and len(grp["parts"]) == 1 and not grp["parts"][0]["info"].get("map"):
            nv_proto = pkg.mesh_array(grp["parts"][0]["mesh"]["pos"]).shape[0]
            if nv_proto == 60:
                stats["skipped_undergrowth_instances"] = stats.get("skipped_undergrowth_instances", 0) + count
                continue
        bm_three = np.asarray(grp["batchMatrix"], dtype=np.float64).reshape(4, 4).T
        raw_inst = pkg.mesh_array(grp["matrices"]).reshape(count, 16)
        inst_three = raw_inst.reshape(count, 4, 4).transpose(0, 2, 1)  # row-major math M_local
        mats_world_three = bm_three[None, :, :] @ inst_three
        # Remove zero-scale placeholder instances (common in pre-allocated instance buffers):
        col0_norm = np.linalg.norm(mats_world_three[:, :3, 0], axis=1)
        mats_world_three = mats_world_three[col0_norm > 1e-4]

        maps = [p["info"].get("map") or "" for p in grp["parts"]]
        col_name = "Props"
        for mname, role in foliage_role_names.items():
            if mname in maps:
                col_name = role
                break
        target_col = cols.get(col_name, cols["Props"])

        # Use Cycles-linked mesh instances for multi-part trees/shrubs/rocks/buildings so
        # geometry is stored once per prototype part and instanced by BVH (huge RAM & speed win).
        # Merge only low-poly grass/fern/understory cards to avoid tens of thousands of objects.
        use_linked = col_name not in ("Grass", "Ferns")
        part_meshes = []
        for pi, part in enumerate(grp["parts"]):
            info = part["info"]
            md = part["mesh"]
            fmap = info.get("map") or ""
            alpha_test = float(info.get("alphaTest") or 0.0)

            is_foliage = fmap in ("bough.webp", "needles.webp", "sward.webp", "fern.webp")
            if is_foliage:
                mkey = ("fol", fmap, round(alpha_test, 3), use_linked)
                if mkey not in mat_cache:
                    tints = {
                        "bough.webp": ((0.78, 0.86, 0.68), 0.85, 0.28),
                        "needles.webp": ((0.68, 0.78, 0.62), 0.85, 0.25),
                        "sward.webp": ((0.85, 0.92, 0.68), 0.85, 0.30),
                        "fern.webp": ((0.72, 0.86, 0.54), 0.85, 0.30),
                    }
                    tint, sat, trans = tints[fmap]
                    thresh = alpha_test if alpha_test > 0.01 else 0.4
                    mat = M.build_foliage_material(FIELD_DIR / fmap, tint=tint, sat=sat, thresh=thresh, translucency=trans, baked_rand=not use_linked)
                    mat_cache[mkey] = mat
                mat = mat_cache[mkey]
            else:
                mkey = ("part", info.get("matKey", str(pi)), round(1.0 / wm, 4))
                if mkey not in mat_cache:
                    mat_cache[mkey] = M.build_structure_part_material(info, unit_scale=1.0 / wm) if info.get("map") else M.build_procedural_unit_material(info)
                mat = mat_cache[mkey]

            if use_linked:
                fblend = 0.65 if fmap in ("bough.webp", "needles.webp") else (0.5 if fmap in ("sward.webp", "fern.webp") else 0.0)
                me = M_build_single(pkg, md, f"Proto_G{gi:02d}P{pi}", foliage_normal_blend=fblend)
                me.materials.append(mat)
                part_meshes.append(me)
            else:
                # Thin far/uniform sward slightly for RAM while keeping deterministic placement:
                inst_idx_arr = np.arange(len(mats_world_three), dtype=np.float64)
                rr = np.mod(np.sin(inst_idx_arr * 91.345 + gi * 17.7) * 47453.21, 1.0)
                rr = np.where(rr < 0, rr + 1.0, rr)
                keep_p = 0.62 if col_name == "Grass" else 0.75
                mats_sub = mats_world_three[rr < keep_p]
                part_meshes.append((md, mat, mats_sub))

        if use_linked:
            for ii in range(len(mats_world_three)):
                m_bl = pkg.C @ mats_world_three[ii] @ pkg.B4_inv
                for pi, me in enumerate(part_meshes):
                    obj = bpy.data.objects.new(f"Inst_G{gi:02d}_i{ii:04d}_p{pi}", me)
                    target_col.objects.link(obj)
                    obj.matrix_world = Matrix(m_bl.tolist())
                    stats["merged_instance_objects"] += 1
            stats["linked_instances"] = stats.get("linked_instances", 0) + len(mats_world_three)
        else:
            for pi, (md, mat, mats_sub) in enumerate(part_meshes):
                meshes = merge_instances_into_meshes(pkg, md, mats_sub, f"G{gi:02d}P{pi}", max_verts_per_obj=110000, want_tint_rand=True, upward_normals=True)
                for me in meshes:
                    me.materials.append(mat)
                    # Upward normals + smooth shading already set in make_mesh_from_arrays (do not touch use_smooth after custom normals).
                    obj = bpy.data.objects.new(f"{me.name}", me)
                    try:
                        obj.visible_shadow = False
                    except Exception:
                        pass
                    target_col.objects.link(obj)
                    stats["merged_instance_objects"] += 1
                    stats["merged_verts_total"] += len(me.vertices)
    return stats


def M_build_single(pkg, md, name, foliage_normal_blend: float = 0.0):
    from blender_assets import build_mesh_from_desc
    me = build_mesh_from_desc(pkg, md, name, include_uv=True, custom_normals=True)
    if foliage_normal_blend > 0.0 and md.get("nor"):
        nor = pkg.mesh_array(md["nor"])
        n_bl = swizzle_normals(nor).astype(np.float64)
        n_bl /= np.maximum(np.linalg.norm(n_bl, axis=1, keepdims=True), 1e-9)
        k = float(foliage_normal_blend)
        mix_n = (1.0 - k) * n_bl
        mix_n[:, 2] += k
        mix_n /= np.maximum(np.linalg.norm(mix_n, axis=1, keepdims=True), 1e-9)
        me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=bool))
        me.update()
        me.normals_split_custom_set_from_vertices(mix_n.astype(np.float32))
    return me


def build_units(pkg, cine_step_times, cols, col_units_map):
    m = pkg.manifest
    tracks = pkg.tracks
    n_frames = len(cine_step_times)
    frames_1based = np.arange(n_frames, dtype=np.float64) + 1.0
    anim_m = pkg.anim.reshape(n_frames, -1, 4, 4).transpose(0, 1, 3, 2)  # row-major local Three matrices
    W_bl = pkg.world_pivot_matrices()
    B4, B4_inv, C = pkg.B4, pkg.B4_inv, pkg.C

    unit_slot_objs = {}
    unit_mesh_objs = {}
    char_nodes_by_unit = {}
    unit_mat_caches = {}

    for u in m["units"]:
        uid = int(u["id"])
        arch = u["archetype"]
        tmpl = m["templates"][arch]
        col = int(np.where(tracks["unit_ids"] == uid)[0][0])
        u_col = new_collection(f"Unit_{uid:02d}_{u['shortName'].replace(' ', '_')[:18]}", cols["units"])

        slots = pkg.labels_by_unit_slot[uid]
        slot_objs = {}
        for s in pkg.ordered_unit_slots[uid]:
            flat, ps, _pf, lbl = slots[s]
            emp = bpy.data.objects.new(f"U{uid:02d}_S{s:02d}_{lbl}", None)
            emp.empty_display_type = "PLAIN_AXES"
            emp.empty_display_size = 0.25
            emp.rotation_mode = "QUATERNION"
            u_col.objects.link(emp)
            if ps >= 0 and ps in slot_objs:
                emp.parent = slot_objs[ps]
                m_local = anim_m[:, flat]
                L_bl = (B4 @ m_local) @ B4_inv
            else:
                m_local = anim_m[:, flat]
                L_bl = (C @ m_local) @ B4_inv
            loc, quat, scale = decompose_trs_vectorized(L_bl)
            keyframe_object_transforms(emp, frames_1based, loc=loc, quat=quat, scale=scale)
            slot_objs[s] = emp

        # Build meshes per pivot slot:
        unit_mat_cache = {}
        unit_mesh_objs[uid] = []
        char_sockets = []
        for p in tmpl["pivots"]:
            label = p["label"]
            # Find slot index for this label:
            s_idx = None
            for s_key, (_fl, _ps, _pf, lbl) in slots.items():
                if lbl == label:
                    s_idx = s_key
                    break
            if s_idx is None or s_idx not in slot_objs:
                continue
            parent_emp = slot_objs[s_idx]
            for gi, g in enumerate(p["groups"]):
                info = g["material"]
                # Merge meshes in this group that share matKey (they already share group):
                meshes_desc = g["meshes"]
                merged_parts = [pkg.mesh_array(md["pos"]) for md in meshes_desc]
                # Build one Blender mesh per mesh descriptor (avoids index re-offset mistakes):
                for mi, md in enumerate(meshes_desc):
                    me = M_build_single(pkg, md, f"U{uid:02d}_{label}_g{gi}_{mi}")
                    is_arm = bool(info.get("hasPatina")) and bool(info.get("vertexColors"))
                    if is_arm:
                        mkey = ("arm", uid)
                        if mkey not in unit_mat_cache:
                            mat, char_out = M.build_armour_material(f"IFC_Armour_U{uid:02d}_{hashlib_digest_short(info['matKey'])}", axis=(int(u["side"]) == 1), base_kind=arch)
                            unit_mat_cache[mkey] = mat
                            char_sockets.append(char_out)
                        mat = unit_mat_cache[mkey]
                    else:
                        mkey = ("part", uid, info.get("matKey", str(mi)))
                        if mkey not in unit_mat_cache:
                            if info.get("map") and info.get("map") != "canvas":
                                mat = M.build_structure_part_material(info, unit_scale=4.0)
                            else:
                                mat = M.build_procedural_unit_material(info)
                            char_node = M_char_darken(mat)
                            if char_node is not None:
                                char_sockets.append(char_node.outputs[0])
                            unit_mat_cache[mkey] = mat
                        mat = unit_mat_cache[mkey]
                    me.materials.append(mat)
                    obj = bpy.data.objects.new(f"U{uid:02d}_{label}_g{gi}_{mi}", me)
                    u_col.objects.link(obj)
                    obj.parent = parent_emp
                    obj.matrix_parent_inverse = Matrix.Identity(4)
                    obj.location = (0.0, 0.0, 0.0)
                    obj.rotation_mode = "QUATERNION"
                    obj.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
                    obj.scale = (1.0, 1.0, 1.0)
                    # Visibility from recorded replay root.visible (fog of war / wreck removal):
                    keyframe_bool_steps(object_fcurve_writer(obj), "hide_render", 0, frames_1based, tracks["visible"][:, col] == 0)
                    unit_mesh_objs[uid].append(obj)
        # Keyframe charring per unit on wreck transition:
        if char_sockets:
            wreck_arr = tracks["wreck"][:, col].astype(np.float64)
            # Smooth charring over 0.25 s film once wreck flag first turns on:
            char_val = np.zeros(n_frames, dtype=np.float64)
            running = 0.0
            for i in range(n_frames):
                if wreck_arr[i] > 0.5:
                    running = min(1.0, running + 0.08)
                else:
                    running = 0.0
                char_val[i] = running
            for sock in char_sockets:
                nt = sock.node.id_data
                w = FCurveWriter(nt)
                w.write(f'nodes["{sock.node.name}"].outputs[0].default_value', 0, frames_1based, char_val)

        unit_slot_objs[uid] = slot_objs
    col_units_map.update(unit_slot_objs)
    return {"unit_slot_objs": unit_slot_objs, "unit_mesh_objs": unit_mesh_objs}


def M_char_darken(mat):
    from blender_assets import add_char_darkening
    return add_char_darkening(mat)


def build_track_imprints(pkg, grid, cols):
    """Persistent wet track impressions revealed by cumulative distance travelled."""
    m = pkg.manifest
    tracks = pkg.tracks
    n_frames = len(tracks["film_time"])
    frames_1based = np.arange(n_frames, dtype=np.float64) + 1.0
    uids = [int(x) for x in tracks["unit_ids"]]
    out_stats = {}

    for u in m["units"]:
        if u.get("method") != "track":
            continue
        uid = int(u["id"])
        col = uids.index(uid)
        pos = tracks["root_pos"][:, col]  # scene coords (N, 3)
        vis = tracks["visible"][:, col] > 0
        pos_bl = pkg.three_scene_to_bl(pos)
        # Build ground polyline of positions sampled every frame where unit visible & on soil:
        # Remove stationary duplicates (< 0.25 m spacing):
        pts = []
        for i in range(n_frames):
            if not vis[i]:
                continue
            p = pos_bl[i]
            if not pts or float(np.linalg.norm(p[:2] - pts[-1][:2])) >= 0.35:
                z = grid.travel_z(p[0], p[1])
                pts.append(np.array([p[0], p[1], z]))
        if len(pts) < 3:
            continue
        poly = np.array(pts, dtype=np.float64)  # (P, 3)
        # Arc length along polyline:
        seg_len = np.linalg.norm(np.diff(poly[:, :2], axis=0), axis=1)
        s_poly = np.concatenate([[0.0], np.cumsum(seg_len)])

        # Vehicle arc parameter s_now(f) per frame = nearest polyline point arc length (monotone envelope):
        s_now = np.zeros(n_frames, dtype=np.float64)
        last_s = 0.0
        for i in range(n_frames):
            if not vis[i]:
                s_now[i] = last_s
                continue
            p = pos_bl[i]
            d2 = np.sum((poly[:, :2] - p[None, :2]) ** 2, axis=1)
            j_near = int(np.argmin(d2))
            s_val = float(s_poly[j_near])
            # Never jump backwards (track imprints persist along traversed path):
            if s_val < last_s and (last_s - s_val) < 3.0:
                s_val = last_s
            s_now[i] = max(last_s, s_val)
            last_s = s_now[i]

        # Track gauge & width by profile (profiles: [len, width, gunForward, ...]):
        prof = m["profiles"].get(u["archetype"])
        width_m = float(prof[1]) if prof else 2.7
        gauge_half = width_m * 0.34
        track_w = max(0.32, min(0.65, width_m * 0.15))

        mat, rev_sock = M.build_track_mark_material()
        mat.name = f"IFC_TrackMark_U{uid:02d}"
        w_nt = FCurveWriter(mat.node_tree)
        # Slight head start only when moving: reveal up to s_now:
        w_nt.write(f'nodes["{rev_sock.node.name}"].outputs[0].default_value', 0, frames_1based, s_now)

        for side_sign, side_label in ((1.0, "L"), (-1.0, "R")):
            # Offset polyline points perpendicular to local tangent:
            tang = np.zeros((len(poly), 2), dtype=np.float64)
            for k in range(len(poly)):
                a = poly[max(0, k - 1)]
                b = poly[min(len(poly) - 1, k + 1)]
                dx, dy = b[0] - a[0], b[1] - a[1]
                L = math.hypot(dx, dy)
                tang[k] = (dx / max(L, 1e-6), dy / max(L, 1e-6))
            norm_x = -tang[:, 1] * gauge_half * side_sign
            norm_y = tang[:, 0] * gauge_half * side_sign
            cx = poly[:, 0] + norm_x
            cy = poly[:, 1] + norm_y

            verts = []
            uvs = []
            faces = []
            half_w = track_w * 0.5
            for k in range(len(poly)):
                nx, ny = -tang[k, 1], tang[k, 0]
                z_l = grid.travel_z(cx[k] - nx * half_w, cy[k] - ny * half_w) + 0.03
                z_r = grid.travel_z(cx[k] + nx * half_w, cy[k] + ny * half_w) + 0.03
                verts.append([cx[k] - nx * half_w, cy[k] - ny * half_w, z_l])
                verts.append([cx[k] + nx * half_w, cy[k] + ny * half_w, z_r])
                uvs.append([0.0, s_poly[k]])
                uvs.append([1.0, s_poly[k]])
                if k < len(poly) - 1:
                    b = k * 2
                    faces.append((b, b + 1, b + 3, b + 2))
            me = bpy.data.meshes.new(f"TrackMark_U{uid:02d}_{side_label}")
            # Build quad polygons:
            v_arr = np.array(verts, dtype=np.float32)
            me.vertices.add(len(v_arr))
            me.vertices.foreach_set("co", v_arr.ravel())
            loop_indices = []
            loop_starts = []
            loop_totals = []
            li = 0
            for f4 in faces:
                loop_starts.append(li)
                loop_totals.append(4)
                loop_indices.extend(f4)
                li += 4
            me.loops.add(len(loop_indices))
            me.loops.foreach_set("vertex_index", np.array(loop_indices, dtype=np.int32))
            me.polygons.add(len(faces))
            me.polygons.foreach_set("loop_start", np.array(loop_starts, dtype=np.int32))
            me.polygons.foreach_set("loop_total", np.array(loop_totals, dtype=np.int32))
            uvl = me.uv_layers.new(name="UVMap")
            uv_arr = np.array(uvs, dtype=np.float32)
            loop_uv = uv_arr[np.array(loop_indices, dtype=np.int32)]
            uvl.data.foreach_set("uv", loop_uv.ravel())
            me.update()
            me.materials.append(mat)
            obj = bpy.data.objects.new(f"TrackMark_U{uid:02d}_{side_label}", me)
            cols["decals"].objects.link(obj)
            # Hide decals when unit hidden? Keep persistent imprints once made (realistic); hide far off map anyway.
            out_stats[f"{uid}_{side_label}"] = round(float(s_poly[-1]), 2)
    return out_stats


def build_cameras(pkg, cine_dir, cols):
    cine_npz = np.load(cine_dir / "cinematography.npz")
    import json
    cine_json = json.loads((cine_dir / "cinematography.json").read_text(encoding="utf-8"))
    eye, quat, lens, focus, fstop = cine_npz["eye"], cine_npz["quat"], cine_npz["lens"], cine_npz["focus"], cine_npz["fstop"]

    cams = {}
    for s in cine_json["shots"]:
        f_start, f_end = int(s["frame_start"]), int(s["frame_end"])
        idx = np.arange(f_start - 1, f_end, dtype=np.int64)
        cd = bpy.data.cameras.new(f"Cam_{s['id']}")
        cd.sensor_width = 36.0
        cd.sensor_fit = "HORIZONTAL"
        cd.clip_start = 0.12
        cd.clip_end = 6000.0
        cd.lens = float(lens[idx[0]])
        # Keep depth of field on shallow/medium telephoto shots (1, 3, 4) where lens blur is visible;
        # deep wide shots (2, 5, 6) render without DOF to eliminate aperture-sampling variance.
        use_dof = int(s["number"]) in (1, 3, 4)
        cd.dof.use_dof = use_dof
        cd.dof.aperture_fstop = float(fstop[idx[0]])
        cd.dof.aperture_blades = 7
        cam_obj = bpy.data.objects.new(f"Cam_{s['id']}", cd)
        cols["cameras"].objects.link(cam_obj)
        cam_obj.rotation_mode = "QUATERNION"

        f_1 = idx.astype(np.float64) + 1.0
        keyframe_object_transforms(cam_obj, f_1, loc=eye[idx], quat=quat[idx])
        cw = FCurveWriter(cd)
        cw.write("lens", 0, f_1, lens[idx])
        if use_dof:
            cw.write("dof.focus_distance", 0, f_1, focus[idx])
            cw.write("dof.aperture_fstop", 0, f_1, fstop[idx])

        marker = bpy.context.scene.timeline_markers.new(s["id"], frame=f_start)
        marker.camera = cam_obj
        cams[int(s["number"])] = {"obj": cam_obj, "data": cd, "spec": s}
    return cams, cine_json, cine_npz


def build_flash_lights(pkg, cine_npz, cols):
    """Point lights for muzzle flashes, penetration bursts and burning wrecks (film-timed via step clock i)."""
    m = pkg.manifest
    step_t = pkg.tracks["step_time"]
    eye = cine_npz["eye"]
    frames_1 = np.arange(len(step_t), dtype=np.float64) + 1.0
    lights_created = 0

    def make_point(name, color, radius, energy_arr, pos_arr, frames_arr):
        nonlocal lights_created
        ld = bpy.data.lights.new(name, type="POINT")
        ld.color = color
        ld.shadow_soft_size = radius
        ld.use_custom_distance = False
        obj = bpy.data.objects.new(name, ld)
        cols["lights"].objects.link(obj)
        w_data = FCurveWriter(ld)
        w_data.write("energy", 0, frames_arr, energy_arr)
        w_obj = object_fcurve_writer(obj)
        for k, ch in enumerate(("x", "y", "z")):
            w_obj.write("location", k, frames_arr, pos_arr[:, k])
        # Zero light energy outside keyed active runs (FCurve default extrapolation holds endpoints,
        # so add explicit zero-energy keys one frame before first and one frame after last):
        f0 = float(frames_arr[0])
        f1 = float(frames_arr[-1])
        if f0 > 1:
            w_data.write("energy", 0, np.array([f0 - 1.0]), np.array([0.0]))
        if f1 + 1 <= float(pkg.manifest["nFrames"]):
            w_data.write("energy", 0, np.array([f1 + 1.0]), np.array([0.0]))
        lights_created += 1

    # Muzzle and impact flashes tied to recorded effects:
    for e in m["effects"]:
        if e["kind"] not in ("muzzle", "explosion"):
            continue
        if e["kind"] == "explosion" and e.get("outcome") == "miss":
            continue
        from_bl = pkg.three_scene_to_bl(np.asarray(e["from"], dtype=np.float64))
        to_bl = pkg.three_scene_to_bl(np.asarray(e["to"], dtype=np.float64))
        # Find frames where effect active and within 70 m of camera:
        i_eff = e["time"]
        end_eff = e["endTime"]
        mask = (step_t >= i_eff) & (step_t < min(end_eff, i_eff + 1.5)) & (np.linalg.norm(eye - from_bl[None, :], axis=1) < 70.0)
        idx = np.where(mask)[0]
        if len(idx) == 0:
            continue
        age_step = step_t[idx] - i_eff
        if e["kind"] == "muzzle":
            jet = np.clip(1.0 - age_step / 0.064, 0.0, 1.0)
            energy = 5500.0 * jet * jet * (0.19 if e.get("small") else 1.0)
            p_arr = np.repeat(from_bl[None, :], len(idx), axis=0) + (to_bl - from_bl)[None, :] * 0.08
            col = (1.0, 0.60, 0.26)
            radius = 0.22
        else:
            s = 0.96 if e.get("outcome") == "penetration" else 0.7
            burst = np.clip(1.0 - age_step / 0.139, 0.0, 1.0)
            energy = 14000.0 * s * burst * burst
            p_arr = np.repeat((from_bl + np.array([0.0, 0.0, 0.9]))[None, :], len(idx), axis=0)
            col = (1.0, 0.48, 0.16)
            radius = 0.45
        # Keep only contiguous runs in frame index:
        runs = []
        cur = [int(idx[0])]
        for j in idx[1:]:
            j = int(j)
            if j != cur[-1] + 1:
                runs.append(cur)
                cur = [j]
            else:
                cur.append(j)
        runs.append(cur)
        pos_lookup = {int(f_i): (p_arr[k], energy[k]) for k, f_i in enumerate(idx)}
        for ri, r_frames in enumerate(runs):
            fr = np.asarray(r_frames, dtype=np.float64) + 1.0
            pos_r = np.array([pos_lookup[f_i][0] for f_i in r_frames], dtype=np.float64)
            en_r = np.array([pos_lookup[f_i][1] for f_i in r_frames], dtype=np.float64)
            make_point(f"Flash_{e['index']}_{ri}", col, radius, en_r, pos_r, fr)

    # Burning wreck fire lights:
    uids = [int(x) for x in pkg.tracks["unit_ids"]]
    for u in m["units"]:
        uid = int(u["id"])
        if u.get("method") == "leg" or u.get("deathReviewTime") is None:
            continue
        col = uids.index(uid)
        wrk = pkg.tracks["wreck"][:, col] > 0
        root_bl = pkg.three_scene_to_bl(pkg.tracks["root_pos"][:, col])
        dist_cam = np.linalg.norm(eye - root_bl, axis=1)
        active = wrk & (dist_cam < 85.0) & (pkg.tracks["visible"][:, col] > 0)
        idx = np.where(active)[0]
        if len(idx) == 0:
            continue
        age_step = step_t[idx] - float(u["deathReviewTime"])
        flicker = 0.85 + 0.15 * np.sin(age_step * 27.0)
        energy = 95.0 * flicker * np.clip((step_t[idx] - float(u["deathReviewTime"])) / 0.08, 0.15, 1.0)
        pos_arr = root_bl[idx] + np.array([0.0, 0.0, 2.7])
        runs = []
        cur = [int(idx[0])]
        for j in idx[1:]:
            j = int(j)
            if j != cur[-1] + 1:
                runs.append(cur)
                cur = [j]
            else:
                cur.append(j)
        runs.append(cur)
        for ri, rf in enumerate(runs):
            fr = np.asarray(rf, dtype=np.float64) + 1.0
            pos_map = {int(f_i): (pos_arr[k], energy[k]) for k, f_i in enumerate(idx)}
            make_point(f"BurnLight_U{uid:02d}_{ri}", (1.0, 0.36, 0.08), 0.8,
                       np.array([pos_map[f_i][1] for f_i in rf], dtype=np.float64),
                       np.array([pos_map[f_i][0] for f_i in rf], dtype=np.float64), fr)

    return {"flash_lights": lights_created}


def setup_world_and_render(scene, res_x: int, res_y: int, samples: int, device: str = "CPU", use_hdri: str = "kloofendal_overcast_puresky_2k.hdr"):
    scene.render.engine = "CYCLES"
    scene.cycles.device = device
    scene.cycles.samples = int(samples)
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.04
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    try:
        scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        scene.cycles.denoising_prefilter = "FAST"
    except Exception:
        pass
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 1
    scene.cycles.transmission_bounces = 0
    scene.cycles.transparent_max_bounces = 256  # alpha=0 crossings also count toward bounce cap; below cap returns black speckles (verified 150-quad test)
    scene.cycles.volume_bounces = 0
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.sample_clamp_direct = 0.0
    scene.cycles.sample_clamp_indirect = 3.0
    scene.cycles.adaptive_min_samples = 4
    scene.cycles.adaptive_threshold = 0.08
    scene.cycles.blur_glossy = 0.5
    scene.cycles.use_light_tree = True
    scene.cycles.seed = 42
    scene.cycles.use_animated_seed = False
    scene.render.use_persistent_data = True

    scene.render.resolution_x = int(res_x)
    scene.render.resolution_y = int(res_y)
    scene.render.resolution_percentage = 100
    scene.render.fps = 24
    scene.render.fps_base = 1.0
    scene.render.use_motion_blur = False
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.image_settings.compression = 15

    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.15
    scene.view_settings.gamma = 1.0

    # Overcast HDRI sky:
    world = bpy.data.worlds.new("IFC_Overcast_World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.15
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    hdr_path = ASSETS_DIR / use_hdri
    if not hdr_path.exists():
        hdr_path = FIELD_DIR / "kloofendal.jpg"
    env.image = bpy.data.images.load(str(hdr_path), check_existing=True)
    if hdr_path.suffix != ".hdr":
        env.image.colorspace_settings.name = "sRGB"
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Soft filtered daylight sun for form modelling through overcast (broad penumbra):
    sun_d = bpy.data.lights.new("IFC_Overcast_Sun", type="SUN")
    sun_d.energy = 0.65
    sun_d.angle = math.radians(32.0)
    sun_d.color = (1.0, 0.97, 0.93)
    sun_obj = bpy.data.objects.new("IFC_Overcast_Sun", sun_d)
    scene.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (math.radians(52.0), math.radians(-18.0), math.radians(-32.0))

    # Mist pass aerial perspective in compositor:
    scene.view_layers[0].use_pass_mist = True
    world.mist_settings.start = 70.0
    world.mist_settings.depth = 900.0
    world.mist_settings.falloff = "LINEAR"

    scene.use_nodes = True
    ctree = scene.node_tree
    ctree.nodes.clear()
    rl = ctree.nodes.new("CompositorNodeRLayers")
    comp = ctree.nodes.new("CompositorNodeComposite")
    mix = ctree.nodes.new("CompositorNodeMixRGB")
    mix.blend_type = "MIX"
    mix.inputs[2].default_value = (0.95, 0.99, 1.05, 1.0)  # overcast haze radiance (linear)
    mul = ctree.nodes.new("CompositorNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = 0.78
    ctree.links.new(rl.outputs["Mist"], mul.inputs[0])
    ctree.links.new(mul.outputs[0], mix.inputs[0])
    ctree.links.new(rl.outputs["Image"], mix.inputs[1])
    ctree.links.new(mix.outputs[0], comp.inputs["Image"])


def build_3d_grass_field(pkg, grid, cols, cam_eye_all: np.ndarray, target_blades: int = 130000):
    """Scatter 3D geometric grass blades (1 triangle per blade, no alpha cards) near ground-level cameras.

    Blades are placed on non-road, non-water soil around the camera corridors of shots 1, 4 and 5
    where blades are large enough on screen to read as real 3D geometry rather than alpha cards.
    """
    shot_arr = pkg.tracks["shot_index"]
    sel_idx = np.where(np.isin(shot_arr, [1, 4, 5]))[0]
    cam_pts = cam_eye_all[sel_idx[::2]]  # subsample camera path positions

    rng = np.random.default_rng(773311)
    # Candidate positions uniform in XY boxes around camera positions:
    pts_xy = []
    # Denser near S1 corridor (ground-level grass shot):
    idx1 = np.where(shot_arr == 1)[0]
    eye1 = cam_eye_all[idx1]
    for _ in range(70000):
        k = int(rng.integers(0, len(eye1)))
        ang = rng.uniform(0, 2 * math.pi)
        r = (rng.uniform(0, 1) ** 0.65) * 18.0
        pts_xy.append([eye1[k, 0] + math.cos(ang) * r, eye1[k, 1] + math.sin(ang) * r])
    eye45 = cam_eye_all[np.isin(shot_arr, [4, 5])][::4]
    for _ in range(target_blades // 2):
        k = int(rng.integers(0, len(eye45)))
        ang = rng.uniform(0, 2 * math.pi)
        r = (rng.uniform(0, 1) ** 0.65) * 14.0
        pts_xy.append([eye45[k, 0] + math.cos(ang) * r, eye45[k, 1] + math.sin(ang) * r])

    xy = np.array(pts_xy, dtype=np.float64)
    # Vectorized ground height & road/water mask lookup via GroundGrid scalar loop on kept candidates:
    pos_bl_list = []
    uv_list = []
    col_list = []
    idx_list = []
    vcount = 0
    palette = np.array([
        [0.075, 0.115, 0.038],
        [0.095, 0.130, 0.048],
        [0.120, 0.135, 0.052],
        [0.062, 0.098, 0.034],
        [0.145, 0.132, 0.060],
    ], dtype=np.float64)
    for x, y in xy:
        rv = grid.road_value(x, y)
        if rv > 0.35:
            continue
        gz = grid.soil_z(x, y)
        if gz < grid.water_surface_z() + 0.25:
            continue
        h = float(rng.uniform(0.16, 0.46))
        w = float(rng.uniform(0.012, 0.026))
        yaw = float(rng.uniform(0, math.tau))
        lean = float(rng.uniform(0.04, 0.22)) * h
        dx, dy = math.cos(yaw), math.sin(yaw)
        # Tapered 3-vertex blade with slight lean (1 triangle, zero alpha):
        bx, by = -dy * w * 0.5, dx * w * 0.5
        base = [x, y, gz - 0.015]
        p_l = [x + bx, y + by, gz + h * 0.52]
        tip = [x + dx * lean, y + dy * lean, gz + h]
        p_r = [x - bx, y - by, gz + h * 0.52]
        # Use 2 triangles (4 verts: base L, base R, mid? simpler quad of 2 tris: L0, R0, R1, L1 -> 1 tri blade cleaner):
        # Triangle: L_base, R_base, Tip with base slightly lifted -> use 2 base verts + tip (3 verts):
        pos_bl_list.extend([
            [x + bx, y + by, gz - 0.02],
            [x - bx, y - by, gz - 0.02],
            tip,
        ])
        uv_list.extend([[0.0, 0.0], [1.0, 0.0], [0.5, 1.0]])
        c = palette[int(rng.integers(0, len(palette)))]
        for _ in range(3):
            col_list.append(c)
        idx_list.extend([vcount, vcount + 1, vcount + 2])
        vcount += 3

    pos_arr = np.array(pos_bl_list, dtype=np.float32)
    idx_arr = np.array(idx_list, dtype=np.int32)
    me = make_mesh_from_arrays(
        "IFC_Grass_3D_Blades", pos_arr, idx_arr,
        nor_bl=None, uv=np.array(uv_list, dtype=np.float32),
        col=np.array(col_list, dtype=np.float32), smooth=True,
    )
    me.materials.append(M.build_3d_grass_material())
    obj = bpy.data.objects.new("IFC_Grass_3D_Blades", me)
    cols["decals"].objects.link(obj)
    return {"n_blades": vcount // 3, "n_triangles": len(idx_arr) // 3}


def verify_unit_matrices_in_blender(pkg, unit_slot_objs, sample_frames=(0, 100, 200, 289, 370, 450, 520)):
    """Independent verification that Blender-evaluated pivot Empties match Python W_bl chain."""
    scene = bpy.context.scene
    W_bl = pkg.world_pivot_matrices()
    max_pos_err = 0.0
    for f in sample_frames:
        if f < 0 or f >= W_bl.shape[0]:
            continue
        scene.frame_set(int(f) + 1)
        dg = bpy.context.evaluated_depsgraph_get()
        for uid, slots_map in unit_slot_objs.items():
            for s, emp in slots_map.items():
                flat = pkg.unit_pivot_flat[(uid, s)]
                emp_eval = emp.evaluated_get(dg)
                M_bl_b = np.array(emp_eval.matrix_world, dtype=np.float64)
                err = float(np.max(np.abs(M_bl_b[:3, 3] - W_bl[f, flat, :3, 3])))
                max_pos_err = max(max_pos_err, err)
    return {"pivot_world_pos_max_abs_error_m": max_pos_err, "pass": max_pos_err < 0.001}


def build_full_scene(pkg_dir: Path, res_x: int = 1280, res_y: int = 720, samples: int = 32, device: str = "CPU", with_vfx: bool = True, with_grass_density: float = 1.0) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 576
    pkg = ReplayPackage(pkg_dir)
    scene.frame_end = int(pkg.manifest["nFrames"])
    grid = GroundGrid(pkg)
    print("[build_full_scene] building terrain, buildings and vegetation instances...", flush=True)

    cols = {
        "terrain": new_collection("01_Terrain"),
        "backdrop": new_collection("02_Backdrop"),
        "water": new_collection("03_Water"),
        "Trees_Shrubs": new_collection("04_Trees_Shrubs"),
        "Conifers": new_collection("04_Trees_Shrubs"),
        "Grass": new_collection("05_Grass_Ferns"),
        "Ferns": new_collection("05_Grass_Ferns"),
        "Rocks": new_collection("06_Rocks_Props"),
        "Props": new_collection("06_Rocks_Props"),
        "Buildings": new_collection("07_Buildings_Bridges"),
        "units": new_collection("08_Units"),
        "decals": new_collection("09_Track_Imprints"),
        "vfx": new_collection("10_VFX_Smoke_Fire"),
        "lights": new_collection("11_FX_Lights"),
        "cameras": new_collection("12_Cameras"),
    }
    t0 = __import__("time").time()
    st_stats = build_statics_and_instances(pkg, cols)
    t1 = __import__("time").time()
    print(f"[build_full_scene] statics/instances done in {t1-t0:.1f}s: {st_stats}", flush=True)
    u_stats = build_units(pkg, pkg.tracks["step_time"], cols, {})
    t2 = __import__("time").time()
    # Track-imprint ribbon meshes were rejected during visual review (raised chevron strips
    # cut across banks and reflected sky like rails). Ground contact uses the exported rut
    # mask, wet mud shader, track dust and recorded wheel rotation instead.
    tm_stats = {}
    t_u = __import__("time").time()
    print(f"[build_full_scene] units done in {t_u-t1:.1f}s: {u_stats.get('unit_count', u_stats.keys())}", flush=True)
    cams, cine_json, cine_npz = build_cameras(pkg, Path(pkg_dir), cols)
    grass_stats = {"skipped": "single-triangle 3D blades removed after visual review (looked like rigid needles); upward-normal sward cards used"}
    l_stats = build_flash_lights(pkg, cine_npz, cols)
    print(f"[build_full_scene] cameras/grass3d/lights done in {__import__('time').time()-t_u:.1f}s: grass={grass_stats}, lights={l_stats}", flush=True)
    t3 = __import__("time").time()

    vfx_stats = {"skipped": True}
    if with_vfx:
        ev = PlumeEvaluator(pkg, grid)
        # Temporarily set active collection context not needed (we pass collection explicitly):
        vfx_stats = VFX.build_vfx_in_blender(pkg, cine_npz, ev, grid, cols["vfx"])
    t4 = __import__("time").time()
    print(f"[build_full_scene] VFX done in {t4-t3:.1f}s: particles={vfx_stats.get('n_unique_particles')} max_eval_p_op={vfx_stats.get('verify_max_evaluated_p_op')} active_checked={vfx_stats.get('verify_active_fx_instances_checked')}", flush=True)

    setup_world_and_render(scene, res_x, res_y, samples, device=device)
    scene.frame_start = 1
    scene.frame_end = int(pkg.manifest["nFrames"])

    matrix_verify = verify_unit_matrices_in_blender(pkg, u_stats["unit_slot_objs"])
    scene.frame_set(1)
    scene.camera = cams[1]["obj"]

    timings = {
        "statics_s": round(t1 - t0, 2),
        "units_s": round(t2 - t1, 2),
        "decals_cameras_lights_s": round(t3 - t2, 2),
        "vfx_s": round(t4 - t3, 2),
        "total_build_s": round(t4 - t0, 2),
    }
    return {
        "pkg": pkg,
        "cams": cams,
        "cine_json": cine_json,
        "matrix_verify": matrix_verify,
        "stats": {**st_stats, **vfx_stats, "lights": l_stats, "track_ribbons": len(tm_stats), "blades_3d_grass": grass_stats},
        "timings": timings,
    }
