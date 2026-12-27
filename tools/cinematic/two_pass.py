"""Two-pass Cycles rendering with deterministic alpha-over compositing of particle effects.

Why two passes:
Cycles path tracing evaluates alpha shaders (MixShader/AddShader of Transparent and Emission) by
stochastic closure sampling at every surface hit. With tens of overlapping smoke/fire billboards,
per-pixel variance (stipple) stays high even at 32-48 samples and confuses adaptive sampling.

Pass 1 (BG): the opaque/terrain/foliage/unit scene rendered without FX objects. Adaptive sampling
and OIDN denoising work well here because there is no stochastic smoke alpha. Mist compositor nodes
run normally and produce the linear haze-corrected background.

Pass 2 (FX): film_transparent=True, non-FX meshes temporarily switched to Holdout occluder materials
(solid Holdout for opaque meshes; MixShader(Transparent, Holdout, binary cut) for alpha-cutout foliage
so binary cutout adds zero Monte Carlo variance). FX materials use MixShader(fac=alpha,
Transparent(white), Emission(rgb, strength=1)), which writes exact premultiplied C=alpha*rgb, A=alpha
to float EXR. Compositing node trees are disabled for this pass so no mist is added to smoke alpha.

Composite (linear scene-referred float, before AgX display transform):
  premultiplied FX RGB and FX alpha are filtered with a small separable Gaussian (sigma_px, conventional
  image filtering, no AI denoiser on FX), then:
      comp = fx_rgb_filtered + (1 - fx_a_filtered) * bg_rgb
  The result is written through Blender's normal view transform (AgX + exposure) to PNG or video frame.

Pure Blender 4.2+ / NumPy, no external dependencies.
"""
from pathlib import Path
import math
import numpy as np
import bpy


