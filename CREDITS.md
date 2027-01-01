# Iron Front Command credits

The original v10 game supplied the scenarios, rules, AI, audio, WEGO simulation, save data format, base rigs, replay system and UI. Its credits identify the Kimi game-3d scaffold, Three.js, Lucide and Mediabunny. The v11 build adds a continuous landscape, vehicle and soldier geometry, procedural vegetation, new materials, title screen and inspection camera. The menu illustration was generated for this edition with OpenAI ImageGen.

## Licence scope

Iron Front Command
Copyright 2027 Iron Front Command contributors

Original project code is licensed under the Apache License, Version 2.0.
The supplied v10 game and Kimi game-3d scaffold, assets/ bundle, third-party
software and media are separately sourced. See CREDITS.md for scope,
attribution and source links. This notice also appears in CREDITS.md.

The [Apache 2.0 licence](licenses/Apache-2.0.txt) covers the contributors' original code added from v11 onwards, including the field simulation and rendering modules, Android wrapper, launchers, development tools and tests. It applies only to original contributions where a file mixes sources.

- The earliest repository snapshot (840116b) already contains a compiled v10 game. Its credits name the Kimi game-3d scaffold. No separate scaffold licence or original build sources were supplied in that snapshot. The project makes no Apache grant for the inherited game, scaffold or files in `assets/`. The JavaScript bundle has been modified for this project, including the UI, engine integration and static hosting.
- Bundled libraries, fonts, models, textures, audio, images and other media retain their respective terms. This includes the meshes embedded in `field/kit.js`, the vendor directory and `field/mp4-muxer.js`. No general permission to reuse unlisted media is implied.
- Mediabunny 1.66.8 is included under the [Mozilla Public License 2.0](licenses/Mediabunny-LICENSE.txt). Obtain its [corresponding source code](https://github.com/Vanilagy/mediabunny/tree/4a470008c6ec73c0ae614d7446e84374f78770ac) or [download the published package](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz).

## Daylight and collision queries in v26

- [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) from Poly Haven by Greg Zaal and Jarod Guest. CC0. The daylight dome and lighting probe use a 4096 × 2048 JPEG resized from the tone-mapped panorama.
- [Flatbush 4.5.0](https://github.com/mourner/flatbush) by Vladimir Agafonkin and [FlatQueue 3.1.0](https://github.com/mourner/flatqueue) by Volodymyr Agafonkin. The ISC notices accompany the JavaScript in [field/simulation/vendor](field/simulation/vendor). Flatbush imports its bundled FlatQueue dependency by relative path for offline use.

## Close-up armour in v18

The following four models are by [Joanthan To (Toshueyi)](https://sketchfab.com/Toshueyi) and licensed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). The links identify the original works on Sketchfab. The GLB copies used for conversion came from [Objaverse 1.0](https://huggingface.co/datasets/allenai/objaverse).

- [M4A375W Sherman Medium Tank - Toshueyi](https://sketchfab.com/3d-models/m4a375w-sherman-medium-tank-toshueyi-4fc8d15fb5ae4f9490ae053b8c09e10b) → `media/armour/sherman.bin`
- [Panzer IV Ausf H Medium Tank - Toshueyi](https://sketchfab.com/3d-models/panzer-iv-ausf-h-medium-tank-toshueyi-6bf5b3574e74428d8514889c048142a9) → `media/armour/panzer4.bin`
- [Pershing Medium Tank - Toshueyi](https://sketchfab.com/3d-models/pershing-medium-tank-toshueyi-5eec91d696f041e6b82a6795ff6109f8) → `media/armour/pershing.bin`
- [Panzer V Panther Medium Tank](https://sketchfab.com/3d-models/panzer-v-panther-medium-tank-b4693513fec841bbad571fbd0120ce95) → `media/armour/panther.bin`

The game adapts the geometry by welding and rescaling parts, adjusting gun elevation, replacing surface materials and markings, splitting moving parts, baking occlusion and repacking the meshes. Version 23 removes the rigid belts, separates the running gear on each side and reuses the Sherman wheels and bogies on the M10 and M7 Priest. The adapted tank geometry remains available under CC BY 4.0. Please retain attribution when redistributing it.

## Scenery meshes in v18

The game uses these [CC0 assets from Poly Haven](https://polyhaven.com/license) in `media/grove.bin`. The meshes were reduced and scaled for the game.

- [Tree Small 02](https://polyhaven.com/a/tree_small_02) by Rico Cilliers supplies the trunk, branches and leaf cluster positions. The foliage uses the cutouts credited below.
- [Fern 02](https://polyhaven.com/a/fern_02) by Rob Tuytel and Rico Cilliers supplies the fronds and colour and alpha maps in `field/fern.webp`.
- [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01) by Kless Gyzen supplies two boulders and `field/rock_moss_set_01.jpg`.

## Photographic materials

The following [Poly Haven assets](https://polyhaven.com/license) are CC0. Local JPEG and WebP files ship with the game.

| Asset | Artist | Use |
|---|---|---|
| [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) | Rob Tuytel | Ground variation and distant hills |
| [Aerial Rocks 02](https://polyhaven.com/a/aerial_rocks_02) | Rob Tuytel | Exposed rock |
| [Dirt Aerial 02](https://polyhaven.com/a/dirt_aerial_02) | Rob Tuytel | Road surface |
| [Grass Ground](https://polyhaven.com/a/grass_ground) | Charlotte Baglioni | Grass colour and normal maps |
| [Forest Ground 04](https://polyhaven.com/a/forest_ground_04) | Rob Tuytel and Rico Cilliers | Forest floor and weathering noise |
| [Clay Roof Tiles 02](https://polyhaven.com/a/clay_roof_tiles_02) | Amal Kumar | Village roofs |
| [Rough Plaster Brick 02](https://polyhaven.com/a/rough_plaster_brick_02) | Rob Tuytel | Building walls |
| [Kloofendal 28d Misty Pure Sky](https://polyhaven.com/a/kloofendal_28d_misty_puresky) | Jenelle van Heerden and Greg Zaal | Sky panorama, scaled to 4096 × 2048 |

### Additional v15 materials

The following 1024 × 1024 photographs and surface maps from Poly Haven are also CC0. The renderer applies them to meshes generated from the active scenario.

| Asset | Artist | Use |
|---|---|---|
| [Brown Mud 02](https://polyhaven.com/a/brown_mud_02) | Rob Tuytel | Road and bank colour and OpenGL normal map |
| [Grass Path 2](https://polyhaven.com/a/grass_path_2) | Rob Tuytel | Meadow breakup and road shoulders |
| [Medieval Red Brick](https://polyhaven.com/a/medieval_red_brick) | Rob Tuytel | Village brickwork |
| [Old Stone Wall 02](https://polyhaven.com/a/old_stone_wall_02) | Charlotte Baglioni | Abutments and house footings |
| [Weathered Brown Planks](https://polyhaven.com/a/weathered_brown_planks) | Dimitrios Savva and Rico Cilliers | Timber decks and barn siding |

### Additional v16 materials

| Asset | Artist | Use |
|---|---|---|
| [Bark Willow](https://polyhaven.com/a/bark_willow) | Dario Barresi and Dimitrios Savva | Bark colour and building stains |
| [Leafy Grass](https://polyhaven.com/a/leafy_grass) | Charlotte Baglioni | Close ground colour and OpenGL normals |
| [Forest Leaves 04](https://polyhaven.com/a/forest_leaves_04) | Rob Tuytel | Leaf litter, road surface and weathering detail |
| [Rusty Metal 05](https://polyhaven.com/a/rusty_metal_05) | Amal Kumar | Armour weathering, paint and rust masks |
| [Tree Small 02](https://polyhaven.com/a/tree_small_02) | Rico Cilliers | Leaf cutouts arranged on procedural twigs in `bough.webp` |
| [Fir Tree 01](https://polyhaven.com/a/fir_tree_01) | Rob Tuytel and Rico Cilliers | Fir sprigs in `needles.webp` |
| [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) | Rob Tuytel and Rico Cilliers | Grass clumps in `sward.webp` |

The three WebP textures combine cropped colour and opacity maps from the CC0 assets above. The game places them on its own geometry.

## Libraries and fonts

The supplied JavaScript bundle includes Three.js r180, React, React Router, Lucide and Mediabunny 1.66.8. The rendered video archive uses the browser’s local WebCodecs API. See the notices in [licenses](licenses).

Noto Sans Condensed is carried over from v10. Anton is used for the title. Both are distributed under the SIL Open Font License.

## Archive sample

The original build credits its own combat renderer for `media/operation-havel-sample.webm`. This sample shows the previous graphics and is marked v10 in the replay archive.

## Film Lab

The MP4 writer is [mp4-muxer 5.2.2](https://github.com/Vanilagy/mp4-muxer) by Vanilagy, distributed under the [MIT license](licenses/mp4-muxer.txt).

The desktop package contains the unchanged [FSRCNN ×2 model](https://github.com/Saafke/FSRCNN_Tensorflow/blob/master/models/FSRCNN_x2.pb) from Saafke’s FSRCNN TensorFlow project under [Apache 2.0](licenses/FSRCNN.txt). The model runs in OpenCV. The Android package does not include the model. Wan weights and third-party API access are separate.

For shared replay footage, credit the tank models and link this file. The game uses adaptations of Joanthan To’s models under CC BY 4.0. AI edits may change the depicted vehicles.


## Offline Blender/Cycles reconstruction and additional CC0 materials (Phase 2 additions)

The offline cinematic pipeline (`tools/cinematic/`, `cinematic/`) renders recorded WEGO replay data outside
the game runtime in Blender Cycles. It is **not** packaged into the Android APK (`android/build.sh` packages
only `index.html`, `assets/`, `field/`, `media/`, `licenses/` and this `CREDITS.md`).

- **Adapted vehicle geometry in renders**: Phase 2 renders and videos show the adapted Sherman and Panzer IV
  `.bin` meshes derived from Joanthan To (Toshueyi)'s CC BY 4.0 Sketchfab works linked under *Close-up armour
  in v18* above. They remain subject to CC BY 4.0 for the adapted geometry and carry the attribution,
  modification notices and licence link given above (reproduced in `docs/ASSET_PROVENANCE.md`; any MP4
  exported from these renders must also carry this attribution alongside the video). M10, M8 and infantry
  geometry is the project's own procedural geometry.
- **Additional Poly Haven CC0 textures and HDRIs** stored in `cinematic/assets/` (fetched offline-reproducibly
  by `tools/cinematic/fetch_cc0_assets.py` from <https://polyhaven.com/license>):
  - HDRIs (2K `.hdr`, unmodified): [Kloofendal Overcast (Pure Sky)](https://polyhaven.com/a/kloofendal_overcast_puresky) by **Greg Zaal**; [Kloofendal Misty Morning (Pure Sky)](https://polyhaven.com/a/kloofendal_misty_morning_puresky) by **Greg Zaal**.
  - Diffuse 2K JPEGs and 1K derived normal/ARM maps: `brown_mud_02` (Rob Tuytel), `clay_roof_tiles_02` (Amal Kumar), `dirt_aerial_02` (Rob Tuytel), `forest_ground_04` (Rob Tuytel and Rico Cilliers), `grass_ground` (Charlotte Baglioni), `grass_path_2` (Rob Tuytel), `leafy_grass` (Charlotte Baglioni), `medieval_red_brick` (Rob Tuytel), `old_stone_wall_02` (Charlotte Baglioni), `rough_plaster_brick_02` (Rob Tuytel), `rusty_metal_05` (Amal Kumar), `weathered_brown_planks` (Dimitrios Savva and Rico Cilliers). The `_1k.jpg` normal and ARM files are Lanczos downsampled 2048→1024 copies (JPEG quality 92, 4:4:4) of Poly Haven's native maps for Cycles CPU memory budget; full per-file hashes and upstream hashes are in `cinematic/assets/PROVENANCE.json`.
- **Library licence clarification**: Mediabunny 1.66.8 (bundled in the prebuilt game script) is distributed
  under the **Mozilla Public License 2.0** (`licenses/Mediabunny-LICENSE.txt`), unmodified. Three.js, React,
  React Router and mp4-muxer are MIT; Lucide is ISC (see `licenses/Lucide.txt`); Anton and Noto Sans Condensed
  are SIL Open Font License; FSRCNN (desktop `film_lab/` only) is Apache 2.0.
- **Offline CC BY 4.0 licence text**: `licenses/CC-BY-4.0.txt` is added so the full legal terms of CC BY 4.0
  travel offline inside desktop folders and the Android APK `licenses/` folder.
- **No generative-AI media in Phase 2 renders**: no generative-AI image, video or audio models, AI frame
  interpolation, upscalers or cloud generation services are used in the offline Cycles stills, MP4 or WAV
  soundtrack. Pre-existing menu art (`media/havel.png`, OpenAI ImageGen, noted at the top of this file) and
  optional Film Lab FSRCNN/Wan tools are not used by the offline Cycles pipeline. Pipeline scripts were
  written with coding-assistant help as conventional deterministic code (no model weights). Full provenance
  details: `docs/ASSET_PROVENANCE.md`; offline verification: `python3 tools/cinematic/verify_provenance.py`.

## Field equipment in v25

These Sketchfab meshes were retrieved through the Objaverse archive and are used under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). The offline derivatives in `field/kit.js` have new axes, scale, quantized positions, vertex colours and recalculated normals.

- [M1 Garand](https://sketchfab.com/3d-models/71f53541ef354b498734baa069299df6) by Lolik123654. Removed loose rounds and clip, fitted to the rifle joint, replaced the materials.
- [Sandbag Wall – WW2 Carentan Scene](https://sketchfab.com/3d-models/0fd1dcdfaa594bcb937a0e9a11c6f419) by wouterDAE. Removed display plane and baked the texture to vertices.
- [Sandbag Wall 02](https://sketchfab.com/3d-models/6ab8f2c7db3d46f49b5b58ae0b686e2e) by Pypunk (PieterSnauwaert). Baked texture to vertices.
