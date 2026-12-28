# Offline replay rendering

The desktop workflow records the existing turn simulation in Chromium. Blender Cycles renders the scene, a depth compositor adds particles, and FFmpeg encodes the movie. There is no model inference, credit charge or network dependency after installation and asset preparation. The Android app still uses its in-game renderer.

The current motion test is a five-second extract at 640 × 360 and four samples per pixel. The full 24-second edit, high-resolution rendering, physical Android tests and a desktop GPU benchmark remain open. The scripts build a battle from the deterministic scenario and order settings below. They do not import arbitrary player videos.

## Infantry in v24

New captures include per-soldier transforms plus `figures` in `tracks.npz`. Each value identifies an absent slot (0), a figure using the straight leg mesh (1), or one using articulated joints (2). The renderer selects either leg assembly using this array. Both crouching and fallen soldiers use articulated legs. Whole-unit visibility remains a separate mask.

## Animated tracks in v23

Each new capture includes a shoe template and loop per tracked vehicle. The exporter writes side travel and per-wheel suspension samples to `tracks.npz`. Blender reconstructs the links as animated instances sharing mesh data. Existing packages without track data remain usable. The Blender scenery snapshot omits the dynamic ground marks, falling vegetation and building transitions. Use the in-game recorder for those effects.

## Install

Use Chromium on PATH, Python 3.10 or newer, FFmpeg with libx264 and AAC, ffprobe, and Blender 4.2 LTS. The development run used the Blender 4.2.23 Python module on Linux CPU. The Python scripts outside Blender use NumPy, Pillow, Playwright and OpenEXR 3.3 or newer. If a Blender distribution has no Open Image Denoise support, the renderer runs without denoising. Use a build with OIDN for low sample counts.

From the repository root, prepare the environment and the CC0 maps once. The download script contacts Poly Haven. Retain the generated files in `cinematic/assets/` for subsequent offline runs.

```sh
python3 -m pip install numpy Pillow playwright 'OpenEXR>=3.3'
T=tools/cinematic
python3 "$T/fetch_cc0_assets.py"
python3 "$T/make_derived_maps.py"
python3 "$T/verify_provenance.py"
python3 tests/test_cinematic.py
```

## Reproduce the Havel Gate test

Commands assume a POSIX shell. Use a fresh output directory for each combination of map, camera, settings and frame rate. On headless Linux with Mesa, set `EGL_PLATFORM=surfaceless` for Chromium.

```sh
T=tools/cinematic
P=cinematic/replays/havel-gate-round3
R=cinematic/renders/havel-test
python3 "$T/export_replay.py" --fps 24 --out "$P"
python3 "$T/cinematographer.py" "$P"
python3 "$T/render_audio.py" --package "$P" --out "$P/soundtrack.wav"
python3 "$T/verify_cinematic.py" --package "$P" --wav "$P/soundtrack.wav"

blender -b --python-exit-code 1 -P "$T/render_cinematic.py" -- \
  --package "$P" --mode anim --start 277 --end 396 --res 640x360 \
  --samples 4 --fx-mode depth --out "$R/clean"
python3 "$T/composite_depth.py" --package "$P" --clean "$R/clean" \
  --out "$R/frames" --start 277 --end 396
python3 "$T/encode_video.py" --frames-dir "$R/frames" --start 277 --end 396 \
  --fps 24 --audio "$P/soundtrack.wav" --out "$R/havel.mp4"
python3 "$T/verify_cinematic.py" --package "$P" --wav "$P/soundtrack.wav" \
  --video "$R/havel.mp4" --start 277 --end 396 --out "$R/clip-qa.json"
```

With the official bpy module installed, replace `blender -b --python-exit-code 1 -P` with the path to that environment's Python interpreter. For GPU rendering on compatible hardware add `--device GPU --gpu-backend OPTIX` or use CUDA. For stills choose `--mode stills --frames 68,140,250,290,370,510`. Without a list, automatic edits select the middle of each shot. Use `--resume` for *unchanged* inputs only. Resume skips existing output, including a prior run with different settings.

The audio input must be the **whole soundtrack**. The encoder seeks to the source time of the first frame and limits both streams to the inclusive frame range. Omit both range options from the four commands to render, composite, encode and verify a full movie. Video QA reads and decodes the requested file even if its sidecar reports success. It checks H.264, YUV420P, decoded frame count, rate, duration, stream start times and stereo 48 kHz AAC. A package-only check gives no assurance about any movie. The audio check also reads the WAV samples. Event delay checks use the sound report and cannot establish subjective sound quality.

## Other scenarios and 30 fps

```sh
T=tools/cinematic
P=cinematic/replays/elbe-crossing-round3-30fps
python3 "$T/export_replay.py" --scenario elbe-crossing --rounds 3 --fps 30 --out "$P"
python3 "$T/cinematographer.py" "$P"
python3 "$T/render_audio.py" --package "$P" --out "$P/soundtrack.wav"
python3 "$T/verify_cinematic.py" --package "$P" --wav "$P/soundtrack.wav"
```