def gauss_blur_separable(arr: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0.05:
        return arr.astype(np.float64, copy=False)
    arr64 = np.asarray(arr, dtype=np.float64)
    rad = int(max(1, round(3.0 * sigma)))
    x = np.arange(-rad, rad + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    out = arr64
    for axis in (0, 1):
        pad_w = [(0, 0)] * arr64.ndim
        pad_w[axis] = (rad, rad)
        pad = np.pad(out, pad_w, mode="edge")
        res = np.zeros_like(out, dtype=np.float64)
        n0 = arr64.shape[axis]
        for i, w in enumerate(k):
            sl = [slice(None)] * arr64.ndim
            sl[axis] = slice(i, i + n0)
            res += w * pad[tuple(sl)]
        out = res
    return out


def _build_solid_holdout():
    m = bpy.data.materials.new("IFC_FXOccluder_SolidHoldout")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    ho = nt.nodes.new("ShaderNodeHoldout")
    nt.links.new(ho.outputs[0], out.inputs["Surface"])
    return m


def _build_cutout_holdout(orig_mat):
    name = f"IFC_FXOccluder_{orig_mat.name}"
    ex = bpy.data.materials.get(name)
    if ex is not None:
        return ex
    # Find alpha texture + threshold from existing foliage material graph:
    tex_img = None
    thresh = 0.45
    for n in orig_mat.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None and tex_img is None:
            tex_img = n.image
        if n.type == "MATH" and n.operation == "GREATER_THAN" and not n.inputs[1].is_linked:
            thresh = float(n.inputs[1].default_value)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    mix = nt.nodes.new("ShaderNodeMixShader")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    ho = nt.nodes.new("ShaderNodeHoldout")
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(ho.outputs[0], mix.inputs[2])
    if tex_img is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = tex_img
        t.interpolation = "Linear"
        gt = nt.nodes.new("ShaderNodeMath")
        gt.operation = "GREATER_THAN"
        gt.inputs[1].default_value = thresh
        nt.links.new(t.outputs["Alpha"], gt.inputs[0])
        nt.links.new(gt.outputs[0], mix.inputs[0])
    else:
        mix.inputs[0].default_value = 1.0
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return m


class TwoPassController:
    """Prepares and executes BG and FX passes per frame and writes the composited frame."""

    def __init__(self, scene, fx_blur_sigma: float = 1.1):
        self.scene = scene
        self.fx_blur_sigma = float(fx_blur_sigma)
        self.fx_objs = [o for o in bpy.data.objects if o.type == "MESH" and "p_op" in o]
        fx_set = set(self.fx_objs)

        # Dedicated collection for FX objects so BG pass hides them with one flag:
        fx_col = bpy.data.collections.get("IFC_VFX_PassCollection")
        if fx_col is None:
            fx_col = bpy.data.collections.new("IFC_VFX_PassCollection")
            scene.collection.children.link(fx_col)
        for o in self.fx_objs:
            if o.name not in fx_col.objects:
                fx_col.objects.link(o)
        for o in self.fx_objs:
            for c in list(o.users_collection):
                if c != fx_col:
                    c.objects.unlink(o)
        self.fx_col = fx_col

        # Occluder material mapping:
        self.solid_hold = _build_solid_holdout()
        self.non_fx_objs = [o for o in bpy.data.objects if o.type == "MESH" and o not in fx_set]
        self.orig_slots = {}
        self.fx_slot_mats = {}
        for o in self.non_fx_objs:
            mats = []
            for sl in o.material_slots:
                m = sl.material
                mats.append(m)
            self.orig_slots[o.name] = mats
            fx_mats = []
            for m in mats:
                if m is None:
                    fx_mats.append(self.solid_hold)
                    continue
                has_tr = m.use_nodes and any(n.type == "BSDF_TRANSPARENT" for n in m.node_tree.nodes)
                if has_tr:
                    fx_mats.append(_build_cutout_holdout(m))
                else:
                    fx_mats.append(self.solid_hold)
            self.fx_slot_mats[o.name] = fx_mats

        self._bg_settings_snapshot = None

    def _set_occluder_mode(self, enabled: bool):
        for o in self.non_fx_objs:
            mats = self.fx_slot_mats[o.name] if enabled else self.orig_slots[o.name]
            for sl, m in zip(o.material_slots, mats):
                # Most foliage meshes are linked. Reassigning every instance
                # tags the same mesh for a dependency graph update thousands of times.
                if sl.material != m:
                    sl.material = m

    def render_frame(self, frame: int, out_png: Path, work_dir: Path, bg_samples: int = 32,
                     fx_samples: int = 24, bg_adaptive: bool = True, bg_adaptive_threshold: float = 0.035,
                     bg_transparent_max: int = 48, keep_exr: bool = False):
        import time
        sc = self.scene
        work_dir = Path(work_dir)
        work_dir.mkdir(parents=True, exist_ok=True)
        bg_exr = work_dir / f"bg_{frame:04d}.exr"
        fx_exr = work_dir / f"fx_{frame:04d}.exr"

        prev_fmt = sc.render.image_settings.file_format
        prev_depth = sc.render.image_settings.color_depth
        prev_mode = sc.render.image_settings.color_mode
        prev_ft = sc.render.film_transparent
        prev_comp = sc.render.use_compositing
        prev_max_b = sc.cycles.max_bounces
        prev_dif_b = sc.cycles.diffuse_bounces
        prev_glo_b = sc.cycles.glossy_bounces
        prev_transp_b = sc.cycles.transparent_max_bounces
        prev_trans_b = sc.cycles.transmission_bounces
        prev_adapt = sc.cycles.use_adaptive_sampling
        prev_spp = sc.cycles.samples
        prev_denoise = sc.cycles.use_denoising
        prev_dn_passes = sc.cycles.denoising_input_passes
        prev_dn_pref = sc.cycles.denoising_prefilter

        # ---------- PASS 1: BG ----------
        self.fx_col.hide_render = True
        sc.render.film_transparent = False
        sc.render.use_compositing = True
        sc.cycles.max_bounces = 3
        sc.cycles.diffuse_bounces = 1
        sc.cycles.glossy_bounces = 1
        sc.cycles.transmission_bounces = 1
        sc.cycles.transparent_max_bounces = int(bg_transparent_max)
        sc.cycles.use_adaptive_sampling = bool(bg_adaptive)
        if bg_adaptive:
            sc.cycles.adaptive_threshold = float(bg_adaptive_threshold)
            sc.cycles.adaptive_min_samples = min(8, int(bg_samples))
        sc.cycles.samples = int(bg_samples)
        sc.cycles.use_denoising = prev_denoise
        sc.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        sc.cycles.denoising_prefilter = "FAST"
        sc.render.image_settings.file_format = "OPEN_EXR"
        sc.render.image_settings.color_depth = "16"
        sc.render.image_settings.color_mode = "RGBA"
        sc.render.image_settings.exr_codec = "ZIP"
        sc.render.filepath = str(bg_exr)
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        t_bg = time.time() - t0

        # ---------- PASS 2: FX ----------
        self.fx_col.hide_render = False
        self._set_occluder_mode(True)
        sc.render.film_transparent = True
        sc.render.use_compositing = False
        sc.cycles.max_bounces = 0
        sc.cycles.diffuse_bounces = 0
        sc.cycles.glossy_bounces = 0
        sc.cycles.transmission_bounces = 0
        sc.cycles.transparent_max_bounces = 128
        sc.cycles.use_adaptive_sampling = False
        sc.cycles.samples = int(fx_samples)
        sc.cycles.use_denoising = False
        sc.render.image_settings.file_format = "OPEN_EXR"
        sc.render.image_settings.color_depth = "16"
        sc.render.image_settings.color_mode = "RGBA"
        sc.render.image_settings.exr_codec = "ZIP"
        sc.render.filepath = str(fx_exr)
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        t_fx = time.time() - t0

        # Restore scene state before compositing & next frame:
        self._set_occluder_mode(False)
        sc.render.film_transparent = prev_ft
        sc.render.use_compositing = prev_comp
        sc.cycles.max_bounces = prev_max_b
        sc.cycles.diffuse_bounces = prev_dif_b
        sc.cycles.glossy_bounces = prev_glo_b
        sc.cycles.transparent_max_bounces = prev_transp_b
        sc.cycles.transmission_bounces = prev_trans_b
        sc.cycles.use_adaptive_sampling = prev_adapt
        sc.cycles.samples = prev_spp
        sc.cycles.use_denoising = prev_denoise
        sc.cycles.denoising_input_passes = prev_dn_passes
        sc.cycles.denoising_prefilter = prev_dn_pref

        # ---------- COMPOSITE in linear float ----------
        t0 = time.time()
        im_bg = bpy.data.images.load(str(bg_exr), check_existing=False)
        im_fx = bpy.data.images.load(str(fx_exr), check_existing=False)
        W = int(sc.render.resolution_x * sc.render.resolution_percentage / 100)
        H = int(sc.render.resolution_y * sc.render.resolution_percentage / 100)
        pbg = np.empty(W * H * 4, dtype=np.float32)
        pfx = np.empty(W * H * 4, dtype=np.float32)
        im_bg.pixels.foreach_get(pbg)
        im_fx.pixels.foreach_get(pfx)
        bpy.data.images.remove(im_bg)
        bpy.data.images.remove(im_fx)
        pbg = pbg.reshape(H, W, 4)[::-1]
        pfx = pfx.reshape(H, W, 4)[::-1]

        fx_rgb_b = gauss_blur_separable(pfx[:, :, :3], self.fx_blur_sigma)
        fx_a_b = np.clip(gauss_blur_separable(pfx[:, :, 3:4], self.fx_blur_sigma), 0.0, 1.0)
        comp_lin = np.maximum(fx_rgb_b + (1.0 - fx_a_b) * pbg[:, :, :3], 0.0)
        comp_rgba = np.ones((H, W, 4), dtype=np.float32)
        comp_rgba[:, :, :3] = comp_lin[::-1].astype(np.float32)

        old = bpy.data.images.get("IFC_CompOut")
        if old is not None:
            bpy.data.images.remove(old)
        im_out = bpy.data.images.new("IFC_CompOut", width=W, height=H, alpha=False, float_buffer=True)
        im_out.pixels.foreach_set(comp_rgba.ravel())
        sc.render.image_settings.file_format = "PNG"
        sc.render.image_settings.color_depth = "8"
        sc.render.image_settings.color_mode = "RGB"
        sc.render.filepath = str(out_png)
        im_out.save_render(str(out_png), scene=sc)
        bpy.data.images.remove(im_out)
        t_c = time.time() - t0

        sc.render.image_settings.file_format = prev_fmt
        sc.render.image_settings.color_depth = prev_depth
        sc.render.image_settings.color_mode = prev_mode
        if not keep_exr:
            try:
                bg_exr.unlink()
                fx_exr.unlink()
            except OSError:
                pass
        return {"frame": int(frame), "bg_s": round(t_bg, 3), "fx_s": round(t_fx, 3), "comp_s": round(t_c, 3),
                "total_s": round(t_bg + t_fx + t_c, 3), "bg_samples": int(bg_samples), "fx_samples": int(fx_samples)}
