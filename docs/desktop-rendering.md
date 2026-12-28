# Native replay experiment

The Godot 4.5+ Forward+ project in `desktop/` plays a local cache of a trusted offline capture. It has no network dependency. Run these commands from the project root after installing the capture dependencies in [Offline replay rendering](CINEMATIC_OFFLINE.md). Use an empty destination for each cache.

```sh
T=tools/cinematic
P=cinematic/replays/havel-native
CACHE="$PWD/cinematic/replays/havel-cache"
python3 "$T/export_replay.py" --out "$P" --fps 24
python3 "$T/cinematographer.py" "$P"
python3 "$T/export_godot.py" "$P" "$CACHE"
godot --path desktop --rendering-driver vulkan --resolution 1920x1080 -- "$CACHE"
godot --path desktop --rendering-driver vulkan --resolution 1920x1080 -- "$CACHE" --benchmark
```

For metric geometry use `--metric --crew-sight --order-plan auto` on the capture command. Use `--scenario elbe-crossing` with distinct package and cache directories for a second map. The historical Havel comparison frames below only apply to the original scripted run.

Space pauses playback. Left and right step by one recorded frame. Home returns to the first frame. H hides the overlay. Escape exits. The player samples the recorded matrices directly, including articulated track shoes and infantry joint visibility. It preserves the camera's horizontal field of view and uses the original frame indices at cuts. Forward+ uses the game's terrain textures, road mask, normal maps, directional shadows, distance fog and ambient occlusion. The native viewer has simpler materials, wreck shading and flash lights. It uses a simplified smoke model and optional pre-rendered sound. Cinematic depth of field and full destruction effects remain open. It does not yet replace the playable client.

The source recording includes both armies' private transforms. Hidden samples are masked in the current cache. Keep both local. Retain the bundled credits with any shared render. Neither Python nor Blender is required at playback.

Run `python3 tests/test_godot_export.py` with NumPy and Pillow. If Godot is on PATH it also starts a two-pass headless smoke test. A headless run checks loading and playback only. For a GPU trial, run the second command with a visible window. It reports load time, renderer and adapter, then median, 95th percentile and maximum frame intervals and peak reported video memory on the first and warm passes. Record hardware and driver separately. Hardware acceptance remains open.

## Original comparison plan

**Recommendation for v21** — keep the shared game rules and Android client. Trial a Windows and Linux replay viewer with Godot 4 Forward+ on Vulkan. Decide on a playable native client after a measured comparison. This is a proposal. The shipped desktop game still runs in a browser.

## Why start with a viewer

The simulation already supplies the 60-second turn, contacts, orders, impacts, casualties, poses, camera paths and sound cues. A renderer can replay the same exchange repeatedly without running AI or rolling damage. Replacing the WebGL renderer with a native Vulkan renderer directly would require engineering the material pipeline, shadows, asset streaming, GPU memory management, frame scheduling and tooling. Godot supplies these systems and exposes the GPU when custom effects warrant it.

First spend the desktop GPU budget on stable terrain shading in motion, shadows at the contact points of wheels and feet, fog lit by the sun, depth-aware particles, and vegetation with less visible repetition. A more detailed vehicle mesh, moving track shoes, accurate bridge geometry and natural crew poses still require art and animation work.

## First comparison

