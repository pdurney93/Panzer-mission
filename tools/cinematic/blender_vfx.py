"""Blender/Cycles reconstruction of field/filmFX.js particles and lighting flashes.

Uses native Blender object animation only (no Python handlers):
- One shared unit-quad Mesh datablock (4 verts, 2 tris, UVMap 0..1) instanced per particle.
- Per-object custom float properties p_r, p_g, p_b (linear tint radiance, may exceed 1.0),
  p_op (opacity), p_heat (heat factor), p_clock (turbulence clock) read via Attribute(OBJECT).
- Material variant per atlas tile (0..15) plus procedural spark (-1) and soft glow (-2).
- MixShader(factor=alpha, Transparent(white), Emission(rgb, strength=1)) matches filmFX
  NormalBlending expectation and writes exact premultiplied C=alpha*rgb, A=alpha to EXR under
  film_transparent. Single-pass compositing over the live scene still has Monte Carlo variance;
  see two_pass.py for deterministic two-pass background + filtered FX compositing.
- Shadows/diffuse GI from smoke billboards disabled (visible_shadow=False, visible_diffuse=False)
  to prevent transparent-bounce shadow blackening and reduce CPU ray cost.

Runs inside Blender 4.2+ Python.
"""
from pathlib import Path
import math
import numpy as np
import bpy

from blender_assets import decompose_trs_vectorized, keyframe_object_transforms, object_fcurve_writer, FCurveWriter

_FIELD_DIR = Path(__file__).resolve().parents[2] / "field"


