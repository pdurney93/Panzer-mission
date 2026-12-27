# Offline Blender/Cycles cinematic reconstruction — status, usage and pause notes

Scope: Phase 2 offline experiment for the spec's six-shot reconstruction (`S1`–`S6`) of the recorded
Havel Gate round-3 WEGO engagement. Game runtime, simulation, rules and Android source files are **not**
modified by Phase 1 or Phase 2. Conventional rendering only: **no generative-AI images, video, audio or
frame interpolation** at any stage, and no internet, subscription or AI credits are needed to render once
assets are present on disk.

**Status at pause (2026-12-27):** experimental work in progress, **not** a finished film. Do not treat any
frame or the pipeline as "photorealistic" or as a released feature.

What is complete and verified:
- Deterministic replay export (`export_replay.py` + `browser_export.js`) of three deterministic Havel Gate
  rounds with fixed seed/`rngState`, saved-state round-trip equality, and per-frame unit/wheel/recoil/wreck
  poses. Two independent browser export passes produced identical state SHA-256
  `8cc0f60c300f6eb5ba623e0d780ae9156d344aa54bf3c43e728b8e853e2a2337` and `rngState = 1752666520`.
- Package QA (`verify_cinematic.py`) passes all 24 checks on `cinematic/replays/havel-gate-round3` with
  `soundtrack.wav` (`qa_report.json` stored alongside; no `--video` report exists because the final MP4 was
  not rendered).
- Asset provenance check (`verify_provenance.py`) passes: 38 `PROVENANCE.json` entries, 24 derived maps,
  59,337,346 bytes, SHA-256 and byte sizes match, CC BY 4.0 licence text and attribution tokens present.
- Six-shot cinematography (`cinematographer.py`) adapted to recorded events only; lenses synced into
  `manifest.json` and `shot_plan.json`:
  - S1 low ground-level rear-quarter track behind M10 on muddy road (30 mm, f/4.0, time-warped to ~4.5 m/s).
  - S2 countryside / bridge / houses / water / haze establishing view (40 mm, f/8.0).
  - S3 long-lens Sherman partially concealed by hedgerow at ~210 m, frustum ray occlusion search verified
    full hull NDC ray clearance before near cover (240 mm, f/5.6).
  - S4 Sherman turret finishes traverse and fires with recoil, muzzle flash and pressure dust; discharge
    step time maps to Blender frame 290 (`i = 4.3128` s step clock) (58 mm, f/4.0).
  - S5 impact on Panzer IV 12 at recorded penetration step time (Blender frame 370, `i = 4.6728` s),
    wreck flag and recorded gun-forward envelope (6.5296 m vs 7.02 m profile, delta `-0.4904 m`) faithfully recorded (70 mm, f/4.0, 26 m).
  - S6 wider aftermath / advance with wreck smoke, M10 and infantry in frame (28 mm, f/8.0).
- Audio synthesiser (`render_audio.py`) produces 48 kHz stereo 24.0 s WAV from the same recorded cues
  mapped to film time, with speed-of-sound delay (`343 m/s`), stereo pan, distance attenuation and air
  absorption; peak 0.84, no clipping.

What is **not** complete (pause point):
- Final 24 s MP4 movie: **not rendered**. No final `.blend`, no final high-resolution S1–S6 still sign-off,
  no before/after plate run, no full-movie `ffprobe` QA and no unmodified repo test-suite or APK rebuild
  runs after Phase 2 additions (game code is unchanged).
- `two_pass.py` (`TwoPassController`) is implemented and benchmarked on frames 293 and 370 via an external
  harness, **but is not yet wired as a CLI option into `render_cinematic.py`** (which currently renders
  single-pass frames with OIDN denoising). The two 960x540 two-pass benchmark frames had low smoke high-pass
  noise (`0.0081` and `0.0123` std) but were **not visually inspected** before pausing.