Add `--crew-sight` at export to simulate the optional radio rule. This changes the action and records friendly observations in `simulation_record.json`. Each export runs the game twice and compares the state, steps, pivot animation, geometry and observations. The raw simulation package contains both armies and should be treated as private during a match. The automatic camera uses subjects selected by the in-game director. A movement-only turn is valid. A turn with no visible action produces an explicit error. Check the render for each new scenario. Foliage, debris and overlapping vehicles can still obscure a geometrically clear shot.

Changing frame rate requires a new export. A 24-second film contains 576 frames at 24 fps and 720 at 30 fps. Blender reads the rate from the package. Pass the matching `--fps` to the encoder. Frame numbering starts at 1. Havel Gate at 30 fps uses frames 346–495 for the corresponding five seconds.

## Timing and camera contract

Automatic edits exported from v22 use the in-game 1× duration, rounded to a frame. Each shot stores the interior pairs of review seconds and step time needed to reproduce the motion across cuts. V21 exports without these pairs retain their 24-second schedule. For a whole film, the encoder derives the last frame from the WAV duration. Supply `--end` for a silent export.

The authored edit runs for the standard Havel Gate third round when the expected move and penetration events are available. Select `--order-plan auto` to use the automatic director there too. The six-shot edit revisits simultaneous actions at cuts. Its playback clock is intentionally non-linear. `review_clock.py` converts browser review time to the step clock, and `time_mapping.py` fits monotonic curves through the recorded beats in each shot.

| Event | Step clock | Frame at 24 fps | Frame at 30 fps |
|---|---:|---:|---:|
| Sherman discharge | 4.3128 s | 290 | 362 |
| Panzer IV penetration | 4.6728 s | 370 | 462 |

The tank centres are 126.98 m apart at discharge. The wreck flag must be 0 immediately before impact and 1 at impact. The Panzer IV measures 7.02 m gun-forward when intact and aligned. The earlier 6.5296 m measurement projected a wreck along a traversed gun. The vehicle geometry needed no correction.

Camera QA projects the subject through a 36 mm horizontal sensor at 16:9 and checks sampled ground, building volumes and canopy bounds. It also reports camera clearance and subject velocity. These are geometric checks. They do not guarantee pixel visibility through smoke. The M10 is still procedural. Track shoes are fixed to the chassis while wheels rotate. Vegetation is seeded from the camera paths, so changing an edit can change the rendered grass. This does not change the game state.

## Effects and reproducibility

- `depth` writes a clean colour image and a Cycles Z pass for each frame. The compositor projects seeded 3D particles, sorts by camera depth, samples the smoke atlas and softens intersections with the ground and hulls. It blends after display conversion with approximate gamma linearisation. Transparent foliage edges and very bright flashes can differ from a scene-linear render.
- `two-pass` renders background and holdout FX separately in Blender and combines linear colour before display conversion. It takes substantially longer on CPU. The default `native` draws particles directly in Cycles. Use `--no-vfx` only with the default mode.
- Compare simulation hashes separately from rendered images. A repeat on one CPU does not establish identical pixels across GPUs, denoisers or Blender releases.

Retain the [model and environment credits](../CREDITS.md) with shared renders. The encoder embeds an attribution link. See [asset provenance](ASSET_PROVENANCE.md) for the licence and adaptation details.

## Test record

These are package tests, including the WAV, distinct from the five-second movie check. The number of checks depends on the subjects and shots.

| Export | Frames | Shots | Checks passed | Minimum ground or deck clearance |
|---|---:|---:|---:|---:|
| Havel Gate at 24 fps | 576 | 6 | 36 | 1.227 m |
| Havel Gate at 30 fps | 720 | 6 | 36 | 1.230 m |
| Elbe Crossing at 30 fps | 720 | 9 | 32 | 1.983 m |
| Elbe Crossing with crew spotting at 30 fps | 720 | 7 | 28 | 2.003 m |

The 24 fps default Havel run reproduced state SHA-256 `8cc0f60c300f6eb5ba623e0d780ae9156d344aa54bf3c43e728b8e853e2a2337`. The Elbe crew-spotting run captured 12 observation snapshots. Both tests had matching pairs of independent runs. To exercise the destructive state mutation test in memory, run `IFC_REPLAY=cinematic/replays/havel-gate-round3 python3 tests/test_cinematic.py` after building the package. It checks that a one-frame-early wreck and a missing movie both fail verification.

The five-second preview used the firing and impact cameras from the original 24 fps package. Their positions, orientations, focus, aperture, lens, step times and animation tracks matched the updated package throughout frames 277–396. The meadow distribution also depends on other shots, so regenerating from v21 can change the surroundings. The updated M10 was tested separately. Two repeated renders from the same scene on the same CPU differed by one level in 16 pixels on frame 290 and 28 on frame 291, each out of 230,400 pixels. This is a test of two frames only.