def build_fx_material(tile: int) -> object:
    """Build Cycles material matching filmFX fragment shader for one tile (or -1, -2)."""
    name = f"IFC_FX_Tile_{tile}" if tile >= 0 else ("IFC_FX_ProceduralSpark" if tile == -1 else "IFC_FX_SoftGlow")
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (1100, 0)
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.0
    # Standard non-premultiplied alpha shader matching filmFX NormalBlending:
    # MixShader(factor=alpha, Transparent(1,1,1), Emission(rgb, strength=1)).
    # With film_transparent=True and EXR output, Cycles writes exact premultiplied C=alpha*rgb, A=alpha
    # (verified to <1e-4 in 5-layer test). TwoPassController (two_pass.py) composites the FX pass over
    # a clean BG pass after filtering premultiplied FX RGBA, removing stochastic transparency stipple.
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(transp.outputs[0], mix.inputs[1])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])

    def math_n(op, a, b=None, c=None, clamp=False):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = op
        n.use_clamp = bool(clamp)
        for idx, v in ((0, a), (1, b), (2, c)):
            if v is None or idx >= len(n.inputs):
                continue
            if isinstance(v, (int, float)):
                n.inputs[idx].default_value = float(v)
            else:
                nt.links.new(v, n.inputs[idx])
        return n.outputs[0]

    def map_smooth(v, fmin, fmax, tmin, tmax):
        n = nt.nodes.new("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHSTEP"
        n.clamp = True
        n.inputs["From Min"].default_value = fmin
        n.inputs["From Max"].default_value = fmax
        n.inputs["To Min"].default_value = tmin
        n.inputs["To Max"].default_value = tmax
        nt.links.new(v, n.inputs["Value"])
        return n.outputs["Result"]

    # Per-object attributes:
    def obj_attr(prop_name):
        a = nt.nodes.new("ShaderNodeAttribute")
        a.attribute_type = "OBJECT"
        a.attribute_name = prop_name
        return a.outputs["Fac"]

    pr = obj_attr("p_r")
    pg = obj_attr("p_g")
    pb = obj_attr("p_b")
    p_op = obj_attr("p_op")
    p_heat = obj_attr("p_heat")
    p_clock = obj_attr("p_clock")

    # Tint RGB vector:
    comb_col = nt.nodes.new("ShaderNodeCombineColor")
    nt.links.new(pr, comb_col.inputs["Red"])
    nt.links.new(pg, comb_col.inputs["Green"])
    nt.links.new(pb, comb_col.inputs["Blue"])

    # UV and local coords:
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep_uv = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep_uv.inputs[0])
    ux = sep_uv.outputs["X"]
    uy = sep_uv.outputs["Y"]
    lx = math_n("SUBTRACT", ux, 0.5)
    ly = math_n("SUBTRACT", uy, 0.5)
    lvec = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(lx, lvec.inputs["X"])
    nt.links.new(ly, lvec.inputs["Y"])
    llen = nt.nodes.new("ShaderNodeVectorMath")
    llen.operation = "LENGTH"
    nt.links.new(lvec.outputs[0], llen.inputs[0])

    # Camera proximity fade (game: smoothstep(0.06, 0.21, -p.z) = 1.0..3.5 m; widened to 1.5..6.0 m
    # because telephoto offline cameras (70 mm at 26 m, 240 mm at 210 m) otherwise get intersected by large billboards):
    cam_d = nt.nodes.new("ShaderNodeCameraData")
    near_fade = map_smooth(cam_d.outputs["View Z Depth"], 1.5, 6.0, 0.0, 1.0)

    if tile >= 0:
        cloud_img = bpy.data.images.get(str(_FIELD_DIR / "plume.webp"))
        if cloud_img is None:
            cloud_img = bpy.data.images.load(str(_FIELD_DIR / "plume.webp"), check_existing=True)
        cloud_img.colorspace_settings.name = "Non-Color"
        try:
            cloud_img.use_half_precision = True
        except Exception:
            pass

        # Turbulence warp: w = p_clock
        w = p_clock
        wx_in = math_n("ADD", math_n("MULTIPLY", uy, 16.0), w)
        wy_in = math_n("ADD", math_n("MULTIPLY", ux, 16.0), w)
        warp_x = math_n("MULTIPLY", math_n("SINE", wx_in), 0.016)
        warp_y = math_n("MULTIPLY", math_n("SINE", wy_in), 0.016)

        def clamp_024_976(val):
            return math_n("MINIMUM", math_n("MAXIMUM", val, 0.024), 0.976)

        cx_w = clamp_024_976(math_n("ADD", ux, warp_x))
        cy_w = clamp_024_976(math_n("ADD", uy, warp_y))

        col_idx = tile % 4
        row_idx = 3 - (tile // 4)
        # atlas_uv = (cell + clamped_uv) * 0.25
        au_x = math_n("MULTIPLY", math_n("ADD", cx_w, float(col_idx)), 0.25)
        au_y = math_n("MULTIPLY", math_n("ADD", cy_w, float(row_idx)), 0.25)
        auv = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(au_x, auv.inputs["X"])
        nt.links.new(au_y, auv.inputs["Y"])

        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = cloud_img
        tex.interpolation = "Linear"
        tex.extension = "EXTEND"
        nt.links.new(auv.outputs[0], tex.inputs["Vector"])

        sep_c = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], sep_c.inputs["Color"])
        cr, cg, cb = sep_c.outputs["Red"], sep_c.outputs["Green"], sep_c.outputs["Blue"]

        rho_edge = map_smooth(llen.outputs["Value"], 0.35, 0.475, 1.0, 0.0)
        rho = math_n("MULTIPLY", cr, rho_edge)

        shade = math_n("ADD", math_n("MULTIPLY_ADD", cg, 1.19, 0.27), math_n("MULTIPLY", math_n("ADD", ly, 0.5), 0.17))
        rgb_lit = nt.nodes.new("ShaderNodeVectorMath")
        rgb_lit.operation = "SCALE"
        nt.links.new(comb_col.outputs["Color"], rgb_lit.inputs[0])
        nt.links.new(shade, rgb_lit.inputs["Scale"])

        # Heat flame term: flame * clamp(1.43*b + .25*g + .06, 0, 1)
        h_inner = math_n("ADD", math_n("ADD", math_n("MULTIPLY", cb, 1.43), math_n("MULTIPLY", cg, 0.25)), 0.06, clamp=True)
        h_val = math_n("MULTIPLY", p_heat, h_inner)
        h_smooth = map_smooth(h_val, 0.04, 0.305, 0.0, 1.0)
        # vec3(2.9, 1.12, .3) * heat * smoothstep * vec3(1, clamp(heat,.13,1.6), min(heat*heat, 1.3))
        hc_clamp = math_n("MINIMUM", math_n("MAXIMUM", h_val, 0.13), 1.6)
        hh = math_n("MINIMUM", math_n("MULTIPLY", h_val, h_val), 1.3)
        f_col = nt.nodes.new("ShaderNodeCombineColor")
        nt.links.new(math_n("MULTIPLY", h_val, 2.9), f_col.inputs["Red"])
        nt.links.new(math_n("MULTIPLY", math_n("MULTIPLY", h_val, 1.12), hc_clamp), f_col.inputs["Green"])
        nt.links.new(math_n("MULTIPLY", math_n("MULTIPLY", h_val, 0.3), hh), f_col.inputs["Blue"])
        f_mul = nt.nodes.new("ShaderNodeVectorMath")
        f_mul.operation = "SCALE"
        nt.links.new(f_col.outputs["Color"], f_mul.inputs[0])
        nt.links.new(h_smooth, f_mul.inputs["Scale"])

        add_rgb = nt.nodes.new("ShaderNodeVectorMath")
        add_rgb.operation = "ADD"
        nt.links.new(rgb_lit.outputs["Vector"], add_rgb.inputs[0])
        nt.links.new(f_mul.outputs["Vector"], add_rgb.inputs[1])
        nt.links.new(add_rgb.outputs["Vector"], em.inputs["Color"])

        alpha = math_n("MULTIPLY", math_n("MULTIPLY", p_op, rho), near_fade, clamp=True)
        alpha = math_n("MULTIPLY", alpha, math_n("GREATER_THAN", alpha, 0.004))
        nt.links.new(alpha, mix.inputs[0])

    else:
        # tile < 0: p = abs(local)*2; alpha *= max(0, 1 - dot(p, p)); if tile < -1.5 alpha = pow(alpha, 2)
        # Compute p via vector math on lvec: p = lvec * 4? local*2 = lvec*2, then abs -> dot:
        v_scale = nt.nodes.new("ShaderNodeVectorMath")
        v_scale.operation = "SCALE"
        nt.links.new(lvec.outputs[0], v_scale.inputs[0])
        v_scale.inputs["Scale"].default_value = 2.0
        v_abs = nt.nodes.new("ShaderNodeVectorMath")
        v_abs.operation = "ABSOLUTE"
        nt.links.new(v_scale.outputs["Vector"], v_abs.inputs[0])
        v_dot = nt.nodes.new("ShaderNodeVectorMath")
        v_dot.operation = "DOT_PRODUCT"
        nt.links.new(v_abs.outputs["Vector"], v_dot.inputs[0])
        nt.links.new(v_abs.outputs["Vector"], v_dot.inputs[1])
        falloff = math_n("MAXIMUM", math_n("SUBTRACT", 1.0, v_dot.outputs["Value"]), 0.0)
        alpha0 = math_n("MULTIPLY", p_op, falloff)
        if tile < -1.5:
            alpha0 = math_n("MULTIPLY", alpha0, alpha0)
        alpha = math_n("MULTIPLY", alpha0, near_fade, clamp=True)
        alpha = math_n("MULTIPLY", alpha, math_n("GREATER_THAN", alpha, 0.004))
        nt.links.new(alpha, mix.inputs[0])
        nt.links.new(comb_col.outputs["Color"], em.inputs["Color"])

    # Ensure transparent bounces don't cause shadow darkening:
    mat.use_nodes = True
    return mat


