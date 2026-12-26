# Iron Front Command credits

The original v10 game supplied the scenarios, rules, AI, audio, WEGO simulation, save data format, base rigs, replay system and UI. Its credits identify the Kimi game-3d scaffold, Three.js, Lucide and Mediabunny. The v11 build adds a continuous landscape, vehicle and soldier geometry, procedural vegetation, new materials, title screen and inspection camera. The menu illustration was generated for this edition with OpenAI ImageGen. All game meshes are built in code.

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