1. Use the offline Havel Gate package. Import geometry once, including pivot transforms, model attribution, terrain, vegetation and building instances. Convert from the exported Blender metre space to Godot using (x, z, −y). Apply the same basis change to rotations and a single consistent origin. Check the reference bridge clearance of 4.26 m and engagement distance of 126.98 m.
2. Bake the PNG road mask, geometry and matrices into a local asset cache for the viewer. The current interchange uses gzip buffers and NumPy arrays. A small offline converter would let Godot read a binary pose stream and meshes without a Python runtime. Keep transient terrain detail separate from collision and observation data.
3. Read the same recorded transforms for both paused seeking and playback. Interpolate only continuous poses inside a shot. Sample visibility, damage and wreck transitions discretely. At 24 fps the Sherman discharges on frame 290, another round hits the Panzer on 368 and the Sherman penetration occurs on 370. An effect must never reveal an unseen shooter. The full diagnostic package contains both forces and belongs on a trusted machine.
4. Use the five-second slice for visual comparisons and the entire edit for frame timing. Match camera, horizontal field of view, exposure, resolution and weather between runs. Include both a wide crossing and the close vehicle shot. Repeat on Elbe Crossing without hard-coded unit IDs.
5. On a named target PC record GPU, driver, render API, graphics settings, VRAM peak, cold start, shader compilation hitches and median and 95th-percentile frame times. Include a warm pass. Initial suggested targets are 1080p at 60 fps for command view and 30 fps for replay. Offline film export can take longer. Verify seek accuracy and event identities even at low frame rates.

The cloud test environment has Godot but no exposed graphics device for a useful Vulkan benchmark. These targets are proposed acceptance criteria. No desktop performance gain has been measured.

## Decision after the trial

If artists can visibly improve both maps within the target frame budget, extend the viewer into a desktop client. Move the deterministic rules behind a versioned order and event interface and replay the existing save corpus in both clients. Confirm identical results before changing the simulation host. Keep offline saves and touch input available on Android. If the viewer's gains are small, retain the browser game and use Cycles for high-quality exports. Reconsider a custom Vulkan renderer only if profiling identifies a specific bottleneck the engine cannot address.

## Frame capture and playback speed

Use the bracket keys to choose 0.25×, 0.5×, 1×, 2× or 4× playback of the authored edit. The capture clock and benchmark ignore this control. To export the exact direct camera frames without HUD or real-time frame skipping, use a display with Vulkan and an absolute output path. Frame numbers start at 1.

```sh
godot --path desktop --rendering-driver vulkan --resolution 1280x720 -- "$CACHE" --capture "$PWD/cinematic/renders/native" 1,48,96
```

This writes frame_000001.png, frame_000048.png and frame_000096.png. The cache is a private local diagnostic. Headless Godot has no framebuffer for this command.

## Native material and cache update

Generate the optional 48 kHz spatial track with `render_audio.py` before running `export_godot.py`. The converter includes soundtrack.wav when present. Playback is audible at 1×. Stepping, nonstandard speeds, capture and benchmarking are silent. The viewer reconstructs transient smoke from recorded visible flashes using the bundled plume texture and absolute event time. The cache does not include all offline depth effects.

The converter now splits large ground surfaces and vegetation into 80 m cells for frustum culling. It writes identity transforms and zero wreck flags for hidden frames. The source diagnostic package still contains private state. Treat both assets as trusted input. An optional `--performance` after the cache path turns off MSAA and SSAO, reduces the shadow range and limits ground cover distance. The full preset is the default. Shader changes reuse credited Poly Haven maps and the existing plume asset.

Jolt can help with presentation-only rigid body debris in a future client. Replay cameras, casualty state, impact positions and gameplay collisions remain deterministic simulation outputs. No new physics runtime is required.

## Capture verification

See the [Havel and Elbe stills](render-tests/README.md). On the software Vulkan test host some Godot 4.7.2 capture jobs stopped responding during shutdown after saving the requested PNGs. The Havel frame 192 capture from the packaged cache was byte-identical to the development PNG. A local experiment delaying shutdown until after the post-draw callback reproduced the hang, so it is not included here. Check output dimensions, frame numbers and logs before treating a capture as complete. Headless startup and export tests are separate from framebuffer tests.

## Visible tracks

The converter writes a first-contact map for tyre and belt marks. It uses only consecutive samples of visible, moving vehicles and skips gaps, wrecks and jumps. The RG channels store the first sample number and B selects the amount of disturbance. Native ground and grass shaders read the same sample number when seeking in either direction. This is cosmetic soil shading with grass compression. It does not change the simulation heightfield. Reconvert older captures to enable it.

### Verified still capture

