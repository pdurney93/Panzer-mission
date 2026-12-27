# Asset provenance and licences — Phase 2 offline Blender/Cycles reconstruction

This document records the origin, licence, modification history and hash verification for every asset
class used in the Phase 2 offline cinematic reconstruction (scene, materials, smoke/fire particles, audio
and exported replay data). It supplements — and is consistent with — `CREDITS.md` at the repository root.

Verify offline at any time with:

```bash
python3 tools/cinematic/verify_provenance.py
```

The script re-hashes every file in `cinematic/assets/PROVENANCE.json` (SHA-256 and byte size), checks
upstream source hashes and operation strings on derived maps, checks `licenses/CC-BY-4.0.txt`, and checks
that required attribution strings remain present in `CREDITS.md` and this document.

---

## 1. Generative-AI and network statement (precise scope)

- **Zero generative-AI image, video or audio models are used anywhere in Phase 2 rendering or audio
  synthesis.** No diffusion model, no Wan video-to-video model, no neural upscaler, no AI frame
  interpolation and no hosted render/AI service is called. Every movie frame is a native Cycles path-traced
  render at the output frame rate, and every WAV sample is deterministic non-ML DSP synthesis from recorded
  simulation cues (`render_audio.py` uses NumPy oscillators/noise with fixed seeds, one-pole filters,
  distance attenuation and speed-of-sound delay). Particle motion and smoke colours are analytic
  functions ported from `field/filmFX.js`, not learned models.
- **No runtime or render-time internet connection is required.** All CC0 textures/HDRIs, imported armour
  geometry, shaders and scripts are stored locally in the repository/package. The network was used **once
  during asset preparation** (`tools/cinematic/fetch_cc0_assets.py` and public Poly Haven info API for author
  metadata); re-rendering an existing package offline does not download anything. Poly Haven URLs are
  recorded in `PROVENANCE.json` for auditability only — scripts never fetch them during build or render.
- **Coding assistance disclosure**: Phase 1/2 Python, NumPy and GLSL-to-node shader scripts were authored
  with an AI coding assistant as software code. They contain no trained weights and perform conventional
  deterministic geometry, signal-processing and ray-tracing operations. This is distinct from generative
  media synthesis and is stated here for complete transparency.
- **Pre-existing baseline AI content (untouched, disclosed, not used in 3D renders)**:
  - `media/havel.png` (menu key art used by `field/command.css`) was generated for the baseline edition with
    **OpenAI ImageGen** (`CREDITS.md` paragraph 1). It is not used by Blender or by exported replay rendering.
  - Baseline Film Lab (`film_lab/`) contains optional FSRCNN ×2 (`FSRCNN_x2.pb`, Apache 2.0) and optional Wan
    video-to-video/API tooling (`wan.py`, `http_api.py`). None of these were invoked for Phase 2 stills,
    MP4 or audio, and FSRCNN is not packaged into Android.

---

## 2. Imported vehicle geometry — CC BY 4.0 (Joanthan To / Toshueyi)

The Blender scene uses the game's adapted, pre-split `.bin` chassis meshes (`media/armour/*.bin`) for
archetypes present in the recorded Havel Gate replay:

| `.bin` file | Original Sketchfab work (CC BY 4.0) | Author | Game adaptations already applied upstream (per `CREDITS.md`) |
|---|---|---|---|
| `media/armour/sherman.bin` | [M4A375W Sherman Medium Tank](https://sketchfab.com/3d-models/m4a375w-sherman-medium-tank-toshueyi-4fc8d15fb5ae4f9490ae053b8c09e10b) | Joanthan To ([Toshueyi](https://sketchfab.com/Toshueyi)) | Welding and rescaling parts, adjusting gun elevation, replacing surface materials and markings, splitting moving parts, baking occlusion into `patina`/surface channels, repacking geometry |
| `media/armour/panzer4.bin` | [Panzer IV Ausf H Medium Tank](https://sketchfab.com/3d-models/panzer-iv-ausf-h-medium-tank-toshueyi-6bf5b3574e74428d8514889c048142a9) | Joanthan To (Toshueyi) | Same adaptation pipeline |
| `media/armour/pershing.bin` | [Pershing Medium Tank](https://sketchfab.com/3d-models/pershing-medium-tank-toshueyi-5eec91d696f041e6b82a6795ff6109f8) | Joanthan To (Toshueyi) | Same adaptation pipeline (Pershing archetype not spawned in this recorded Havel Gate turn; asset present in repo and supported by scripts) |
| `media/armour/panther.bin` | [Panzer V Panther Medium Tank](https://sketchfab.com/3d-models/panzer-v-panther-medium-tank-b4693513fec841bbad571fbd0120ce95) | Joanthan To (Toshueyi) | Same adaptation pipeline (Panther not in recorded turn's deployed order of battle — **not** inserted into the replay reconstruction because doing so would fabricate a unit contradicting the simulation) |

Original GLB conversions came from Objaverse 1.0 (`https://huggingface.co/datasets/allenai/objaverse`),
as credited in `CREDITS.md`. Geometry adapted from Toshueyi's CC BY 4.0 works **remains licensed CC BY 4.0**
(adapted material). Licence URL: <https://creativecommons.org/licenses/by/4.0/> (official legal text also
stored locally at `licenses/CC-BY-4.0.txt`).

**Phase 2-specific modifications on top of the game's `.bin` geometry**:
- Mesh vertices and normals are axis-swizzled from Three.js `(x, y, z)` to Blender `(x, -z, y)` and placed at
  the exact replay pose matrices sampled from `updateCinema` (no new sculpting or AI remeshing).
- Materials on imported `full` parts are Cycles Principled BSDF node graphs (`build_armour_material` in
  `tools/cinematic/blender_materials.py`) porting the game's `field/armour.js` fragment shader formulas
  (paint plate, wavy camo, stencils, dirt, cavity AO, metalness/roughness) plus an additive `CharAmount`
  char-darkening factor driven by the recorded `wreck` flag on destroyed units. Meshes themselves are
  unchanged from the exported `.bin` vertex buffers.

**Attribution requirement for sharing Phase 2 renders / MP4 / screenshots**: any public redistribution of
images or video showing the Sherman or Panzer IV geometry must carry (and the deliverable bundle and docs
do carry) attribution substantially equivalent to:

> Includes adapted 3D vehicle geometry ("M4A375W Sherman Medium Tank", "Panzer IV Ausf H Medium Tank" and
> related models) by **Joanthan To (Toshueyi, sketchfab.com/Toshueyi)**, licensed under **CC BY 4.0**
> (<https://creativecommons.org/licenses/by/4.0/>), adapted by Iron Front Command (rescaled, parts split,
> gun elevation adjusted, materials/markings replaced, occlusion baked) and rendered in Blender Cycles
> with further material shader adaptation. Original works linked in `CREDITS.md`.

`CREDITS.md` with full Sketchfab URLs must be copied alongside deliverables or linked alongside any
exported video (`encode_video.py` does not yet write MP4 `copyright`/`comment` metadata tags; add them
when wiring final MP4 export).

Other vehicles in Havel Gate (`M10 Wolverine`, `M8 Greyhound`, rifle platoons, artillery) use the game's own
procedural geometry (`field/renderer.js`, `field/equipment.js`), part of the supplied Iron Front Command
project. No external model was substituted for them.

---

## 3. Poly Haven CC0 assets

All Poly Haven files used by Phase 2 are **CC0 1.0** (`https://polyhaven.com/license`, public domain
dedication). Full provenance (SHA-256 of local file, upstream URL, source page URL, `sourceSha256` for
derived files, operation string and authors) is machine-readable in `cinematic/assets/PROVENANCE.json`.

### 3.1 Assets already shipped in `field/` by baseline v20 (reused directly from `field/`)

- Textures: `bark_willow_diff.jpg` (Bark Willow — Dario Barresi, Dimitrios Savva), `rock_moss_set_01.jpg`
  (Rock Moss Set 01 — Kless Gyzen), plus sky panorama reference `kloofendal.jpg` (Kloofendal 28d Misty Pure
  Sky — Jenelle van Heerden and Greg Zaal; Phase 2 lighting uses the full 2K `.hdr` listed below).
- Alpha cutout WebP sheets composed by the game from CC0 Poly Haven maps (`CREDITS.md` documents the exact
  source crops):
  - `bough.webp` — leaf cutouts from **Tree Small 02** (Rico Cilliers) arranged on the game's twigs;
  - `needles.webp` — fir sprigs from **Fir Tree 01** (Rob Tuytel, Rico Cilliers);
  - `sward.webp` — grass clumps from **Grass Medium 01** (Rob Tuytel, Rico Cilliers);
  - `fern.webp` — fronds from **Fern 02** (Rob Tuytel, Rico Cilliers), colour + alpha maps.
- Glow/particle atlas **`field/plume.webp`**: game-authored 4×4 RGB procedural/smoke density atlas (576×576,
  RGB — density in red, lighting in green, heat in blue per `field/filmFX.js`). Shipped with the supplied
  project (`CREDITS.md` / `AUDIT.md` attribution to original project's combat renderer and assets). Phase 2
  reads it non-destructively (`Non-Color` half-precision texture) and ports the exact `filmFX` fragment math.
- Effect smoke/dust/flame lighting: computed in shader and Blender point lights from recorded cues — no
  external flame/smoke footage or AI texture is used.

### 3.2 Newly fetched Poly Haven textures and HDRIs in `cinematic/assets/` (downloaded via `fetch_cc0_assets.py`)

12 diffuse 2K JPEGs, 2 HDRI 2K `.hdr` files and 24 derived 1K normal/ARM JPEGs = **38 files, 59.34 MB total**.
All authors below were cross-checked against `CREDITS.md` and the official Poly Haven info API
(`https://api.polyhaven.com/info/<slug>`) for the two HDRIs.

| Local file(s) | Poly Haven asset | Authors | Type and Phase 2 modification |
|---|---|---|---|
| `brown_mud_02_diff_2k.jpg`, `brown_mud_02_nor_gl_1k.jpg`, `brown_mud_02_arm_1k.jpg` | [Brown Mud 02](https://polyhaven.com/a/brown_mud_02) | Rob Tuytel | Diffuse 2K original; nor_gl and ARM downsampled 2K→1K (derived, hashes recorded) |
| `clay_roof_tiles_02_diff_2k.jpg`, `clay_roof_tiles_02_nor_gl_1k.jpg`, `clay_roof_tiles_02_arm_1k.jpg` | [Clay Roof Tiles 02](https://polyhaven.com/a/clay_roof_tiles_02) | Amal Kumar | Same 2K diffuse + derived 1K maps |
| `dirt_aerial_02_diff_2k.jpg`, `dirt_aerial_02_nor_gl_1k.jpg`, `dirt_aerial_02_arm_1k.jpg` | [Dirt Aerial 02](https://polyhaven.com/a/dirt_aerial_02) | Rob Tuytel | Same 2K diffuse + derived 1K maps |
| `forest_ground_04_diff_2k.jpg`, `forest_ground_04_nor_gl_1k.jpg`, `forest_ground_04_arm_1k.jpg` | [Forest Ground 04](https://polyhaven.com/a/forest_ground_04) | Rob Tuytel, Rico Cilliers | Same 2K diffuse + derived 1K maps |
| `grass_ground_diff_2k.jpg`, `grass_ground_nor_gl_1k.jpg`, `grass_ground_arm_1k.jpg` | [Grass Ground](https://polyhaven.com/a/grass_ground) | Charlotte Baglioni | Same 2K diffuse + derived 1K maps |
| `grass_path_2_diff_2k.jpg`, `grass_path_2_nor_gl_1k.jpg`, `grass_path_2_arm_1k.jpg` | [Grass Path 2](https://polyhaven.com/a/grass_path_2) | Rob Tuytel | Same 2K diffuse + derived 1K maps |
| `leafy_grass_diff_2k.jpg`, `leafy_grass_nor_gl_1k.jpg`, `leafy_grass_arm_1k.jpg` | [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni | Same 2K diffuse + derived 1K maps |
| `medieval_red_brick_diff_2k.jpg`, `medieval_red_brick_nor_gl_1k.jpg`, `medieval_red_brick_arm_1k.jpg` | [Medieval Red Brick](https://polyhaven.com/a/medieval_red_brick) | Rob Tuytel | Same 2K diffuse + derived 1K maps |
| `old_stone_wall_02_diff_2k.jpg`, `old_stone_wall_02_nor_gl_1k.jpg`, `old_stone_wall_02_arm_1k.jpg` | [Old Stone Wall 02](https://polyhaven.com/a/old_stone_wall_02) | Charlotte Baglioni | Same 2K diffuse + derived 1K maps |
| `rough_plaster_brick_02_diff_2k.jpg`, `rough_plaster_brick_02_nor_gl_1k.jpg`, `rough_plaster_brick_02_arm_1k.jpg` | [Rough Plaster Brick 02](https://polyhaven.com/a/rough_plaster_brick_02) | Rob Tuytel | Same 2K diffuse + derived 1K maps |
| `rusty_metal_05_diff_2k.jpg`, `rusty_metal_05_nor_gl_1k.jpg`, `rusty_metal_05_arm_1k.jpg` | [Rusty Metal 05](https://polyhaven.com/a/rusty_metal_05) | Amal Kumar | Same 2K diffuse + derived 1K maps (also used as `coat` in imported armour shader) |
| `weathered_brown_planks_diff_2k.jpg`, `weathered_brown_planks_nor_gl_1k.jpg`, `weathered_brown_planks_arm_1k.jpg` | [Weathered Brown Planks](https://polyhaven.com/a/weathered_brown_planks) | Dimitrios Savva, Rico Cilliers | Same 2K diffuse + derived 1K maps |
| `kloofendal_overcast_puresky_2k.hdr` | [Kloofendal Overcast (Pure Sky)](https://polyhaven.com/a/kloofendal_overcast_puresky) | **Greg Zaal** (verified via Poly Haven API `authors = {"Greg Zaal": "All"}`) | 2K Radiance `.hdr` downloaded unmodified; overcast world lighting |
| `kloofendal_misty_morning_puresky_2k.hdr` | [Kloofendal Misty Morning (Pure Sky)](https://polyhaven.com/a/kloofendal_misty_morning_puresky) | **Greg Zaal** (verified via Poly Haven API `authors = {"Greg Zaal": "All"}`) | 2K `.hdr` downloaded unmodified; alternative mood preset available |

**Derived map method (exact, reproducible offline)**: `tools/cinematic/make_derived_maps.py` takes each
native Poly Haven `nor_gl_2k.jpg` and `arm_2k.jpg` (GL-convention normal maps, native Poly Haven ARM maps —
not re-packed from other channels) and downsamples from `2048×2048` to `1024×1024` using **Pillow Lanczos**
resampling, saving JPEG at **quality = 92, subsampling = 0 (4:4:4)**. This was done to halve linear texture
memory on the 4 GB RAM Cycles CPU sandbox and for faster 1K texture cache behaviour. Normal map strength is
applied in shader (`ShaderNodeNormalMap` on `Non-Color` images, half precision set for Cycles RAM). Upstream
2K `nor_gl`/`arm` files were not kept on disk after derivation, so `PROVENANCE.json` records both their
`sourceSha256` and `url` (so a re-fetch can verify upstream identity) and the local 1K file's `sha256` (which
is what `verify_provenance.py` checks offline). `fetch_cc0_assets.py` calls `make_derived_maps.main()` at
the end so a full asset fetch reproduces both 2K diffuse/HDRIs and derived 1K maps deterministically.

---

## 4. Procedural materials, buildings, rocks, roads and water

- Terrain uses CC0 diffuse/normal maps above plus the game's exported `road_mask.png` (painted from the
  game's own `landscape.paint(ctx)` road/contact/rut canvas) and per-vertex `cover` attributes exported from
  `fieldSurface` geometry. Node graph (`build_terrain_material`) blends grass, forest floor and wet mud —
  conventional shader arithmetic only.
- Buildings, bridges, fences, rocks and foliage prototype geometry come from the recorded scene's own
  `instancedGroups` and `statics` exported from the game (`grove.bin` Poly Haven Tree Small 02 / Fern 02 /
  Rock Moss Set 01 meshes plus game's procedural buildings/bridge meshes). All mesh source credits are in
  `CREDITS.md` ("Scenery meshes in v18").
- Rock materials use `rock_moss_set_01.jpg` (CC0, Kless Gyzen) via `build_structure_part_material`; bark
  uses `bark_willow_diff.jpg` (CC0, Dario Barresi, Dimitrios Savva).

---

## 5. Audio provenance

`soundtrack.wav` (48 kHz, stereo, 16-bit PCM, 24.000 s) is generated entirely by
`tools/cinematic/render_audio.py`:
- Gunshots and explosions synthesised from seeded white noise bursts + exponentially decaying envelopes +
  resonant low-pass body oscillators (`synth_gunshot`, `synth_explosion`), with fixed per-event deterministic
  seed derived from recorded event index/time.
- Continuous engine and track-rattle sound beds use phase-integrated oscillators (frequency modulated by
  recorded unit `speed_env`) plus filtered noise wind bed — deterministic across runs given identical inputs.
- Spatialisation: speed-of-sound `343 m/s` fixed arrival time `t_emit + distance / 343`, equal-power stereo
  pan from direction relative to camera basis (`cinematography.npz`), inverse-distance gain and
  air-absorption low-pass. Peak normalised to `0.84` linear. No sound samples, sample libraries or AI audio
  models used.

---

## 6. Font and library notices relevant to provenance

No font files are embedded into rendered video pixels by Blender (Blender default font is used only if text
objects are added; cinematic renders contain no text overlays). Pre-existing game font licences (`Anton.txt`,
`NotoSans.txt` — SIL Open Font License) and library licences (`Three.txt`, `React.txt`, `React-Router.txt`,
`Lucide.txt`, `mp4-muxer.txt` MIT, `Mediabunny-LICENSE.txt` **MPL-2.0**, `FSRCNN.txt` Apache 2.0 for desktop-only
FSRCNN) remain in `licenses/`. `ffmpeg` (used offline for H.264/AAC MP4 encoding via `encode_video.py`) is an
external command-line tool invoked only at encode time and is never bundled into the Android APK.