def build_quad_mesh() -> object:
    me = bpy.data.meshes.new("IFC_FX_Quad")
    verts = [(-0.5, -0.5, 0.0), (0.5, -0.5, 0.0), (0.5, 0.5, 0.0), (-0.5, 0.5, 0.0)]
    me.from_pydata(verts, [], [(0, 1, 2), (0, 2, 3)])
    me.polygons.foreach_set("use_smooth", np.array([False, False], dtype=bool))
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    vert_uv = np.array([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]], dtype=np.float32)
    loop_vi = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get("vertex_index", loop_vi)
    uv.data.foreach_set("uv", vert_uv[loop_vi].astype(np.float32).ravel())
    me.update()
    return me


def compute_particle_matrices(pos_bl: np.ndarray, w: np.ndarray, h: np.ndarray, angle: np.ndarray, right: np.ndarray, up: np.ndarray):
    """Compute batched 4x4 world matrices of camera-facing rolled billboards.

    right, up: (3,) arrays or (N, 3) arrays of per-frame camera right/up unit vectors.
    """
    right = np.asarray(right, dtype=np.float64)
    up = np.asarray(up, dtype=np.float64)

    ca = np.cos(angle)[:, None]
    sa = np.sin(angle)[:, None]
    r = right[None, :] if right.ndim == 1 else right
    u_vec = up[None, :] if up.ndim == 1 else up
    u1 = ca * r + sa * u_vec   # local X (width axis)
    u2 = -sa * r + ca * u_vec  # local Y (height axis)
    # local Z = u1 x u2 (toward camera = right x up):
    n = np.cross(u1, u2)

    N = pos_bl.shape[0]
    M = np.zeros((N, 4, 4), dtype=np.float64)
    M[:, 0, 0] = u1[:, 0] * w
    M[:, 1, 0] = u1[:, 1] * w
    M[:, 2, 0] = u1[:, 2] * w
    M[:, 0, 1] = u2[:, 0] * h
    M[:, 1, 1] = u2[:, 1] * h
    M[:, 2, 1] = u2[:, 2] * h
    M[:, 0, 2] = n[:, 0]
    M[:, 1, 2] = n[:, 1]
    M[:, 2, 2] = n[:, 2]
    M[:, 0, 3] = pos_bl[:, 0]
    M[:, 1, 3] = pos_bl[:, 1]
    M[:, 2, 3] = pos_bl[:, 2]
    M[:, 3, 3] = 1.0
    return M


