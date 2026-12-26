# Iron Front Command · visual audit

**Verdict** — The largest problem in v10 was scale. The terrain read as a stack of individual tiles, while the camera stayed too far away to show why a Sherman and a Panther fight differently. The build already had dynamic shadows, material maps, tone mapping and bloom. More post-processing alone would have left those silhouettes and terrain seams intact.

## Havel Gate in the browser

Both captures show early planning in the same operation. The new camera opens closer to the formation. The screenshots use different viewport sizes and graphics settings. They illustrate the player experience and are unsuitable for benchmarking.

| Supplied v10 · Performance | v11 · High |
|---|---|
| ![Original planning map](docs/v10.png) | ![Revised planning map](docs/orders.png) |

## Findings and changes

| Priority | What I found | What changed in v11 |
|---|---|---|
| 1 · Terrain | Each tile had its own cap, texture rotation and exposed vertical sides. A repeated pattern continued beyond the playable area. | One continuous mesh interpolates the original elevations. Local photographic surfaces blend across boundaries. A road mask adds verges and wheel paths. Water meets sloped banks. Hexes and fog still mark the tactical state. |
| 2 · Models | The track assembly was a solid extruded slab. The default suspension offset raised the vehicles off the ground. Infantry had oversized helmets and straight limbs. | Individual shoes, sprockets, suspension parts, treaded tyres, hull fittings and paint wear give vehicles different profiles. Riflemen have articulated limbs, webbing, packs and revised weapons. The gun and wheel rigs remain attached to replay animation. |
| 3 · Camera | The minimum camera distance was 13 world units. A unit was about 1–2 units long. The overhead labels could dominate the vehicle. | The minimum is now 2.06. V opens a view-only orbit camera, removes tactical clutter, moves obstructing props out of the way and restores the previous camera on exit. |
| 4 · Scenery | Faceted crowns and repeated buildings flattened the landscape. | Branch and leaf cards, grass, hedges, fences, textured farmhouses and a misty panorama give the scene depth. The sun’s shadow area follows the camera. |
| 5 · Readability | Dense setup panels covered the title. Counter text duplicated inspector information. | A separate menu leads into mission setup. Counters emphasise type, side and strength. Detailed readiness and ammo remain in the inspector. Clicking a counter selects the unit’s hex. |

## In-engine inspection

![M4A3 Sherman with a commander, track links and bogies](docs/sherman.png)

![Panther in the German campaign](docs/panther.png)

![Rifle platoon in the inspection view](docs/infantry.png)

## Rules and scope

WEGO remains a plotted turn with twelve five-second pulses. Sequential PG remains available. The visual surface uses the engine’s existing hexes, elevations and unit positions. Terrain interpolation, decorative cover, weathering and the inspection cutaway have no effect on movement cost, spotting or combat. A fence or individual tree is scenery. The game still resolves cover and fire at the hex level.

The supplied project is a compiled browser release. The new rendering and menu code live in separate modules. Engine integration still depends on symbols in the v10 bundle. Recovering the source project would make further maintenance safer.

## Verification

- Opened the local game in Chromium with WebGL2 and inspected High and Performance output. Used software WebGL in the test environment. Hardware frame rates are unmeasured.
- Opened the field manual and campaign setup, selected a reachable hex through the canvas, checked that planning left simulation state unchanged and executed a WEGO turn.
- Advanced one WEGO turn on each of the six maps and advanced a sequential turn. Checked turn review startup and same-browser save continuation.
- Switched units in inspection and verified camera and game-state restoration. Checked that scenery no longer blocked the starting M8 view.
- Full campaign playthroughs, browser-specific video export and mobile GPU performance remain unverified. The bundled archive video is the original v10 sample.

## Next work, in order

1. **Build a reference-quality platoon.** Author a Sherman, a Panther and a rifle squad as measured glTF assets with distinct materials for painted steel, tracks, cloth and skin. Preserve turret, gun and wheel pivots. Compare side profiles and close-ups against reference measurements before expanding the roster. The current models remain procedural approximations.
2. **Improve village and terrain interaction.** A whole town still occupies one hex. Vehicles can overlap props near a slope and foliage cards show their construction at close range. Reserve travel lanes, align moving chassis with the surface and add building damage states linked to explicit game events.
3. **Profile before increasing detail.** The Havel Gate High inspection capture used roughly 830,000 submitted triangles across rendering passes. Add distance-based mesh detail and profile shadows, foliage overdraw and video capture on actual desktop and integrated GPUs.
4. **Decide how much tactical simulation to add.** If individual buildings should block lines of fire, introduce an explicit cover and visibility model with a planning preview and replay tests. That is a separate rules change.