Use a fresh directory and a display with Vulkan. The watchdog records dimensions, requested indices, verified files and exit status in capture.json.

```sh
python tools/cinematic/capture_godot.py "$CACHE" cinematic/renders/verified 1 192 384 --size 960x540
```

Exit 0 means every PNG passed format, size, integrity and decode checks and the engine exited normally. Exit 3 means every image passed but the process did not exit within the grace period. Exit 2 indicates an incomplete capture, engine error or rendering timeout. Defaults allow 300 seconds between images and 30 seconds for shutdown. Use `--idle` and `--grace` for slower hardware. Only the child renderer is stopped on timeout. Review the images for scene correctness separately.

### Friendly-only 3D review

The capture package and the normal cinematic viewer cache are private diagnostic material. To study your own formation without distributing opposing unit tracks, convert the local capture into a **new** cache, selecting a friendly ID that is visible throughout the turn.

```sh
python tools/cinematic/export_godot.py cinematic/replays/havel-gate "$PWD/cinematic/replays/allies" --follow-friendly 1
godot --path desktop -- "$PWD/cinematic/replays/allies"
```

This mode keeps the battlefield, side-zero moving units and friendly muzzle flashes. It builds a new fixed-bearing camera using the selected unit alone. It excludes enemy tracks and their contact marks, all impact effects, the original edit and the soundtrack. It omits observed enemies too. Friendly poses, fire directions, losses, scene geometry and terrain can still convey tactical information. Only use trusted local input. Do not distribute the source package or assume this feature protects against inference from friendly actions. For an offline browser diagram with observed movements, use Save map in the WEGO review.

## Browser frame pacing

Run the playable client on a desktop with a hardware-accelerated Chrome or
Chromium installation. Use the capture dependencies described in
[CINEMATIC_OFFLINE.md](CINEMATIC_OFFLINE.md). Keep the window in the
foreground and use the same display refresh rate and power settings.
Pass `--chromium` with the executable path if needed.

```sh
python tools/cinematic/benchmark_browser.py havel-pacing.json
python tools/cinematic/benchmark_browser.py elbe-pacing.json --scenario elbe-crossing
```

The default test uses a 1920×1080 viewport, High, Standard, metric geometry
and crew sight. It pans over the command map, then plays seconds 15–30 of
the second review in real time. It measures each twice. Reports include
actual drawing buffer size, renderer, browser, all animation frame intervals,
median, 95th percentile and frames over the 60/30 fps budgets with 0.5 ms
tolerance. These are animation callback intervals including display pacing.
They do not isolate GPU time, browser compositing or input latency. Record
the display, CPU, GPU and driver separately. Check the renderer string and
buffer dimensions before drawing conclusions. For a software-only smoke
test add `--allow-software --frames 3 --headless` on Linux with Mesa.

## Inspecting a recorded scene

Drag the seek bar to pause at a frame. Press **F** to leave the director
camera. Right-drag to look around, move with **W A S D**, descend or climb
with **Q E**, hold Shift to travel faster and use the wheel to adjust the
horizontal field of view. You can keep the camera still while stepping or
playing the recorded action. Press **F** again to restore the director's
pose, lens and audio at the current time. The precomputed sound mix is
muted away from the original camera. **H** hides both the text and the bar.

The camera can move through surfaces. It is an inspection tool for trusted
local caches. It does not change visibility, combat state or the recorded
trajectory. A full cache contains private tactical information, even if
its original camera does not show it. Use the restricted allied cache
when the other side must be excluded. Benchmarks and offline captures keep
the recorded camera and have no interactive overlay.

For a lower-cost batch of stills, specify the preset explicitly. Use a
new output path and the same preset for both sides of a comparison.

```sh
python tools/cinematic/capture_godot.py "$CACHE" performance-stills 259 384 --size 960x540 --performance
```

The watchdog logs `preset`, `engine_exit` and the verified frames in
`capture.json`. A shutdown timeout is a failed process even if both PNGs
are intact. This option does not retry or silently replace a full render.
