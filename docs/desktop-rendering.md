# Desktop rendering decision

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
