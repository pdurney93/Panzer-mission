# Field captures

![Havel Gate before and after](Havel-comparison.png)

Both columns show frames 1 and 192 of the same metric crew-sight Havel Gate capture at 960 × 540, default Forward+ quality, Godot 4.7.2, software Vulkan. The left column uses the original viewer materials from 18c7e02. The right column uses the revised viewer. The sky and backdrop now have more haze. Grass still reveals the edges of some cards.

![Havel Gate in Cycles](Havel-Cycles.png)

The same frame 192 in Blender 4.3.2 Cycles at 960 × 540, eight CPU samples. Camera S2_AUTO_GUN. The pivot matrix check reported 0.000095 m maximum absolute position error. A noisy still took 209.9 seconds in a shared CPU environment after scene preparation. This is suitable for rendering tests. High-sample films would need much more compute.

![Elbe Crossing in Forward+](Elbe-Forward.png)

Elbe Crossing frame 192 from the second metric package, also 960 × 540. These captures predate changes to the tactical rules. Reproducing the exact shots requires the original recordings. For a new run see [the viewer guide](../desktop-rendering.md). Model and terrain credits are in [CREDITS](../../CREDITS.md).

![Havel Gate frame 384](Havel-M10.png)

The close M10 view revealed that a native smoke card displayed the full 4 × 4 data atlas. The viewer now reads the red channel as density, the green channel as illumination and gives each plume one cell. This corrected capture uses the same Havel sequence, native Forward+ and 960 × 540 resolution.

## Scout crossing

Browser Desktop High, Havel Gate, standard difficulty, metric crew sight, turn two, at 515/24 seconds. Same replay camera at 1280 × 720, JPEG quality 0.97. The first capture used ecf41c8. The second includes new scout axles, towing lugs, cooling louvers, lamp guards and exhaust. Two returns to this time in the new build gave byte-identical images. These details are interpretive and do not establish exact factory layouts.

![Before scout fittings](Scout-before.jpg)
![After scout fittings](Scout-after.jpg)

## Elbe visual styles

![Acrylic left, Natural right](Elbe-styles.jpg)

Desktop High, 1280 × 720, metric crew sight, Elbe Crossing on Standard, second turn. Each pair uses the same camera and timestamp, changing only the finish shader. The left column uses Acrylic and the right column uses Natural. Rows are at 8, 16, 24 and 32 seconds. The sheet uses reduced copies of actual game output.

## Native armour

![Sherman before](Sherman-before.png)
![Sherman after](Sherman-after.png)

Same capture, unit 7, Havel Gate frame 259 at 960 × 540, Godot 4.7.2 Forward+ on llvmpipe. The older converter used the wreck colour stream. The new one carries over bind-space UV, cavity, wear and material channels to an armour shader. Both images passed PNG validation. The renderer timed out during shutdown for both runs. These are image comparisons, not frame-time benchmarks.

## Residential lots

The left and right images in each row use the same lot, weather, metric Havel
Gate start, Desktop High, 42° vertical field of view and 1280×720 viewport.
The baseline is 4950076. The desktop kit now uses recessed openings, rooms,
floors and ironwork. These are presentation models. The tactical building
obstruction still uses the outer envelope.

| Before | After |
| --- | --- |
| ![Cottage baseline](House-0-0-before.jpg) | ![Cottage rooms](House-0-0-after.jpg) |
| ![Brick baseline](House-1-1-before.jpg) | ![Brick rooms](House-1-1-after.jpg) |

Use `python tools/cinematic/capture_houses.py captures/lots`. Pass
`--root` pointing to the baseline checkout to repeat the original views.
