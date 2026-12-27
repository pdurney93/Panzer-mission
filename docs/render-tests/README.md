# Field captures

![Havel Gate before and after](Havel-comparison.png)

Both columns show frames 1 and 192 of the same metric crew-sight Havel Gate capture at 960 × 540, default Forward+ quality, Godot 4.7.2, software Vulkan. The left column uses the original viewer materials from 18c7e02. The right column uses the revised viewer. The sky and backdrop now have more haze. Grass still reveals the edges of some cards.

![Havel Gate in Cycles](Havel-Cycles.png)

The same frame 192 in Blender 4.3.2 Cycles at 960 × 540, eight CPU samples. Camera S2_AUTO_GUN. The pivot matrix check reported 0.000095 m maximum absolute position error. A noisy still took 209.9 seconds in a shared CPU environment after scene preparation. This is suitable for rendering tests. High-sample films would need much more compute.

![Elbe Crossing in Forward+](Elbe-Forward.png)

Elbe Crossing frame 192 from the second metric package, also 960 × 540. These captures predate changes to the tactical rules. Reproducing the exact shots requires the original recordings. For a new run see [the viewer guide](../desktop-rendering.md). Model and terrain credits are in [CREDITS](../../CREDITS.md).

![Havel Gate frame 384](Havel-Sherman.png)

The close Sherman view revealed that a native smoke card displayed the full 4 × 4 data atlas. The viewer now reads the red channel as density, the green channel as illumination and gives each plume one cell. This corrected capture uses the same Havel sequence, native Forward+ and 960 × 540 resolution.