def build_vfx_in_blender(pkg, cine_npz, evaluator, grid, collection) -> dict:
    """Evaluate particles per frame and create natively keyframed Blender objects."""
    frames_idx = np.arange(int(pkg.manifest["nFrames"]), dtype=np.int64)
    bl_frames = frames_idx + 1
    eye = cine_npz["eye"]
    quat = cine_npz["quat"]
    step_times = pkg.tracks["step_time"]

    # Per-frame particle table:
    from mathutils import Quaternion, Vector
    right_all = np.zeros((len(frames_idx), 3), dtype=np.float64)
    up_all = np.zeros((len(frames_idx), 3), dtype=np.float64)
    per_frame = []
    max_seen = 0
    for i in range(len(frames_idx)):
        q = Quaternion((float(quat[i, 0]), float(quat[i, 1]), float(quat[i, 2]), float(quat[i, 3])))
        cam_right = np.array(q @ Vector((1.0, 0.0, 0.0)), dtype=np.float64)
        cam_up = np.array(q @ Vector((0.0, 1.0, 0.0)), dtype=np.float64)
        right_all[i] = cam_right
        up_all[i] = cam_up
        res = evaluator.evaluate(float(step_times[i]), eye[i], i, cam_right, cam_up, max_particles=920)
        max_seen = max(max_seen, res["n_before_cap"])
        per_frame.append(res)

    # Build per-key contiguous frame runs within each shot (break runs at shot cuts):
    shot_idx = pkg.tracks["shot_index"]
    key_runs = {}  # key -> list of dicts with frames & array slices
    # Accumulate per key lists of (frame_pos, particle_col_idx):
    accum = {}
    for i, res in enumerate(per_frame):
        n = len(res["keys"])
        for k in range(n):
            key = res["keys"][k]
            if key not in accum:
                accum[key] = []
            accum[key].append((i, k))

    quad_mesh = build_quad_mesh()
    materials = {}
    # Create only needed tile materials:
    needed_tiles = set()
    for res in per_frame:
        needed_tiles.update(int(t) for t in res["tile"])
    for t in sorted(needed_tiles):
        mat = build_fx_material(int(t))
        # Separate material instance per tile so each quad shares one material:
        materials[t] = mat

    # For tiles referenced by objects, each object's material must match its particle tile.
    # A given key's tile is constant across its life (tile = floor(random(seed)*16) or fixed mode);
    # use mode-0 tile of first appearance as material (tile is constant per key by construction of filmFX).
    stats = {"n_unique_particles": 0, "n_keyframe_frames": 0, "max_particles_frame": max_seen, "active_per_shot_peak": {}}
    peak_by_shot = {}

    # Map per-frame active objects for peak stats & later light animation:
    active_indices_per_frame = []

    sorted_keys = sorted(accum.keys(), key=lambda x: (x[0], x[1], x[2]))
    for key in sorted_keys:
        entries = accum[key]  # list of (i, k)
        # Split into contiguous runs with same shot index and consecutive frame i:
        runs = []
        cur_f, cur_k = [], []
        prev_i = None
        for (i, k) in entries:
            if prev_i is not None and (i != prev_i + 1):
                runs.append((cur_f, cur_k))
                cur_f, cur_k = [], []
            cur_f.append(i)
            cur_k.append(k)
            prev_i = i
        if cur_f:
            runs.append((cur_f, cur_k))

        tile0 = int(per_frame[cur_f[0]]["tile"][cur_k[0]])
        # Verify tile constant across all runs; if not, use per-run material (rare mode changes never happen for fixed key):
        for (rf, rk) in runs:
            res0 = per_frame[rf[0]]
            # Check all tiles in run equal tile0:
            all_same = True
            for i_f, k_p in zip(rf, rk):
                if int(per_frame[i_f]["tile"][k_p]) != tile0:
                    all_same = False
                    break
            if not all_same:
                # Split run into constant-tile sub-runs (handles generic safety):
                sub_runs = []
                s_f, s_k, s_t = [], [], None
                for i_f, k_p in zip(rf, rk):
                    t_here = int(per_frame[i_f]["tile"][k_p])
                    if s_t is not None and t_here != s_t:
                        sub_runs.append((s_f, s_k, s_t))
                        s_f, s_k = [], []
                    s_t = t_here
                    s_f.append(i_f)
                    s_k.append(k_p)
                if s_f:
                    sub_runs.append((s_f, s_k, s_t))
            else:
                sub_runs = [(rf, rk, tile0)]

            for (sf, sk, tval) in sub_runs:
                if tval not in materials:
                    materials[tval] = build_fx_material(tval)
                name_safe = f"FX_{key[0]}_{key[1]}_{key[2]}" + (f"_f{sf[0]}" if len(sub_runs) > 1 else "")
                obj = bpy.data.objects.new(name_safe, quad_mesh)
                obj.data = quad_mesh
                obj.rotation_mode = "QUATERNION"  # REQUIRED: quaternion F-curves ignored under default XYZ Euler mode
                # Use object-linked material slot so one quad mesh can have per-object material:
                if len(quad_mesh.materials) == 0:
                    quad_mesh.materials.append(materials[tval])
                obj.material_slots[0].link = "OBJECT"
                obj.material_slots[0].material = materials[tval]
                # Ray visibility: no shadow casting / diffuse GI bounce from smoke quads:
                try:
                    obj.visible_shadow = False
                    obj.visible_diffuse = False
                except Exception:
                    pass
                collection.objects.link(obj)
                obj.hide_render = True

                n = len(sf)
                pos_arr = np.zeros((n, 3), dtype=np.float64)
                w_arr = np.zeros(n, dtype=np.float64)
                h_arr = np.zeros(n, dtype=np.float64)
                a_arr = np.zeros(n, dtype=np.float64)
                col_arr = np.zeros((n, 3), dtype=np.float64)
                op_arr = np.zeros(n, dtype=np.float64)
                ht_arr = np.zeros(n, dtype=np.float64)
                ck_arr = np.zeros(n, dtype=np.float64)
                for j in range(n):
                    res = per_frame[sf[j]]
                    kp = sk[j]
                    pos_arr[j] = res["pos_bl"][kp]
                    w_arr[j] = res["w"][kp]
                    h_arr[j] = res["h"][kp]
                    a_arr[j] = res["angle"][kp]
                    col_arr[j] = res["color"][kp]
                    op_arr[j] = res["opacity"][kp]
                    ht_arr[j] = res["heat"][kp]
                    ck_arr[j] = res["clock"][kp]

                # Aim at the lens even at the edge of a wide shot. Use the
                # camera basis as a stable fallback at the eye and poles.
                normal = eye[sf] - pos_arr
                coincident = np.linalg.norm(normal, axis=1) < 1e-7
                normal[coincident] = np.cross(right_all[sf][coincident], up_all[sf][coincident])
                normal /= np.linalg.norm(normal, axis=1, keepdims=True)
                right = np.cross(up_all[sf], normal)
                poles = np.linalg.norm(right, axis=1) < 1e-7
                right[poles] = right_all[sf][poles]
                right /= np.linalg.norm(right, axis=1, keepdims=True)
                M_batch = compute_particle_matrices(pos_arr, w_arr, h_arr, a_arr, right, np.cross(normal, right))
                loc, quat_b, scale_b = decompose_trs_vectorized(M_batch)
                f_nums = np.asarray(sf, dtype=np.float64) + 1.0  # Blender frame numbers

                # CRITICAL: create ID properties on the object before F-curves reference them.
                # Without these initial assignments depsgraph ignores ["p_*"] curves and p_op stays 0.
                obj["p_r"] = float(col_arr[0, 0])
                obj["p_g"] = float(col_arr[0, 1])
                obj["p_b"] = float(col_arr[0, 2])
                obj["p_op"] = float(op_arr[0])
                obj["p_heat"] = float(ht_arr[0])
                obj["p_clock"] = float(ck_arr[0])

                keyframe_object_transforms(obj, f_nums, loc=loc, quat=quat_b, scale=scale_b)
                w = object_fcurve_writer(obj)
                w.write('["p_r"]', 0, f_nums, col_arr[:, 0])
                w.write('["p_g"]', 0, f_nums, col_arr[:, 1])
                w.write('["p_b"]', 0, f_nums, col_arr[:, 2])
                w.write('["p_op"]', 0, f_nums, op_arr)
                w.write('["p_heat"]', 0, f_nums, ht_arr)
                w.write('["p_clock"]', 0, f_nums, ck_arr)

                # Stepped hide_render keys (CONSTANT interpolation, interp=0):
                hr_f = []
                hr_v = []
                f_start = sf[0] + 1
                f_end = sf[-1] + 1
                if f_start > 1:
                    hr_f.append(1.0)
                    hr_v.append(1.0)
                    hr_f.append(float(f_start - 1))
                    hr_v.append(1.0)
                hr_f.append(float(f_start))
                hr_v.append(0.0)
                if f_end + 1 <= len(frames_idx):
                    hr_f.append(float(f_end + 1))
                    hr_v.append(1.0)
                w.write("hide_render", 0, np.array(hr_f), np.array(hr_v), interp=0)

                stats["n_unique_particles"] += 1
                stats["n_keyframe_frames"] += n

    # Sanity verify animated custom properties actually evaluate non-zero on active particles.
    # Note: build_full_scene sets frame_start/frame_end after build; do not filter on scene.frame_end.
    scene = bpy.context.scene
    max_bl_frame = int(len(frames_idx))
    candidate_frames = [1, 48, 245, 290, 293, 315, 370, 380, 405, 445, 525]
    probe_frames = sorted({f for f in candidate_frames if 1 <= f <= max_bl_frame} | {min(max_bl_frame, 370)})
    max_eval_op = 0.0
    n_active_checked = 0
    n_props_missing = 0
    frames_with_active = 0
    dot_samples = []
    for pf in probe_frames:
        scene.frame_set(pf)
        dg = bpy.context.evaluated_depsgraph_get()
        act_here = 0
        for obj in cols_objects(collection):
            if not obj.name.startswith("FX_"):
                continue
            oe = obj.evaluated_get(dg)
            if not oe.hide_render:
                act_here += 1
                n_active_checked += 1
                v = oe.get("p_op")
                if v is None:
                    n_props_missing += 1
                else:
                    max_eval_op = float(max(max_eval_op, float(v)))
                if len(dot_samples) < 200:
                    from mathutils import Vector as _V
                    mw = oe.matrix_world
                    nrm = (mw.to_3x3() @ _V((0.0, 0.0, 1.0))).normalized()
                    to_eye = _V(eye[pf - 1].tolist()) - mw.translation
                    if to_eye.length > 1e-4:
                        dot_samples.append(abs(float(nrm.dot(to_eye.normalized()))))
        if act_here > 0:
            frames_with_active += 1
    stats["verify_probe_frames"] = probe_frames
    stats["verify_max_evaluated_p_op"] = max_eval_op
    stats["verify_active_fx_instances_checked"] = n_active_checked
    stats["verify_props_missing"] = n_props_missing
    med_dot = float(np.median(dot_samples)) if dot_samples else 0.0
    stats["verify_billboard_normal_dot_median"] = round(med_dot, 5)
    scene.frame_set(1)
    if max_eval_op < 0.05 or n_active_checked == 0 or med_dot < 0.95:
        raise RuntimeError(f"VFX billboard check failed: max_op={max_eval_op} active={n_active_checked} med_normal_dot={med_dot:.4f}")
    return stats


def cols_objects(col):
    return list(col.all_objects)