- Remaining blockers to resume: (1) reduce two-pass BG cost from ~45–60 s/frame at 960x540 on 2 CPU cores
  (foliage alpha-cutout ray cost and per-frame Holdout material swaps dominate); (2) wire `TwoPassController`
  into `render_cinematic.py` with a `--fx-mode` switch and smoke-test it; (3) render and visually inspect
  S1–S6 stills, correct framing/FX density (S5 had large lobe billboards before `near_fade` widening);
  (4) render resumable full movie, encode, verify, run repo tests and APK build.

## What is on GitHub vs in the offline git bundle

GitHub `main` (pushed via GitHub MCP `push_files`, because the sandbox has no local git credentials;
verified by comparing GitHub git blob SHA-1s against local `git hash-object`):
- All Phase 1/2 Python and JS scripts under `tools/cinematic/`, the four Phase 1–2 Markdown docs under `docs/`,
  `CREDITS.md`, `README.md`, `.gitignore`, `licenses/CC-BY-4.0.txt`, `cinematic/assets/PROVENANCE.json`,
  and `cinematography.json`, `qa_report.json` and `soundtrack.audio_report.json` inside
  `cinematic/replays/havel-gate-round3/`.
- Because GitHub commits were created through MCP `push_files` (text content per commit), the commit SHAs on
  GitHub differ from the three local stage commits recorded in the git bundle; all 35 files listed above were
  verified byte-identical by comparing GitHub recursive-tree git blob SHA-1s against local `git hash-object`
  (35/35 match at head `0e707f658957149e0facd5fd3d9e9225c1ecfe86`, with this documentation note pushed
  immediately after). Recursive-tree comparison also confirms zero changes to game, simulation, test or
  Android files (`field/`, `src/`, `tests/`, `android/`, `scripts/`, `package.json`, `index.html`, `build.sh`)
  relative to baseline commit `6367b1b9345d71f9ccf34824a0db55b0b31cb736`.

Only in the downloadable self-contained **git bundle** (`Panzer-mission-phase1-2-pause.bundle` in the
session output artifacts) or via local regeneration:
- Binary package buffers and large package JSONs (`geometry.bin.gz` 20.2 MB, `anim_pivots.bin.gz`, `tracks.npz`,
  `cinematography.npz`, `road_mask.png`, `soundtrack.wav` 4.6 MB, `manifest.json` 682 KB, `shot_plan.json`
  82 KB, `simulation_record.json` 317 KB) — all regenerated by `export_replay.py` + `cinematographer.py` +
  `render_audio.py` and all committed in the local git bundle history.
- Downloaded CC0 Poly Haven textures/HDRIs under `cinematic/assets/` (57 MB) and derived 1K maps (only
  `PROVENANCE.json` is on GitHub).

To restore the full offline state from the bundle (includes all commits, binary assets and CC0 files):

```bash
git clone Panzer-mission-phase1-2-pause.bundle Panzer-mission
cd Panzer-mission
git checkout main
```

If starting from GitHub instead, binary assets require either `python3 tools/cinematic/export_replay.py`
(local browser export, offline once repo is present) and `render_audio.py`, plus `fetch_cc0_assets.py` +
`make_derived_maps.py` (which need internet access to download Poly Haven CC0 files once; afterwards
rendering is fully offline).

## Requirements and installation (offline once installed)

- Blender 4.2 LTS or newer (tested with headless Blender 4.2.23 LTS on Linux CPU; no add-ons required).
- Python 3.10+ with `numpy`, `pillow` (plates), `playwright` (browser export / baseline capture only),
  `ffmpeg` and `ffprobe` on `PATH` for MP4 encoding. Blender bundles its own Python + NumPy; run Blender
  scripts via `blender -b ... -P ...` (scripts add `tools/cinematic` to `sys.path` or run from repo root).
- Hardware note: this experiment was developed on a constrained sandbox (2 CPU cores, 4 GB RAM, 6 GB swap,
  no GPU). On that box `.blend` build takes ~14–60 s and peak RSS reached ~2.3–3.4 GB. Never run Chromium
  exports and Cycles renders concurrently on such a machine (caused heavy swap and timeouts).
  For GPU rendering pass `--device GPU --gpu-backend OPTIX` or `CUDA` (requires a supported GPU/driver).

## Pipeline stages and commands

Run from repository root. `--package` is `cinematic/replays/havel-gate-round3` after export.

1. Fetch CC0 assets and derived maps (once, needs internet unless using the git bundle):
   `python3 tools/cinematic/fetch_cc0_assets.py`
   `python3 tools/cinematic/make_derived_maps.py`
   `python3 tools/cinematic/verify_provenance.py`

2. Export recorded replay package (local HTTP server + Playwright Chromium):
   `python3 tools/cinematic/export_replay.py --out cinematic/replays/havel-gate-round3`

3. Compute six-shot cinematography and sync lens metadata:
   `python3 tools/cinematic/cinematographer.py`
   (writes `cinematography.npz`, `cinematography.json` inside the package and syncs `manifest.json` and
   `shot_plan.json`).

4. Synthesise deterministic soundtrack:
   `python3 tools/cinematic/render_audio.py --package cinematic/replays/havel-gate-round3 --out cinematic/replays/havel-gate-round3/soundtrack.wav`

5. Package QA (pure Python):
   `python3 tools/cinematic/verify_cinematic.py --package cinematic/replays/havel-gate-round3 --wav cinematic/replays/havel-gate-round3/soundtrack.wav --out cinematic/replays/havel-gate-round3/qa_report.json`
   Optional Blender-side matrix check (`< 1 mm` muzzle/root agreement between exported curves and evaluated
   Blender matrices) is supported via `--blender-check` when run under Blender; see `verify_cinematic.py`
   docstring/CLI help.

6. Render stills or movie frames (currently single-pass; supports presets and resume):
   ```
   blender -b -P tools/cinematic/render_cinematic.py -- \
     --package cinematic/replays/havel-gate-round3 \
     --mode stills --preset 720p --samples 48 --device CPU \
     --out cinematic/renders/stills --save-blend /tmp/ifc_scene.blend
   ```
   Key flags of `render_cinematic.py`:
   - `--mode {build,stills,anim}` (`build` saves `.blend` without rendering).
   - `--preset {720p,1080p,1440p,4k}` or explicit `--res WxH` and `--scale` factor (`0..1`, default `1.0`).
   - `--fps` (float, default `24.0`; package shot times are defined at 24 fps — pass `24` or `30` per spec; non-24 fps resamples frame times, disclose if used).
   - `--samples N`, `--adaptive-threshold`, `--adaptive-min`.
   - `--device {CPU,GPU}`, `--gpu-backend {OPTIX,CUDA,...}`.
   - `--frames 48,140,...` (explicit frame list) or `--start`, `--end`, `--frame-step`.
   - `--resume` (skips existing non-empty PNG frames > 1024 bytes), `--no-vfx`, `--log-json`.
   - Writes `render_log_<mode>.json` with per-frame wall times, camera name, resolution and sample count.
   - Single-pass stills currently exhibit smoke stipple at low sample counts (see audit domain 11).

7. Two-pass compositing (currently library-only, `tools/cinematic/two_pass.py`):
   `TwoPassController(scene, fx_blur_sigma=1.1).render_frame(frame, out_png, work_dir, bg_samples=32,
   fx_samples=24, bg_adaptive=True, bg_adaptive_threshold=0.035, bg_transparent_max=48)`.
   Expects FX materials built by current `blender_vfx.build_fx_material` (MixShader exact premultiplied
   alpha) and a freshly built scene from `blender_scene.py` (correct custom-normal ordering).

8. Encode MP4 with AAC audio (once all native `frame_0001.png`..`frame_0576.png` exist from `--mode anim`):
   `python3 tools/cinematic/encode_video.py --frames-dir <anim_dir> --pattern frame_%04d.png --start 1 --end 576 --fps 24 --audio cinematic/replays/havel-gate-round3/soundtrack.wav --out havel_gate_reconstruction.mp4`
   (libx264 `yuv420p` bt709, `--crf 19 --preset slow` defaults, AAC 192k, `+faststart`, writes `.video_report.json` after `ffprobe` verification).

## Two clocks and determinism contract

`field/director.js` uses director clock `r` (argument to `updateCinema(r)`) and step clock `i`
(`v.elapsed`, drives unit poses, recoil, wheels, wreck, particles). `sampleFilm` maps `r` to `i`
piecewise with `k = 0.86` when `active < end` (`active` undefined on `establish` gives `k = 1`).
`review_clock.py` inverts `r(i)` exactly (`np.interp` on the recorded knots). PCHIP knots over film time
give `step_time` (`i`); each frame passes `r = step_to_review(i)` to browser `updateCinema(r)` and asserts
`v.elapsed == i` to `< 1e-8 s`.

Cuts between S1–S6 revisit earlier step windows deliberately (non-linear montage of simultaneous WEGO
events from different viewpoints, like the game's own replay director). No simulation event is invented:
S4 discharge is the recorded Sherman shot at `i = 4.3128` and S5 impact is the recorded Panzer IV 12
penetration at `i = 4.6728` (126.98 m engagement distance). S1 motion speed is time-warped (~4.5 m/s apparent)
to avoid the compressed review-motion artefact (~82 m/s raw review bridge-crossing speed is also documented).

Cycles determinism settings: `cycles.seed = 42`, `use_animated_seed = False`, `use_persistent_data = True`.
No cross-frame pixel determinism test has been run yet (two fresh-process renders of the same frame with
identical settings should be compared and reported before claiming bit-identical frames).

## Known limitations and approximations (disclosed)

- Imported rigs have static track geometry (no articulated track-link loop); wheels/roadwheels are posed
  from replay tracks where present.
- Three `instanceColor` per-instance colour attribute and `trimPlants` growth logic are approximated in
  Blender materials (object random / noise variation and fixed placement).
- Dynamic `undergrowth` group (11,025 small grass tuft cards) and procedural 3D grass blades are skipped
  to avoid spiky/dark card artefacts; ground cover uses merged `sward`/`fern` cards with upward custom
  normals (`(0,0,1)` set after final `me.update()` — setting custom normals before `update()` caused black
  downward-facing normals in Cycles) and `visible_shadow = False`.
- FX billboards: native Blender object animation (`location`, `rotation_quaternion` with explicit
  `rotation_mode = "QUATERNION"`, scale via `matrix_world` basis decomposition into F-curves), no Python
  frame-change handlers. Particle cap is 920 matching `filmFX.js` `cap` (nearest-to-camera priority when
  over cap; game truncates by array order). Camera near-fade widened from game's `1.0–3.5 m` to `1.5–6.0 m`
  to keep telephoto lenses clear of large smoke lobes. Turbulence warp simplified from the game's nested
  sine warp to two sine terms. FX `visible_shadow = False`, `visible_diffuse = False`.
- Sherman / Panzer IV armour materials port the game's `armour.js` fragment formula (dust, mud, camo wave,
  20 cm stencils, cavity and char); `kind` channel and patina attributes are baked from exported mesh
  attributes. Dynamic battle damage/char state beyond the recorded wreck/char flags is not simulated.
- Pre-existing imported-model discrepancy disclosed rather than hidden: imported Panzer IV H measured
  rear-bumper-to-muzzle gun-forward envelope is 6.5296 m vs `SCALE.md` profile 7.02 m (delta `-0.4904 m`,
  -7.0%); QA asserts this recorded value rather than masking it. Left unchanged for Phase 3. Panther asset is absent from the recorded
  Havel Gate OOB and therefore never appears in replay shots (any asset showcase still must be labelled
  separately, and none is shipped yet).
- Licences: Toshueyi vehicle models are CC BY 4.0 (`licenses/CC-BY-4.0.txt`, attribution in `CREDITS.md` and
  `docs/ASSET_PROVENANCE.md` — required when distributing renders or videos); Poly Haven textures and
  Greg Zaal HDRIs are CC0; game `plume.webp` and code remain under the repository's existing terms.