## Browser MP4 excerpt

For the player camera and live effects, the browser exporter renders a fixed-clock excerpt of a metric crew-sight review, checks the battle state afterwards and muxes the matching section of the in-game audio. Choose a new work directory and movie filename. The output retains the rendered view and omits the interface. This path needs Chromium, Python Playwright, NumPy, FFmpeg and ffprobe.

```sh
EGL_PLATFORM=surfaceless python tools/cinematic/browser_movie.py \
  --scenario havel-gate --turn 2 --start 18 --end 23 --fps 24 \
  --work cinematic/renders/havel-web --out cinematic/renders/havel-web.mp4
```

### Recovering an interrupted browser export

Use a dedicated work directory for each recording. An example for a full minute at 720p is

```sh
EGL_PLATFORM=surfaceless python tools/cinematic/browser_movie.py \
  --quality high --width 1280 --height 720 --start 0 --end 60 --fps 24 \
  --work cinematic/renders/havel-work --out cinematic/renders/havel.mp4
```

If interrupted, repeat the command with `--resume`. Choose a new output name if a partial MP4 exists. The settings, game assets and field source must match the checkpoint. The exporter checks each JPEG's dimensions and decodes it before reuse. Missing and damaged samples are redrawn and the entire audio mix is regenerated. Use the same Chromium version, platform and graphics driver throughout. The checkpoint does not fingerprint the system renderer. Do not use cache files supplied by others.

### Check a saved film

After the exporter passes the FFmpeg checks, exercise local playback and download in a browser with H.264 and AAC support. Requires Python 3.11+ and Playwright. Use `--chromium /path/to/chrome` to select a specific browser.

```sh
python tools/cinematic/check_download.py Havel-Gate.mp4
```

This copies just the movie into an isolated temporary directory, plays it through a loopback HTTP server, seeks near the end and saves it using a direct download link. It checks the download URL and compares SHA-256 digests. This verifies the local file and browser workflow. It cannot verify an external hosting service or the eventual recipient's permissions.

### Acrylic export

Use the same real-time illustration shader as the desktop Visual style option. This activates High quality and checks that the shader ran. Natural is the default. The checkpoint prevents mixing the two styles.

```sh
python tools/cinematic/browser_movie.py --scenario elbe-crossing --turn 2 --style acrylic --width 1920 --height 1080 --fps 30 --start 0 --end 60 --work elbe-frames --out Elbe.mp4
```

The frame rate here is the encoded rate. A software renderer may take several seconds per image. For a matched comparison use the same arguments with `--quality high --style natural` and fresh work and output paths.

### Record campaign orders

From the source checkout, use the Standard campaign fixtures from
`tests/campaign_play.py`. For example, to record the third Western Shield mission:

```sh
python tools/cinematic/browser_movie.py --campaign-orders --scenario spree-heights \
  --turn 4 --start 30 --end 42 --width 1280 --height 720 --fps 24 \
  --work captures/spree-heights --out captures/spree-heights.mp4
```

The recorder resolves the earlier missions first, checks victories, routes
and turn numbers, saves the actual planning screen as `orders.png`, then
samples the turn review at 1×. This uses High graphics and the same sight
option as the fixtures (crew sight off). Add `--style acrylic` for the
painted finish. The order history digest is part of the resume check.
Fixture orders were selected by trying branches of offline saves. Footage
from these runs demonstrates automated play, including carried units.

Run `python tools/cinematic/campaign_cut.py captures campaigns.mp4 --record`
to render the six campaign excerpts and assemble them with FFmpeg. Use a
fresh capture directory for a new game build. Leave off `--record` to
assemble existing captures. Each 15-second chapter starts with the orders
screen held silently for three seconds. The next 12 seconds use the actual
review frames and the corresponding interval of the game's effects bus.
The first campaign uses Natural, the second Acrylic. The chapter list and
source times are in `SHOTS`. The output has AAC stereo and H.264 at 720p24.

### Offline screening folder

`python tools/cinematic/review_pack.py films Iron-Front-Films.zip` assembles
the Havel gameplay film, portable Elbe, both campaigns, field record, contact
sheet, matching cameras and credits. The script requires the finished files
`Iron-Front-Gameplay.mp4`, `Elbe-Crossing-Acrylic-Portable.mp4`,
`Iron-Front-Campaigns.mp4`, `Campaigns.jpg` and `Havel-Turn-3.html` in
`films/`. It verifies the MP4s, tests the viewer through the bundled local
server with all other requests blocked, exercises the four comparison
sliders and checks the downloaded bytes before writing the archive.

Extract the folder and open `index.html` where local pages are supported.
If your browser restricts local page navigation, use `python3 start-local.py`
or the Windows batch launcher. All three movies can also be played directly
without the gallery or a server.
