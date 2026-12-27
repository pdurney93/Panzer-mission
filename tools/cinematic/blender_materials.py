"""Cycles PBR material node builders for offline battlefield reconstruction.

Runs inside Blender 4.2+ Python (uses bpy only, no external packages).
Design goals:
- Muted, damp, overcast Northern European palette (AgX view transform assumed).
- Physically scaled textures (metre-based coordinates or UV scaling to metres).
- Reuse of game's baked patina attributes (AO cavity, edge wear, material kind).
- Per-object smoke opacity/heat via object custom properties (one shared material).
"""
from pathlib import Path
import bpy

_ASSET_DIR = Path(__file__).resolve().parents[2] / "cinematic" / "assets"
_FIELD_DIR = Path(__file__).resolve().parents[2] / "field"


def _image(path: Path, non_color: bool = False):
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"Missing texture: {path}")
    img = bpy.data.images.get(str(path))
    if img is None:
        img = bpy.data.images.load(str(path), check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    # Half-float texture storage halves Cycles RAM (critical on low-memory hosts).
    try:
        img.use_half_precision = True
    except Exception:
        pass
    if not non_color:
        img.alpha_mode = "STRAIGHT"
    return img


def tex_name(base: str, kind: str) -> Path:
    """Locate texture in cinematic/assets (1K preferred for nor/arm RAM budget), falling back to field/."""
    if kind in ("nor_gl", "arm"):
        cand1k = _ASSET_DIR / f"{base}_{kind}_1k.jpg"
        if cand1k.exists():
            return cand1k
    cand = _ASSET_DIR / f"{base}_{kind}_2k.jpg"
    if cand.exists():
        return cand
    short = {"Diffuse": "diff", "nor_gl": "nor_gl", "arm": "arm"}[kind]
    fb = _FIELD_DIR / f"{base}_{short}.jpg"
    if fb.exists():
        return fb
    raise FileNotFoundError(f"No texture for {base} {kind}")


def new_material(name: str) -> tuple:
    # Never remove an existing material datablock here: removing unlinks it from any
    # meshes already referencing it and leaves their slots None (rendered white).
    # Blender uniquifies duplicate names automatically.
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (900, 0)
    return mat, nt, out


def math_node(nt, op: str, a=None, b=None, c=None, clamp: bool = False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    if a is not None:
        if isinstance(a, (int, float)):
            n.inputs[0].default_value = a
        else:
            nt.links.new(a, n.inputs[0])
    if b is not None:
        if isinstance(b, (int, float)):
            n.inputs[1].default_value = b
        else:
            nt.links.new(b, n.inputs[1])
    if c is not None and len(n.inputs) > 2:
        if isinstance(c, (int, float)):
            n.inputs[2].default_value = c
        else:
            nt.links.new(c, n.inputs[2])
    return n.outputs[0]


def map_range(nt, val, fmin, fmax, tmin, tmax, interp: str = "SMOOTHSTEP", clamp: bool = True):
    n = nt.nodes.new("ShaderNodeMapRange")
    n.interpolation_type = interp
    n.clamp = clamp
    for sock, v in ((n.inputs["Value"], val), (n.inputs["From Min"], fmin), (n.inputs["From Max"], fmax),
                    (n.inputs["To Min"], tmin), (n.inputs["To Max"], tmax)):
        if isinstance(v, (int, float)):
            sock.default_value = v
        else:
            nt.links.new(v, sock)
    return n.outputs["Result"]


def mix_color(nt, fac, c1, c2, blend: str = "MIX"):
    """RGBA mix/multiply via ShaderNodeMix (data_type='RGBA').

    Blender 4.2 ShaderNodeMix socket layout:
      inputs[0]=Factor(float), inputs[6]=A(RGBA), inputs[7]=B(RGBA), outputs[2]=Result(RGBA).
    """
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = "RGBA"
    n.blend_type = blend
    for sock, v in ((n.inputs[0], fac), (n.inputs[6], c1), (n.inputs[7], c2)):
        if isinstance(v, (int, float)):
            if sock.type == "VALUE":
                sock.default_value = float(v)
            else:
                sock.default_value = (float(v), float(v), float(v), 1.0)
        elif isinstance(v, (tuple, list)):
            if all(isinstance(el, (int, float)) for el in v):
                sock.default_value = (float(v[0]), float(v[1]), float(v[2]), 1.0)
            else:
                # Tuple of sockets (and optional numeric constants) -> CombineColor:
                comb = nt.nodes.new("ShaderNodeCombineColor")
                for idx, el in enumerate(v[:3]):
                    target = comb.inputs[idx]
                    if isinstance(el, (int, float)):
                        target.default_value = float(el)
                    else:
                        nt.links.new(el, target)
                nt.links.new(comb.outputs["Color"], sock)
        else:
            nt.links.new(v, sock)
    return n.outputs[2]


def vec_scale(nt, v, s):
    n = nt.nodes.new("ShaderNodeVectorMath")
    n.operation = "SCALE"
    nt.links.new(v, n.inputs[0])
    if isinstance(s, (int, float)):
        n.inputs["Scale"].default_value = s
    else:
        nt.links.new(s, n.inputs["Scale"])
    return n.outputs["Vector"]


def planar_uv(nt, scale_xy: tuple, offset: tuple = (0.0, 0.0)) -> object:
    """World-position XY planar coordinates scaled by metres."""
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs[0])
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(math_node(nt, "MULTIPLY", sep.outputs["X"], scale_xy[0]), comb.inputs["X"])
    nt.links.new(math_node(nt, "MULTIPLY", sep.outputs["Y"], scale_xy[1]), comb.inputs["Y"])
    comb.inputs["Z"].default_value = 0.0
    return comb.outputs[0]


def img_tex(nt, path: Path, vec=None, non_color: bool = False, projection: str = "FLAT", blend: float = 0.1):
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = _image(path, non_color=non_color)
    t.projection = projection
    if projection == "BOX":
        t.projection_blend = blend
    t.extension = "REPEAT"
    if vec is not None:
        nt.links.new(vec, t.inputs["Vector"])
    return t


def sep_rgb(nt, color_out):
    if isinstance(color_out, (tuple, list)):
        return color_out[0], color_out[1], color_out[2]
    s = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(color_out, s.inputs["Color"])
    return s.outputs["Red"], s.outputs["Green"], s.outputs["Blue"]


def box_vec(nt, scale: float, coord="Object"):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    return vec_scale(nt, tc.outputs[coord], scale)


def build_terrain_material(road_mask_png: Path) -> object:
    mat, nt, out = new_material("IFC_Terrain_Damp")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    uv = tc.outputs["UV"]

    # Exact game road/contact-shadow/rut mask sampled at mesh UV (matches renderer.js fieldUV).
    mask_t = img_tex(nt, road_mask_png, uv)
    mr, mg, mb = sep_rgb(nt, mask_t.outputs["Color"])

    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "cover"
    cr, cg, cb = sep_rgb(nt, attr.outputs["Color"])  # rough, wood, edge

    grass_tex = img_tex(nt, tex_name("leafy_grass", "Diffuse"), planar_uv(nt, (0.32, 0.32)))
    grass_tex2 = img_tex(nt, tex_name("grass_ground", "Diffuse"), planar_uv(nt, (0.19, 0.19), (0.37, 0.21)))
    grass_col = mix_color(nt, 0.42, grass_tex.outputs["Color"], grass_tex2.outputs["Color"])
    # Damp olive-green Northern European meadow palette: shift dry thatch (R>G) to green (G>R):
    g_shift = nt.nodes.new("ShaderNodeVectorMath")
    g_shift.operation = "MULTIPLY"
    nt.links.new(grass_col, g_shift.inputs[0])
    g_shift.inputs[1].default_value = (0.63, 0.83, 0.79)
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    nt.links.new(g_shift.outputs["Vector"], hsv.inputs["Color"])
    hsv.inputs["Saturation"].default_value = 0.79
    hsv.inputs["Value"].default_value = 0.88

    # Macro-scale variation: 30-60 m field bands and 6-12 m moisture patches (anti-tiling).
    noise_macro = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(planar_uv(nt, (0.026, 0.026)), noise_macro.inputs["Vector"])
    noise_macro.inputs["Detail"].default_value = 2.0
    noise_mid = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(planar_uv(nt, (0.11, 0.11), (0.4, 0.1)), noise_mid.inputs["Vector"])
    noise_mid.inputs["Detail"].default_value = 3.0

    dry_tint = mix_color(nt, noise_macro.outputs["Fac"], (0.35, 0.53, 0.40), (1.44, 1.13, 0.79))
    dry_tint = mix_color(nt, map_range(nt, noise_mid.outputs["Fac"], .32, .68, .0, .64), dry_tint, (0.68,0.58,0.46))
    grass_tinted = mix_color(nt, 1.0, hsv.outputs["Color"], dry_tint, blend="MULTIPLY")
    grass_gain = nt.nodes.new("ShaderNodeVectorMath")
    grass_gain.operation = "SCALE"
    nt.links.new(grass_tinted, grass_gain.inputs[0])
    grass_gain.inputs["Scale"].default_value = 0.92
    # Fine meadow mottling (0.4-2 m patches) so open ground is textured rather than flat green carpet:
    noise_fine_g = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(planar_uv(nt, (1.35, 1.35), (0.21, 0.63)), noise_fine_g.inputs["Vector"])
    noise_fine_g.inputs["Detail"].default_value = 3.0
    g_mottle = map_range(nt, noise_fine_g.outputs["Fac"], 0.28, 0.72, 0.68, 1.32, interp="LINEAR")
    grass_mottled = mix_color(nt, 1.0, grass_gain.outputs["Vector"], (g_mottle, g_mottle, g_mottle), blend="MULTIPLY")

    # Forest floor mix from cover.G (wood):
    leaf_tex = img_tex(nt, tex_name("forest_ground_04", "Diffuse"), planar_uv(nt, (0.35, 0.35)))
    wood_fac = map_range(nt, cg, 0.2, 0.85, 0.0, 0.85)
    with_wood = mix_color(nt, wood_fac, grass_mottled, leaf_tex.outputs["Color"])

    # Mud road with ruts and puddles:
    mud_tex = img_tex(nt, tex_name("brown_mud_02", "Diffuse"), planar_uv(nt, (0.55, 0.55)))
    mud_nor_tex = img_tex(nt, tex_name("brown_mud_02", "nor_gl"), planar_uv(nt, (0.55, 0.55)), non_color=True)
    path_tex = img_tex(nt, tex_name("grass_path_2", "Diffuse"), planar_uv(nt, (0.6, 0.6)))

    # Roughness/bank exposure combines road R and roughness attribute, with organic edge noise:
    edge_jit = math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", noise_mid.outputs["Fac"], 0.5), 0.26)
    road_raw = math_node(nt, "ADD", math_node(nt, "ADD", mr, math_node(nt, "MULTIPLY", cr, 0.10)), edge_jit)
    road_fac = map_range(nt, road_raw, 0.10, 0.70, 0.0, 1.0)

    # Wetness: ruts (route.b) weighted moderately so parallel ruts do not look like chrome rails:
    wet_pocket = map_range(nt, noise_mid.outputs["Fac"], 0.52, 0.74, 0.0, 1.0)
    wet_fac = map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", mb, 0.35), math_node(nt, "MULTIPLY", wet_pocket, 0.4)), 0.28, 0.95, 0.0, 1.0)

    earth = mix_color(nt, math_node(nt, "MULTIPLY", wet_fac, 0.5), mud_tex.outputs["Color"], path_tex.outputs["Color"])
    mud_dark = mix_color(nt, math_node(nt, "MULTIPLY", wet_fac, 0.52), earth, (0.032, 0.022, 0.015), blend="MIX")
    # Fine clod/soil grain detail at 2.4/m to keep close ground textured under shallow angles:
    mud_detail = img_tex(nt, tex_name("brown_mud_02", "Diffuse"), planar_uv(nt, (2.4, 2.4), (0.13, 0.71)))
    md_r, _g, _b = sep_rgb(nt, mud_detail.outputs["Color"])
    detail_gain = map_range(nt, md_r, 0.02, 0.35, 0.65, 1.45, interp="LINEAR")
    mud_albedo = mix_color(nt, 1.0, mud_dark, (detail_gain, detail_gain, detail_gain), blend="MULTIPLY")
    mud_albedo = mix_color(nt, 1.0, mud_albedo, (0.62, 0.60, 0.58), blend="MULTIPLY")

    col = mix_color(nt, road_fac, with_wood, mud_albedo)
    # Apply building/tree contact darkening from mask G:
    shade_fac = map_range(nt, mg, 0.0, 1.0, 0.55, 1.0, interp="LINEAR")
    col_shaded = mix_color(nt, 1.0, col, (shade_fac, shade_fac, shade_fac), blend="MULTIPLY")

    # Normal blend: grass normal vs mud normal, scaled down where wet/puddle-like:
    grass_nor_tex = img_tex(nt, tex_name("leafy_grass", "nor_gl"), planar_uv(nt, (0.6, 0.6)), non_color=True)
    nor_mix = mix_color(nt, road_fac, grass_nor_tex.outputs["Color"], mud_nor_tex.outputs["Color"])
    nor_node = nt.nodes.new("ShaderNodeNormalMap")
    nor_node.inputs["Strength"].default_value = 0.55
    nt.links.new(nor_mix, nor_node.inputs["Color"])
    # Reduce micro-normal inside wet ruts for water sheen:
    nt.links.new(map_range(nt, wet_fac, 0.0, 1.0, 0.65, 0.12), nor_node.inputs["Strength"])

    # Roughness: dry grass ~0.88, wet road ~0.62, puddle ruts down to ~0.09 for sky reflections:
    puddle = map_range(nt, math_node(nt, "MULTIPLY", mb, map_range(nt, noise_macro.outputs["Fac"], 0.3, 0.7, 0.4, 1.2)), 0.35, 0.75, 0.0, 1.0)
    rough_dry = map_range(nt, wet_fac, 0.0, 1.0, 0.90, 0.62)
    rough_final = math_node(nt, "SUBTRACT", rough_dry, math_node(nt, "MULTIPLY", puddle, 0.22), clamp=True)
    rough_clamped = map_range(nt, rough_final, 0.0, 1.0, 0.42, 0.95)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(col_shaded, bsdf.inputs["Base Color"])
    nt.links.new(rough_clamped, bsdf.inputs["Roughness"])
    nt.links.new(nor_node.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.22
    bsdf.inputs["Coat Weight"].default_value = 0.0
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_horizon_material() -> object:
    mat, nt, out = new_material("IFC_Horizon_Farmland")
    tex = img_tex(nt, _FIELD_DIR / "aerial_grass_rock_diff.jpg", planar_uv(nt, (0.018, 0.018)))
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    nt.links.new(tex.outputs["Color"], hsv.inputs["Color"])
    hsv.inputs["Saturation"].default_value = 0.68
    hsv.inputs["Value"].default_value = 0.85
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(hsv.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95
    bsdf.inputs["Specular IOR Level"].default_value = 0.2
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_water_material() -> object:
    mat, nt, out = new_material("IFC_River_Water")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs[0])
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep.outputs["X"], comb.inputs["X"])
    nt.links.new(sep.outputs["Y"], comb.inputs["Y"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(comb.outputs[0], noise.inputs["Vector"])
    noise.inputs["Scale"].default_value = 1.8
    noise.inputs["Detail"].default_value = 3.0
    noise.inputs["Roughness"].default_value = 0.55
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.05
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.018, 0.022, 0.016, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.20
    bsdf.inputs["IOR"].default_value = 1.333
    bsdf.inputs["Specular IOR Level"].default_value = 0.5
    bsdf.inputs["Coat Weight"].default_value = 0.0
    bsdf.inputs["Coat Roughness"].default_value = 0.05
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_armour_material(name: str, axis: bool, base_kind: str = "axis") -> tuple:
    """Cycles port of the game's imported armour finish shader (field/armour.js material()).

    Uses the exact exported metric UV (u = height m above rear datum, v = length m) and
    patina = (cavity AO, wear, kind/255) attributes, plus rusty_metal_05 (coat) and
    forest_leaves_04 (grime) CC0 textures. Adds CharAmount node for recorded wreck charring.

    Returns (material, char_value_socket_output).
    """
    existing = bpy.data.materials.get(name)
    if existing is not None:
        ch_node = existing.node_tree.nodes.get("CharAmount") if existing.node_tree is not None else None
        return existing, (ch_node.outputs[0] if ch_node is not None else None)
    mat, nt, out = new_material(name)

    def sstep(a, b, x):
        return map_range(nt, x, a, b, 0.0, 1.0, interp="SMOOTHSTEP", clamp=True)

    def clamp01(x):
        return math_node(nt, "MINIMUM", math_node(nt, "MAXIMUM", x, 0.0), 1.0)

    def clamp_lo_hi(x, lo, hi):
        return math_node(nt, "MINIMUM", math_node(nt, "MAXIMUM", x, lo), hi)

    def mul(a, b):
        return math_node(nt, "MULTIPLY", a, b)

    def add(a, b):
        return math_node(nt, "ADD", a, b)

    def sub(a, b):
        return math_node(nt, "SUBTRACT", a, b)

    def uv2(u, v):
        c = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(u, c.inputs["X"]) if not isinstance(u, (int, float)) else setattr(c.inputs["X"], "default_value", float(u))
        nt.links.new(v, c.inputs["Y"]) if not isinstance(v, (int, float)) else setattr(c.inputs["Y"], "default_value", float(v))
        c.inputs["Z"].default_value = 0.0
        return c.outputs[0]

    def vec_scale_v(v, s):
        n = nt.nodes.new("ShaderNodeVectorMath")
        n.operation = "SCALE"
        nt.links.new(v, n.inputs[0])
        if isinstance(s, (int, float)):
            n.inputs["Scale"].default_value = float(s)
        else:
            nt.links.new(s, n.inputs["Scale"])
        return n.outputs[0]

    def tex_rgb(path, uv_vec):
        return img_tex(nt, path, uv_vec).outputs["Color"]

    def chan_r(col_sock):
        return sep_rgb(nt, col_sock)[0]

    # Inputs:
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep_uv = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep_uv.inputs[0])
    u_uv = sep_uv.outputs["X"]  # h_m: height above rear datum in metres (armour.js uv.x)
    v_uv = sep_uv.outputs["Y"]  # l_m: longitudinal position in metres (armour.js uv.y)

    sep_obj = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep_obj.inputs[0])
    x_m = mul(sep_obj.outputs["X"], 4.0)  # x_three in metres (modelling units are 0.25/m)

    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "patina"
    pr, pg, pb = sep_rgb(nt, attr.outputs["Color"])  # cavity, wear/polish, kind/255

    # Object-space normal in Three local axes: Three Y (up) = Blender obj Z; Three Z (length) = -Blender obj Y.
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    vtr = nt.nodes.new("ShaderNodeVectorTransform")
    vtr.vector_type = "NORMAL"
    vtr.convert_from = "WORLD"
    vtr.convert_to = "OBJECT"
    nt.links.new(geo.outputs["Normal"], vtr.inputs[0])
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(vtr.outputs[0], sep_n.inputs[0])
    nbx, nby, nbz = sep_n.outputs["X"], sep_n.outputs["Y"], sep_n.outputs["Z"]
    Nx = math_node(nt, "ABSOLUTE", nbx)   # Three |normal.x| = width axis
    Ny = math_node(nt, "ABSOLUTE", nbz)   # Three |normal.y| = height axis
    Nz = math_node(nt, "ABSOLUTE", nby)   # Three |normal.z| = length axis
    n_up_signed = nbz

    # GLSL sheet selection: N.y>max(N.x,N.z)? P.xz : (N.x>N.z? P.zy : P.xy), with P=(x_m, h_m, l_m).
    # P.xz = (x_m, l_m); P.zy = (l_m, h_m); P.xy = (x_m, h_m).
    is_top = math_node(nt, "GREATER_THAN", Ny, math_node(nt, "MAXIMUM", Nx, Nz))
    is_side = mul(math_node(nt, "GREATER_THAN", Nx, Nz), sub(1.0, is_top))
    s0 = add(mul(is_top, x_m), mul(sub(1.0, is_top), add(mul(is_side, v_uv), mul(sub(1.0, is_side), x_m))))
    s1 = add(mul(is_top, v_uv), mul(sub(1.0, is_top), u_uv))
    sheet_uv = uv2(s0, s1)

    coat_path = tex_name("rusty_metal_05", "Diffuse")
    grime_path = tex_name("forest_leaves_04", "Diffuse")

    # paint = texture(coat, sheet*0.29 + vec2(0.3, 0.2))
    sp0 = add(mul(s0, 0.29), 0.3)
    sp1 = add(mul(s1, 0.29), 0.2)
    paint_c = tex_rgb(coat_path, uv2(sp0, sp1))
    paint_r = chan_r(paint_c)

    # dust = texture(grime, sheet*0.71).r
    dust_c = tex_rgb(grime_path, vec_scale_v(sheet_uv, 0.71))
    dust_r = chan_r(dust_c)
    # fine = texture(coat, sheet*2.3).r
    fine_c = tex_rgb(coat_path, vec_scale_v(sheet_uv, 2.3))
    fine_r = chan_r(fine_c)
    # mud = texture(grime, sheet*0.17 + 0.1).r
    mud_uv = vec_scale_v(sheet_uv, 0.17)
    sep_mu = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(mud_uv, sep_mu.inputs[0])
    mud_c = tex_rgb(grime_path, uv2(add(sep_mu.outputs["X"], 0.1), add(sep_mu.outputs["Y"], 0.1)))
    mud_r = chan_r(mud_c)

    cavity = clamp01(pr)
    polished = mul(pg, sstep(0.38, 0.65, add(paint_r, mul(fine_r, 0.23))))

    kind = math_node(nt, "FLOOR", add(mul(pb, 255.0), 0.5))
    is_steel = math_node(nt, "LESS_THAN", math_node(nt, "ABSOLUTE", sub(kind, 1.0)), 0.5)
    is_rubber = math_node(nt, "LESS_THAN", math_node(nt, "ABSOLUTE", sub(kind, 2.0)), 0.5)
    is_wood = math_node(nt, "LESS_THAN", math_node(nt, "ABSOLUTE", sub(kind, 3.0)), 0.5)

    # dirt = clamp((0.94-P.y)*0.92 + 2*(mud-0.51) + 1.2*(dust-0.5), 0, 1), P.y = u_uv
    dirt_sum = add(add(mul(sub(0.94, u_uv), 0.92), mul(sub(mud_r, 0.51), 2.0)), mul(sub(dust_r, 0.5), 1.2))
    dirt = clamp01(dirt_sum)

    if axis:
        # Wavy three-tone German scheme (Dunkelgelb, Olivgrün, Rotbraun):
        qx = add(v_uv, mul(x_m, 0.51))
        qy = add(u_uv, mul(x_m, 0.33))
        stain_uv = uv2(mul(qx, 0.145), mul(qy, 0.145))
        stain_r = chan_r(tex_rgb(grime_path, stain_uv))
        inner1 = add(add(mul(qx, 3.0), mul(math_node(nt, "SINE", add(mul(qy, 3.9), qx)), 1.45)), mul(math_node(nt, "SINE", sub(mul(qy, 4.0), mul(qx, 1.3))), 1.1))
        line_arg = add(inner1, mul(stain_r, 4.0))
        line_s = math_node(nt, "SINE", line_arg)
        f1 = sstep(0.13, 0.54, add(line_s, mul(sub(paint_r, 0.38), 1.6)))
        plate = mix_color(nt, f1, (0.29, 0.218, 0.12), (0.091, 0.103, 0.055))
        f2 = sstep(0.64, 0.98, add(sub(0.0, line_s), mul(sub(stain_r, 0.5), 2.5)))
        plate = mix_color(nt, f2, plate, (0.134, 0.069, 0.043))
    else:
        plate = (0.115, 0.112, 0.065)

    plate = mix_color(nt, is_steel, plate, (0.058, 0.048, 0.039))
    plate = mix_color(nt, is_rubber, plate, (0.025, 0.022, 0.019))
    plate = mix_color(nt, is_wood, plate, (0.168, 0.086, 0.038))

    # Recognition stencil marks (German cross / Allied star) on turret sides (st = (P.z - sx, P.y - sy)/sz):
    stencils = {
        "sherman": (3.22, 2.23, 0.316),
        "pershing": (3.07, 2.136, 0.32),
        "panther": (3.32, 2.38, 0.245),
        "panzer4": (3.36, 1.968, 0.236),
    }
    if base_kind in stencils:
        sx, sy, sz = stencils[base_kind]
        st_x = mul(sub(v_uv, sx), 1.0 / sz)
        st_y = mul(sub(u_uv, sy), 1.0 / sz)
        fade = mul(sstep(0.21, 0.52, add(paint_r, mul(dust_r, 0.25))), sstep(0.61, 0.86, Nx))
        chalk = (0.62, 0.583, 0.505)
        if axis:
            d_x = math_node(nt, "ABSOLUTE", st_x)
            d_y = math_node(nt, "ABSOLUTE", st_y)
            crossbar = math_node(nt, "MINIMUM", d_x, d_y)
            body = math_node(nt, "MAXIMUM", d_x, d_y)
            edge = sub(1.0, sstep(0.96, 1.01, body))
            ink = mix_color(nt, sstep(0.17, 0.215, crossbar), (0.014, 0.012, 0.009), chalk)
            fac_m = mul(mul(fade, edge), sub(1.0, sstep(0.32, 0.36, crossbar)))
            plate = mix_color(nt, fac_m, plate, ink)
        else:
            # GLSL: a=abs(mod(atan(st.x,st.y)+.6283185,1.256637)-.6283185); border=length(st)*cos(1.256637-a)
            atan_v = math_node(nt, "ARCTAN2", st_x, st_y)
            mod_v = math_node(nt, "MODULO", add(atan_v, 0.6283185), 1.256637)
            a_v = math_node(nt, "ABSOLUTE", sub(mod_v, 0.6283185))
            len_st = math_node(nt, "SQRT", add(mul(st_x, st_x), mul(st_y, st_y)))
            border = mul(len_st, math_node(nt, "COSINE", sub(1.256637, a_v)))
            fac_star = mul(mul(fade, 0.85), sub(1.0, sstep(0.30, 0.32, border)))
            plate = mix_color(nt, fac_star, plate, chalk)

    plate = mix_color(nt, mul(polished, 0.54), plate, (0.28, 0.241, 0.18))
    mod_sum = add(add(0.97, mul(sub(paint_r, 0.4), 1.66)), add(mul(sub(dust_r, 0.51), 1.11), mul(sub(fine_r, 0.4), 1.06)))
    mod_fac = clamp_lo_hi(mod_sum, 0.36, 1.88)
    plate = mix_color(nt, 1.0, plate, (mod_fac, mod_fac, mod_fac), blend="MULTIPLY")

    # Mud colour: vec3(0.088,0.057,0.032)*(.34+1.36*dust+.92*(fine-.4))
    mf = add(add(0.34, mul(dust_r, 1.36)), mul(sub(fine_r, 0.4), 0.92))
    mc = nt.nodes.new("ShaderNodeCombineColor")
    nt.links.new(mul(mf, 0.088), mc.inputs["Red"])
    nt.links.new(mul(mf, 0.057), mc.inputs["Green"])
    nt.links.new(mul(mf, 0.032), mc.inputs["Blue"])
    plate = mix_color(nt, mul(0.74, dirt), plate, mc.outputs[0])
    plate = mix_color(nt, mul(sstep(0.45, 0.66, mud_r), math_node(nt, "MAXIMUM", n_up_signed, 0.0)), plate, (0.035, 0.029, 0.021), blend="ADD")

    cav_gain = add(0.09, mul(math_node(nt, "POWER", math_node(nt, "MAXIMUM", cavity, 0.001), 1.3), 0.99))
    final_col = mix_color(nt, 1.0, plate, (cav_gain, cav_gain, cav_gain), blend="MULTIPLY")

    # Finish stays attached to the moving part. Vary paint, worn edges
    # and rough cast-metal highlights without using world coordinates.
    grain = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(tc.outputs["Object"], grain.inputs["Vector"])
    grain.inputs["Scale"].default_value = 49
    grain.inputs["Detail"].default_value = 5
    wear = map_range(nt, grain.outputs["Fac"], .28, .70, .46, 1.62)
    final_col = mix_color(nt, 1., final_col, (wear, wear, wear), blend="MULTIPLY")
    final_col = mix_color(nt, mul(.24, polished), final_col, (.22,.19,.155))
    # Recorded wreck charring:
    char_val = nt.nodes.new("ShaderNodeValue")
    char_val.name = "CharAmount"
    char_val.label = "CharAmount"
    char_val.outputs[0].default_value = 0.0
    char_fac = math_node(nt, "MULTIPLY", char_val.outputs[0], 0.92, clamp=True)
    col_charred = mix_color(nt, char_fac, final_col, (0.028, 0.024, 0.020))

    # Roughness / metalness per game formulas:
    r_sum = add(sub(add(0.72, mul(dirt, 0.21)), mul(polished, 0.30)), add(mul(sub(0.0, is_steel), 0.13), mul(sub(dust_r, 0.5), 0.16)))
    rough_val = clamp_lo_hi(r_sum, 0.31, 1.0)
    m_sum = mul(add(add(0.12, mul(is_steel, 0.34)), mul(polished, 0.54)), sub(1.0, mul(dirt, 0.8)))
    metal_val = clamp01(m_sum)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.005
    h_in = add(add(mul(dust_r, 0.53), mul(paint_r, 0.31)), mul(fine_r, 0.16))
    nt.links.new(add(h_in, mul(grain.outputs["Fac"],.86)), bump.inputs["Height"])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(col_charred, bsdf.inputs["Base Color"])
    nt.links.new(rough_val, bsdf.inputs["Roughness"])
    nt.links.new(metal_val, bsdf.inputs["Metallic"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Coat Weight"].default_value = 0.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.40
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, char_val.outputs[0]


def build_procedural_unit_material(info: dict) -> object:
    """Material for non-imported rig parts (vertex colours, optional photo map)."""
    digest = hashlib_digest(info["matKey"])[:12]
    mat, nt, out = new_material(f"IFC_Proc_{digest}")

    tc = nt.nodes.new("ShaderNodeTexCoord")
    base_col = None
    if info.get("map") and info["map"] != "canvas":
        p = _FIELD_DIR / info["map"]
        if p.exists():
            vec = box_vec(nt, 2.2)
            t = img_tex(nt, p, vec, projection="BOX", blend=0.2)
            base_col = t.outputs["Color"]

    if info.get("vertexColors"):
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "Col"
        vcol = attr.outputs["Color"]
        col = mix_color(nt, 1.0, vcol, base_col, blend="MULTIPLY") if base_col is not None else vcol
        if base_col is not None:
            # Boost product since colour multiplied by texture darkens twice:
            gain = nt.nodes.new("ShaderNodeVectorMath")
            gain.operation = "SCALE"
            nt.links.new(col, gain.inputs[0])
            gain.inputs["Scale"].default_value = 2.2
            col = gain.outputs["Vector"]
    elif base_col is not None:
        col = base_col
    else:
        # Hex sRGB colour -> linear:
        h = info.get("color", "888888")
        rgb = tuple(((int(h[i:i + 2], 16) / 255.0) ** 2.2) for i in (0, 2, 4))
        col = (*rgb, 1.0)

    # Subtle weathering noise & bump:
    noise = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(box_vec(nt, 4.0), noise.inputs["Vector"])
    noise.inputs["Scale"].default_value = 3.0
    noise.inputs["Detail"].default_value = 3.0
    col_w = mix_color(nt, map_range(nt, noise.outputs["Fac"], 0.3, 0.75, 0.0, 0.35), col, (0.09, 0.07, 0.05))

    # Glossy dark window panes for dark vertex colours (same trick as buildings):
    r, g, b = sep_rgb(nt, col)
    mx = math_node(nt, "MAXIMUM", math_node(nt, "MAXIMUM", r, g), b)
    glass = math_node(nt, "LESS_THAN", mx, 0.028)
    rough = map_range(nt, glass, 0.0, 1.0, float(info.get("roughness", 0.8)), 0.14)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.15
    bump.inputs["Distance"].default_value = 0.006
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(col_w, bsdf.inputs["Base Color"])
    nt.links.new(rough, bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = float(info.get("metalness", 0.05))
    nt.links.new(glass, bsdf.inputs["Coat Weight"])
    bsdf.inputs["Coat Roughness"].default_value = 0.1
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_structure_part_material(info: dict, unit_scale: float = 1.0) -> object:
    """Building / bridge part materials with PBR maps at physical scale.

    unit_scale converts local object coordinates to metres (1/worldMetre for scene-unit
    instanced meshes; 4.0 for modelling-unit unit parts).
    """
    map_name = info.get("map") or ""
    mat_name_map = {
        "old_stone_wall_02_diff.jpg": ("old_stone_wall_02", 0.48, 0.6),
        "weathered_brown_planks_diff.jpg": ("weathered_brown_planks", 0.7, 0.3),
        "rough_plaster_brick_02_diff.jpg": ("rough_plaster_brick_02", 0.36, 0.35),
        "medieval_red_brick_diff.jpg": ("medieval_red_brick", 0.48, 0.55),
        "clay_roof_tiles_02_diff.jpg": ("clay_roof_tiles_02", 0.55, 0.4),
    }
    digest = hashlib_digest(info["matKey"])
    if map_name in mat_name_map:
        base, uv_scale, bump_s = mat_name_map[map_name]
        mat, nt, out = new_material(f"IFC_Struct_{base}_{digest[:6]}")
        vec = box_vec(nt, uv_scale * unit_scale)
        t = img_tex(nt, tex_name(base, "Diffuse"), vec, projection="BOX", blend=0.15)
        arm = img_tex(nt, tex_name(base, "arm"), vec, non_color=True, projection="BOX", blend=0.15)
        ar, ag, ab = sep_rgb(nt, arm.outputs["Color"])
        # Vertex colour tint:
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "Col"
        col = mix_color(nt, 0.85, t.outputs["Color"], attr.outputs["Color"], blend="MULTIPLY")
        # Damp moss/stain near ground on walls:
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        sepz = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(geo.outputs["Position"], sepz.inputs[0])
        # Use local object Z for wall base proximity:
        objz = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(objz_vec(nt), objz.inputs[0])
        grime = map_range(nt, objz.outputs["Z"], 0.05, 1.3, 0.72, 1.0)
        col_g = mix_color(nt, 1.0, col, (grime, grime, grime), blend="MULTIPLY")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        nt.links.new(col_g, bsdf.inputs["Base Color"])
        rough = map_range(nt, ag, 0.0, 1.0, 0.55, 0.95)
        nt.links.new(rough, bsdf.inputs["Roughness"])
        # AO from ARM red channel as gentle cavity multiplier:
        col_ao = mix_color(nt, 0.5, col_g, (ar, ar, ar), blend="MULTIPLY")
        nt.links.new(col_ao, bsdf.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.38
        bump.inputs["Distance"].default_value = 0.012
        nt.links.new(t.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        return mat

    # Bark, rock and other photo maps not in mat_name_map:
    other_maps = {
        "bark_willow_diff.jpg": "bark_willow_diff",
        "rock_moss_set_01.jpg": "rock_moss_set_01",
        "brown_mud_02_diff.jpg": "brown_mud_02",
        "grass_ground_diff.jpg": "grass_ground",
        "dirt_aerial_02_diff.jpg": "dirt_aerial_02",
    }
    if map_name in other_maps:
        mat, nt, out = new_material(f"IFC_Photo_{other_maps[map_name]}_{digest[:6]}")
        vec = box_vec(nt, 0.45 * unit_scale)
        p = _FIELD_DIR / map_name
        t = img_tex(nt, p if p.exists() else tex_name(other_maps[map_name], "Diffuse"), vec, projection="BOX", blend=0.2)
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        if info.get("vertexColors"):
            attr = nt.nodes.new("ShaderNodeAttribute")
            attr.attribute_name = "Col"
            col = mix_color(nt, 0.65, t.outputs["Color"], attr.outputs["Color"], blend="MULTIPLY")
            g = nt.nodes.new("ShaderNodeVectorMath")
            g.operation = "SCALE"
            nt.links.new(col, g.inputs[0])
            g.inputs["Scale"].default_value = 1.6
            nt.links.new(g.outputs["Vector"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.88
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.35
        bump.inputs["Distance"].default_value = 0.01
        nt.links.new(t.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
        return mat

    m = build_procedural_unit_material(info)
    # Name distinctly for structures so material deduplication is clear:
    m.name = f"IFC_StructPart_{hashlib_digest(info['matKey'])[:10]}"
    return m


def objz_vec(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    return tc.outputs["Object"]


def hashlib_digest(s: str) -> str:
    import hashlib
    return hashlib.sha256(s.encode()).hexdigest()


def build_track_shoe_material() -> object:
    mat, nt, out = new_material("IFC_Track_Steel_Mud")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    noise.inputs["Scale"].default_value = 18.0
    noise.inputs["Detail"].default_value = 4.0
    mud = map_range(nt, noise.outputs["Fac"], 0.38, 0.62, 0.15, 0.85)
    col = mix_color(nt, mud, (0.07, 0.065, 0.06), (0.075, 0.052, 0.032))
    rough = map_range(nt, mud, 0.0, 1.0, 0.38, 0.92)
    metal = map_range(nt, mud, 0.0, 1.0, 0.85, 0.12)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.45
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(col, bsdf.inputs["Base Color"])
    nt.links.new(rough, bsdf.inputs["Roughness"])
    nt.links.new(metal, bsdf.inputs["Metallic"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_track_mark_material() -> object:
    """Persistent wet track imprint ribbon: revealed by a keyframed Value node named Reveal."""
    mat, nt, out = new_material("IFC_Track_Imprint")
    transparent = nt.nodes.new("ShaderNodeBsdfTransparent")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs[0])  # UV.x = across track (0..1), UV.y = arc metres
    # Reveal along arc length: UV.y metres vs RevealMetres value node:
    rev = nt.nodes.new("ShaderNodeValue")
    rev.name = "RevealMetres"
    rev.outputs[0].default_value = 0.0
    passed = math_node(nt, "GREATER_THAN", rev.outputs[0], sep.outputs["Y"])
    # Chevron grouser pattern along Y and across X:
    chev = math_node(nt, "SINE", math_node(nt, "MULTIPLY_ADD", sep.outputs["Y"], 22.0, math_node(nt, "MULTIPLY", math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", sep.outputs["X"], 0.5)), 18.0)))
    chev_hi = map_range(nt, chev, -0.2, 0.8, 0.0, 1.0)
    # Soft edges across track width:
    edge = math_node(nt, "MULTIPLY", map_range(nt, sep.outputs["X"], 0.0, 0.12, 0.0, 1.0), map_range(nt, sep.outputs["X"], 1.0, 0.88, 0.0, 1.0))
    alpha = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", passed, edge), 0.72)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.55
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(chev_hi, bump.inputs["Height"])
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.028, 0.020, 0.013, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Specular IOR Level"].default_value = 0.55
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(alpha, mix.inputs[0])
    nt.links.new(transparent.outputs[0], mix.inputs[1])
    nt.links.new(bsdf.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return mat, rev.outputs[0]


def build_foliage_material(tex_path: Path, tint=(1.0, 1.0, 1.0), sat: float = 0.85, thresh: float = 0.42, translucency: float = 0.24, baked_rand: bool = False) -> object:
    name = f"IFC_Foliage_{tex_path.stem}_{int(thresh * 100)}_{'baked' if baked_rand else 'obj'}"
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat, nt, out = new_material(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    t = img_tex(nt, tex_path, tc.outputs["UV"])
    t.interpolation = "Linear"
    alpha_raw = t.outputs["Alpha"]

    if baked_rand:
        attr = nt.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "tint_rand"
        rnd = attr.outputs["Fac"]
    else:
        info = nt.nodes.new("ShaderNodeObjectInfo")
        rnd = info.outputs["Random"]
    bright = map_range(nt, rnd, 0.0, 1.0, 0.80, 1.15)

    # Direct multiply tint (no HueSaturation node: avoids per-hit RGB-HSV conversion cost in Cycles CPU).
    col1 = mix_color(nt, 1.0, t.outputs["Color"], tint, blend="MULTIPLY")
    col_b = nt.nodes.new("ShaderNodeVectorMath")
    col_b.operation = "SCALE"
    nt.links.new(col1, col_b.inputs[0])
    nt.links.new(bright, col_b.inputs["Scale"])

    # Diffuse-only foliage with exact binary alpha cutout (0 or 1): eliminates stochastic
    # alpha-roulette variance and avoids GGX specular closure cost on CPU Cycles.
    bsdf = nt.nodes.new("ShaderNodeBsdfDiffuse")
    nt.links.new(col_b.outputs["Vector"], bsdf.inputs["Color"])
    bsdf.inputs["Roughness"].default_value = 0.55

    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix_out = nt.nodes.new("ShaderNodeMixShader")
    cut = math_node(nt, "GREATER_THAN", alpha_raw, thresh)
    nt.links.new(cut, mix_out.inputs[0])
    nt.links.new(transp.outputs[0], mix_out.inputs[1])
    nt.links.new(bsdf.outputs["BSDF"], mix_out.inputs[2])
    nt.links.new(mix_out.outputs[0], out.inputs["Surface"])
    return mat


def build_3d_grass_material() -> object:
    mat, nt, out = new_material("IFC_Grass_Blades_3D")
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "Col"
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["UV"], sep.inputs[0])
    tip = map_range(nt, sep.outputs["Y"], 0.0, 1.0, 0.38, 1.25)
    col = mix_color(nt, 1.0, attr.outputs["Color"], (tip, tip, tip), blend="MULTIPLY")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(col, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.82
    bsdf.inputs["Specular IOR Level"].default_value = 0.2
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_plume_material(name: str, tint_rgb: tuple, base_strength: float, use_heat: bool = True) -> object:
    """Volumetric-atlas smoke/soil shader from field/plume.webp with per-object opacity/heat.

    Object custom properties read via Attribute(attribute_type='OBJECT'):
      p_opacity (float), p_heat (float)
    Mesh second UV map 'LocalUV' holds (-0.5..0.5, -0.5..0.5) quad coordinates.
    """
    mat, nt, out = new_material(name)
    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.uv_map = "UVMap"
    cloud_t = img_tex(nt, _FIELD_DIR / "plume.webp", uv_node.outputs["UV"], non_color=True)
    cloud_t.extension = "EXTEND"
    cloud_t.interpolation = "Linear"
    c_r, c_g, c_b = sep_rgb(nt, cloud_t.outputs["Color"])

    local_uv = nt.nodes.new("ShaderNodeUVMap")
    local_uv.uv_map = "LocalUV"
    lsep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(local_uv.outputs["UV"], lsep.inputs[0])
    # length(local) via Vector Math LENGTH on (x, y, 0):
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(lsep.outputs["X"], comb.inputs["X"])
    nt.links.new(lsep.outputs["Y"], comb.inputs["Y"])
    vlen = nt.nodes.new("ShaderNodeVectorMath")
    vlen.operation = "LENGTH"
    nt.links.new(comb.outputs[0], vlen.inputs[0])
    rho_edge = map_range(nt, vlen.outputs["Value"], 0.35, 0.475, 1.0, 0.0)

    a_obj = nt.nodes.new("ShaderNodeAttribute")
    a_obj.attribute_type = "OBJECT"
    a_obj.attribute_name = "p_opacity"
    alpha = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", c_r, rho_edge), a_obj.outputs["Fac"], clamp=True)

    # Lighting shade from atlas: factor = 0.27 + 1.19 * cloud_g + 0.17*(local_y+0.5)
    y_bias = math_node(nt, "MULTIPLY", math_node(nt, "ADD", lsep.outputs["Y"], 0.5), 0.17)
    shade = math_node(nt, "ADD", math_node(nt, "MULTIPLY_ADD", c_g, 1.19, 0.27), y_bias)
    col_scaled = nt.nodes.new("ShaderNodeVectorMath")
    col_scaled.operation = "SCALE"
    col_scaled.inputs[0].default_value = (*tint_rgb, )
    nt.links.new(math_node(nt, "MULTIPLY", shade, base_strength), col_scaled.inputs["Scale"])

    em_col = col_scaled.outputs["Vector"]
    if use_heat:
        a_heat = nt.nodes.new("ShaderNodeAttribute")
        a_heat.attribute_type = "OBJECT"
        a_heat.attribute_name = "p_heat"
        h_inner = math_node(nt, "MULTIPLY_ADD", c_b, 1.43, math_node(nt, "MULTIPLY_ADD", c_g, 0.25, 0.06), clamp=True)
        heat = math_node(nt, "MULTIPLY", a_heat.outputs["Fac"], h_inner)
        # Flame colour vec3(2.9, 1.12, 0.3) * heat (matches filmFX flame colour):
        flame_vec = nt.nodes.new("ShaderNodeCombineColor")
        nt.links.new(math_node(nt, "MULTIPLY", heat, 2.9), flame_vec.inputs["Red"])
        nt.links.new(math_node(nt, "MULTIPLY", heat, 1.12), flame_vec.inputs["Green"])
        nt.links.new(math_node(nt, "MULTIPLY", heat, 0.3), flame_vec.inputs["Blue"])
        add_v = nt.nodes.new("ShaderNodeVectorMath")
        add_v.operation = "ADD"
        nt.links.new(em_col, add_v.inputs[0])
        nt.links.new(flame_vec.outputs["Color"], add_v.inputs[1])
        em_col = add_v.outputs["Vector"]

    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(em_col, em.inputs["Color"])
    em.inputs["Strength"].default_value = 1.0

    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(alpha, mix.inputs[0])
    nt.links.new(transp.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return mat


def build_spark_material() -> object:
    mat, nt, out = new_material("IFC_Sparks_Hot")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1.0, 0.42, 0.10, 1.0)
    em.inputs["Strength"].default_value = 14.0
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


def build_debris_material() -> object:
    mat, nt, out = new_material("IFC_Soil_Clods")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 8.0
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.04, 0.028, 0.018, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_flash_light_material() -> object:
    mat, nt, out = new_material("IFC_Muzzle_Flash_Core")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1.0, 0.58, 0.18, 1.0)
    em.inputs["Strength"].default_value = 22.0
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat
