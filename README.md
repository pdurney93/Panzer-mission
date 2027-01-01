# Iron Front Command · v28

**Iron Front Command** is a turn-based WWII wargame for Android and desktop browsers. It’s a mash-up of two favourites from the era of 1990s PC wargaming, combining the simultaneous orders of *Combat Mission* with the hex maps and linked campaigns of *Panzer General*.

In **WEGO**, both sides plot their orders, then watch the next minute of battle unfold together. Prefer the classic *Panzer General* rhythm? Choose **Sequential PG** and take turns moving and fighting.

Both modes cover 18 scenarios across five campaigns. The Western Front campaigns take you from the beaches of Normandy to the fight for Arnhem Bridge. I hope to add Russian campaigns on the Eastern Front and explore other theatres as the game grows.

![Panzer IV H firing through the trees during turn two of Havel Gate](docs/panzer4-v19.jpg)

## Metric operations in v27

New installations use 4,000 m² hexes and a 60-second WEGO review. Use **Pause → Preferences → Map scale** to return to Classic. Existing classic campaigns keep their original selection unless you change it. Each profile has its own saves. Save before switching.

In a metric WEGO battle, open **Fire support** to see the field orders panel. Use **Advance 8 m** or **Reverse 8 m** to adjust your position without leaving the sector. The move replaces any earlier order for that unit. Bridges and obstructions can prevent a local move. Replay speed is independent of simulation time.

The [implementation log](docs/implementation-checklist.md) tracks limitations and validation. The [native viewer](docs/desktop-rendering.md) remains experimental. See [offline rendering](docs/CINEMATIC_OFFLINE.md) for the browser MP4 and Blender commands.
## Campaigns and scenarios in v28

Five campaigns (18 scenarios total) are now available, combining the v27 gameplay improvements with the 1944 Arnhem and Normandy campaigns. The original two campaigns and six scenarios (`maxRounds` 10–13) are unchanged. All 12 new scenarios exceed 12 turns (`maxRounds` 14–24) and are also selectable individually under **Single missions**. They work with **Field rules** enabled (default) or disabled; existing engine victory and veteran carry-over rules apply unchanged.

| Campaign | Faction | Missions (scenario ID — victory mode — max turns) |
|---|---|---|
| Western Shield (existing) | Allies | Havel Gate (`conquest`, 12), Elbe Crossing (`conquest`, 12), Spree Heights (`conquest`, 13) |
| Iron Ring (existing) | Axis | Counterstroke at Oderbruch (`conquest`, 12), Relief at Spremberg (`conquest`, 12), Teltow Canal Stand (`hold`, 10) |
| Market Garden: Arnhem (`arnhem-airborne`) | Allies | Wolfheze Drop Zones (`wolfheze-landing`, `conquest`, 14), Arnhem Road Bridge (`arnhem-bridge`, `hold`, 18), Oosterbeek Perimeter (`oosterbeek-perimeter`, `hold`, 22), Driel and the Rhine Crossing (`driel-linkup`, `conquest`, 16) |
| Normandy: Overlord to Falaise (`normandy-overlord`) | Allies | Omaha Draws (`omaha-draws`, `conquest`, 16), Carpiquet Airfield (`carpiquet-airfield`, `conquest`, 18), Villers-Bocage (`villers-bocage`, `conquest`, 16), Goodwood to Bourguebus (`goodwood-bourguebus`, `conquest`, 24), Mont Ormel and Chambois (`mont-ormel-pocket`, `hold`, 20) |
| German Counterstroke (`german-counterstroke`) | Axis | Counterstroke at Arnhem Bridge (`arnhem-ss-counterstroke`, `conquest`, 16), Reduction of the Oosterbeek Pocket (`oosterbeek-reduction`, `conquest`, 22), Severing the Canal Corridor (`best-corridor`, `conquest`, 16) |

- **Scenario/campaign modules:** Scenario data and campaign entries live in ES modules under `field/campaigns1944/` (`arnhem.js`, `normandy.js`, `german.js`, aggregated in `index.js`). The main bundle spreads `EXTRA_SCENARIOS_1944.map(Ec)` into `q1` and `EXTRA_CAMPAIGNS_1944` into `vc` after the original entries, so original IDs, defaults (`q1[0]`, `vc[0]`) and saves are unchanged.
- **Victory and core carry-over rules:** Unchanged engine rules (`hold` judges `requiredMajorObjectives` at end of turn `maxRounds`; `conquest` wins when held, Decisive on/before `decisiveRound`, Minor at timeout with `minorVictoryMajors` and >55% surviving strength balance). Side-0 units occupy 12 fixed core slots (indices 0–11 in `mapSpec.units` with a fixed archetype sequence per campaign); survivors keep archetype/XP and gain +2 strength (+4 Decisive, cap 10), dead slots get replacements at strength 8 (Standard) / 9 (Veteran) with XP 0.
- **Weather schedules:** Explicit `maxRounds` lists using June–September 1944 conditions (`clear`, `overcast`, `rain` only).
- **Asset reuse disclosure:** New scenarios reuse the existing 13 rigged archetypes and add no new 3D models. British airborne anti-tank and recon slots therefore use existing PaK 40 (`pak40`) and M8 Greyhound (`m8`) models/labels as stand-ins for 6-pounder guns and light recon cars. Maps are 24 × 18 hex tactical layouts inspired by historical geography, not surveyed terrain. Field rules stack on hex space capacities (vehicles 2 spaces, infantry 1, bridges 2) — initial deployments place one unit per non-river, non-mountain hex with ≥3 hex separation between sides.
- **`mapSpec.clearRoads` hook:** Optional list of `[col, row]` hexes cleared of `road` in `ED` after road pathing and before height computation. Combined with explicit approach spokes it guarantees exactly two road land neighbours per bridge under `field/landscape.js`. Inert when absent (all six original maps).
- **Saves:** State remains `version: 1`. Scenario IDs for original missions and `Vy` archetype keys are unchanged; `version: 1` saves from earlier builds keep their stored `maxRounds` and campaign session.
- **Campaign UI:** Campaign buttons display `forceLabel` when set (original campaigns keep `US task force` / `German korps`), timeline columns adapt for four-mission campaigns, Single missions shows all 18 maps, and scenario turn counts and DOM count bindings derive from `q1`/`vc`/`mapSpec.units` (the current `command.css` menu theme keeps legacy kicker/deck/intel-strip DOM nodes hidden).

## Desktop browser rendering and physics

Open **Pause → Preferences → Graphics quality**. Hardware-accelerated desktop browsers start on **Cinematic** (formerly Desktop High). Click Graphics quality to cycle through **Performance** for direct rendering, **Balanced** for daylight and 2048-pixel shadows, and **Cinematic** for reflections, multisampling at 1080p and post-processing. Under **Visual style**, choose **Natural** for daylight and weathered materials, **Acrylic** for directional brush strokes and richer colour, or **Military Illustration** for painted fields and rivers, warm sunlight, blue-grey distance haze and inked silhouettes. The choice is saved locally. The style applies to the 3D scene, including turn reviews. Menus stay sharp. **Performance** skips these effects and is the default on Android, touch-first devices and detected software renderers.

- Military Illustration keeps the whole view in focus and disables bloom. Field boundaries, harvest rows and river shallows stay anchored to the landscape as you move the camera. The sky, foliage and armour use separate colour treatments.
- Press **V** on a selected unit for inspection. Nearby grass uses individual blades on desktop. In inspection and close replay shots, infantry adjust their footing to the ground beneath each boot.
- Desktop High uses a 3072-pixel shadow map and requests 4× multisampling up to 2.4 million rendered pixels. Above that it skips multisampling. High-DPI scaling is capped at 2× and approximately 8.3 million pixels unless the window itself is larger. Mobile High uses smaller buffers and the original sky.
- With **Field rules**, check the attack forecast for distance, flight time or a warning about visible obstructions. Direct fire can hit slopes, standing buildings, angled vehicles, friendly troops and wrecks. Destroying a building lowers the obstruction. Shells follow the recorded arc to the point of contact in review. A blast can reach across a hex boundary and intervening cover reduces its effect. Wet climbs cost wheels more, and steep grades can stop movement.
- Classic mode uses compressed terrain, approximate collision shapes and preset weapon speeds. It still resolves armour and casualties with game rules. Visual settings have no effect on the simulation. Older field-rule saves use the updated physics for future turns.
- Run `node --test tests/desktop.mjs tests/simulation.mjs` to check rendering budgets and the reusable simulation. Run `python3 tests/desktop.py` with Chromium and Playwright to check the style switch, water depth, shell timing and rewind. Use `python3 tests/desktop.py --cpu` to run those checks with SwiftShader at reduced resolution without multisampling. See [credits](CREDITS.md) for the bundled sky and spatial index.

## Field rules in v25

New operations start with **Field rules** enabled. Untick the option before starting to play with the earlier rules. Existing saves retain their rules.

- Tap an occupied friendly hex in movement range and choose **Move here** or select an occupant. Open ground holds four spaces. Foot units use one, vehicles two. Bridges have two spaces. Wrecks and severe urban damage reduce capacity. WEGO reserves endpoints and rechecks each step as units arrive.
- Select a unit, open **Fire support**, choose HE or smoke and tap a hex that observer can see. On phones tap the unit name first. A mission uses three shells. Reopen the panel to cancel before execution. One battery mission is allowed per turn. WEGO resolves it after a delay, sequential play at the end of the player turn. Losing the observer's view widens scatter. HE can hit friendly units.
- Fire support also shows unit specialists, fatigue, stress, available space, fortification limits, wind and damage. Crews can use **Repair** through the resupply action away from adjacent spotted enemies. Each action repairs one component. A squad that rests with a fit medic can treat one wounded soldier.
- Blasts and tracks change ground conditions. Smoke blocks longer sight lines. Wind carries smoke, fire can spread and rain softens the ground. Infantry use firing positions and sandbags. Direct fire can strike an intervening unit. A bridge can collapse once clear of live units.
- Turn review adds 24 fps frame stepping, quarter speed and a camera button that cycles through free orbit, ground level, binoculars and follow in directed reviews. **Tactical view** also supports free orbit.
- The last three operations use Eastern Front tuning. The [portable rules and integration guide](field/simulation/README.md) also include Pacific, Korean War, First World War and American Civil War starting presets. Additional historical scenarios need their own units, equipment and maps.
- Run `node --test tests/simulation.mjs` for the standalone rules and `python3 tests/field.py` for browser integration. Run `python3 tests/field_stress.py` to compare every turn with its restored save across all six missions. The historical replay fixture runs with the earlier rules to keep the same shot list.

## Infantry in v24

Each infantry strength point represents one active rifleman. A squad starting at seven fields seven soldiers. A ten-man squad losing three has seven mobile soldiers and three fallen figures. Only active soldiers fire or withdraw. A complete squad loss leaves the figures and dropped rifles at the impact site. Visibility still follows the squad’s fog-of-war rules.

The combat log groups wounded and killed together. Field rules track individual outcomes in the squad roster. Knees, hips, shoulders, head and rifle move independently during a fall. Replaying an impact uses the same people and timing. New saves retain fall locations for the current battle. Older saves resume with their recorded strength and no invented casualties.

## Tracks and battlefield damage in v23

Watch a tracked vehicle in a turn review. The left and right belts travel independently through a turn, and the road wheels and lower links follow uneven ground. Moving vehicles throw soil from the rear, press down grass and leave paired tread impressions. The M10 and M7 Priest now reuse the Sherman running gear. The M10 also carries extra deck fittings and stowage.

A tracked vehicle can push over a tree, flatten a hedge or knock down a fence. Blasts break trees, scorch the ground and damage nearby structures. Roofs open, timbers show through and further damage can reduce a building to rubble. Rewinding the review restores the earlier scenery. Hidden enemy paths leave no telltale tracks.

With Field rules disabled these effects are visual. The map keeps recent WEGO tread marks for up to four reviews. Damage history lasts for the active battlefield and is not saved. The browser and Android renderer include these effects in recorded footage. The separate Blender exporter animates the running gear and uses static scenery.

## Zoom and playback in v22

The Sherman, Panzer IV, Panther and Pershing keep their imported hulls, turrets, guns and wheels across zoom levels. The planning map still enlarges units for readability. Detailed gun crews stay visible during play. Showing the full vehicles on wide maps may cost more GPU time.

In Classic mode at 1× the review measures movement along each path. A 35 m crossing takes about 5.4 seconds for a tank, 3.9 for a scout car or 10 for infantry. Simultaneous moves share the slowest timing. Reviews can be longer or shorter than the simulated minute. Camera cuts, tactical view, event sounds and MP4 capture follow the same clock.

## Crew spotting and cinematic tests in v21

Select **Single missions → WEGO simultaneous → Crew spotting** with Hybrid combat enabled.
The option also works for new campaign missions. Leave it off to preserve the original shared-spotting rules.
With crew spotting enabled, a house or raised road can interrupt sight. A scout sees an enemy immediately.
Another crew can fire on that report from the next five-second pulse if the enemy stays spotted in the same hex
and the shooter has a clear line of fire. Movement can invalidate a report. Reviews record friendly observations
for each pulse and display counts of units with personal sightings and radio reports.

The M10 now has separate turret counterweights, stowage, periscopes and deck fittings. Zooming in on
distant imported armour during inspection or replay keeps the detailed geometry visible. See the
[offline rendering guide](docs/CINEMATIC_OFFLINE.md) for the 24 and 30 fps pipelines.

Run `python3 tests/spotting.py` for both crossing scenarios and `python3 tests/test_cinematic.py`
for regression tests covering the movie, camera clock and vehicle scale checks.

## Film Lab in v20

Open **Turn review → Film lab → Render MP4** to save one shot or the entire directed turn at 24 fps. On a desktop you can also select **Film lab → Open MP4** at the title screen. The original stays available beside the processed version. An AI edit cannot affect battle results.

- **Local 2×** runs a small neural upscaler on the CPU. The model ships in the desktop ZIP. Install OpenCV contrib and FFmpeg to enable it.
- **Wan restyle** uses a separately installed Wan 2.1 video model and CUDA. It stays offline.
- **Aleph 2** uses a Runway API key configured on the desktop launcher. Check the estimated credit cost and optionally attach an edited reference frame before choosing to send. When the service or balance is unavailable, the launcher tries the installed local models.

The Android app can record and save MP4 on WebViews with WebCodecs H.264 support. Move the file to a desktop for enhancement. See [Film Lab setup, costs and privacy](film_lab/README.md).

## Cinematic replay in v19

Execute a WEGO turn, then open **Turn review → Cinematic view**. Choose **Pause → Preferences → Graphics → High** for the lighting and focus effects shown here. The game renders each shot locally from your orders and the turn log. It needs no video service, tokens or network connection.

The camera travels alongside a moving squad or tank near crew height. On a visible exchange it follows the gun, cuts to the receiving end just before impact and holds for the aftermath. A missed shot kicks up earth. A penetrating hit can scatter sparks and debris, and a destroyed vehicle leaves a rising column of smoke. The new sound mix places the report, debris and track noise on the replay clock.

In a squad close-up the game animates thighs, lower legs and boots separately. When a shell lands near a stationary squad, the men duck and recover at different times. The anti-tank gun crew kneel behind the shield. These reactions are visual and have no effect on suppression or cover.

![Incoming round striking a Sherman by the Havel Gate bridge in the same replay](docs/impact-v19.jpg)

![Infantry reacting to a near miss on the road to the bridge, captured in the same turn](docs/cover-v19.jpg)

The camera checks the terrain for intervening ridges on every map. Switching to **Tactical view** restores the overhead lens, lighting and effects. Orders, ranges, spotting, unit positions and combat results are unchanged.

[The effects renderer](field/filmFX.js) draws smoke as overlapping, depth-sorted layers. The lighting within each layer is precomputed from a turbulent volume. Run `python3 tools/build_plume.py` with NumPy, SciPy and Pillow to regenerate [the texture](field/plume.webp). The game calculates each particle’s position from the event and playback time so you can scrub in either direction.

## Close-up models in v18

Press **V** or tap the eye to inspect a unit. Select **High** in **Pause → Preferences → Graphics** for contact shadows, dense grass and river reflections. The close cameras use four adapted 3D models by [Joanthan To](https://sketchfab.com/Toshueyi), licensed under CC BY 4.0. See [attribution and source links](CREDITS.md) and [conversion instructions](tools/armour/README.md).

- The M4A3(75)W Sherman, Panzer IV H, Panther and Pershing have separate turret, gun and road wheel assemblies. The renderer shares each vehicle’s geometry across the force. The other units retain their procedural models.
- New branches, ferns and mossy rocks from Poly Haven appear on terrain generated from each operation. Hedgerows follow local terrain and leave openings for roads. The new scenery affects appearance only. The rules, saves, turn sequence and replay timeline are unchanged.
- The four compressed vehicle assets add about 13 MiB. Current WebViews and desktop browsers unpack them locally. If a mesh cannot be loaded, the existing model remains available.

![Panther in an inspection test on the Spremberg bridge](docs/panther-v18.jpg)

![M4A3 Sherman moving at Havel Gate, captured in the game](docs/sherman-v18.jpg)

![Panzer IV H overlooking the river in the same replay](docs/panzer4-v18.jpg)

## Vehicle and bridge proportions in v17

The road, bridge and vehicles share one scale during inspection and replay. A centred Sherman leaves about 80 cm on each side between the tracks and curbs. See [vehicle dimensions, source drawings and approximations](SCALE.md). Press **V** or tap the eye to inspect a unit.

## Close views in v16

Choose **High** under **Pause → Preferences**. Use **V** or the eye button to inspect a unit, or watch a WEGO turn with the cinematic camera. The camera moves closer to moving squads in replays. The rules, weapon ranges and separation between opposing units are unchanged.

- `field/equipment.js` builds infantry, the Sherman commander, and vehicle fittings from sections, joint endpoints and hull dimensions. The Sherman and Panzer IV get separate rear plate and exhaust details. The material on a moving part stays attached as it rotates. Canvas, leather, skin and painted steel have separate responses to light, surface wear and dirt.
- `field/vegetation.js` places detailed tree branches near the camera, switches to lighter crowns farther away and groups grass into batches. `field/undergrowth.js` keeps a five-by-five window of small grass patches around close High views. It uses the triangles of the current map to place roots and skips lanes and building sites.
- `field/optics.js` uses the current frame's depth for contact shadows and a small amount of defocus at close range. The focus distance follows the subject of each shot. The tactical overview stays in focus. The Performance setting skips these filters, individual foreground blades and the river mirror.

![Infantry moving through woods in the same turn](docs/infantry-v16.jpg)

## Terrain and structures

The scenery is built locally from the current map. The renderer needs no per-mission backgrounds, external asset server or generated video. Switch to **High** in Preferences to see nearby banks, buildings, trees and bridges reflected in the water. **Performance** uses a sky tint with animated ripples.

- `field/landscape.js` derives the bridge axis from neighbouring land and roads. The painted road, deck, movement paths and replay heights share those coordinates. To add a crossing, mark a river hex as a bridge and connect it to a road hex on each bank. Keep enough space for approach ramps.
- `field/structures.js` builds instanced timber and girder spans with stone abutments. A town tile seeds roadside plots for farmhouses, barns and brick dwellings. The layout skips plots that overlap roads or other buildings.
- `field/renderer.js` blends soil, stone, forest floor and grass with a road mask, shapes the banks and scatters vegetation using local seeds. `field/river.js` mirrors only scenery into a 512 × 256 render target for close High views. Dynamic units, objectives and contact markers are excluded.
- Hexes determine positions, movement and cover bonuses. With optional crew spotting, pitched ground and the actual walls of buildings also block vision and fire. A sightline cutaway hides foreground objects during inspection and close replay shots.

Run `python3 tests/smoke.py` for all 18 scenarios, `python3 tests/campaigns.py` and `python3 tests/expansion.py` for campaign unlock/carry-over, >12-turn rollover/victory branches, save/resume past turn 12 and WEGO determinism checks. The checks include both directions of approach, deck clearance along the replay path, road setbacks and exclusion of actors from reflections. Run `python3 tests/touch.py` after building the Android package.

## Engagement distances

Both turn systems use the following maximum ranges. These are game balance values in hexes. Resuming an older save applies the new range and spotting values to its units.

| Unit | Attack range | Opportunity fire in Hybrid |
|---|---:|---:|
| Infantry | 2 | 1 |
| Recon cars | 3 | 2 |
| Sherman and Panzer IV | 4 | 3 |
| Panther, Pershing, M10 and PaK 40 | 5 | 3 |
| Wespe and Priest | 7 and 8 respectively | — |

Use a scout to spot targets for longer-range weapons. The firing unit still needs a clear line of fire. In WEGO, a unit with a valid shot can fire from its current position. When necessary, the planner looks for a firing position that keeps some distance. Hybrid direct fire loses accuracy with distance.

The planning map keeps large unit markers. Both turn review modes and inspection show models at 24% of their planning size. Hex centres stay fixed. Terrain and vehicle sizes are stylized, with no fixed metres-per-hex conversion.

## Watch the end of a WEGO turn

Execute a turn with automatic review enabled or open **Turn review** after execution. On turns with friendly action, the director follows a unit from the replay log, cuts between simultaneous events and holds on impacts. The film runs locally with synthesized engine, gunfire and impact sounds. No model downloads or API tokens are required.

- Drag the timeline to pause on a frame. Press **Resume** to continue.
- Switch between **Tactical view** and **Cinematic view** at the same point in the turn. Use the speed button to cycle through 1×, 2×, 4×, 0.25× and 0.5×.
- The camera can only follow one engagement at a time. Use the overhead view to inspect simultaneous action elsewhere. Enemy units follow the replay's visibility windows and may disappear when contact is lost.
- Turns with no eligible subject and sequential reviews keep their previous camera. The shot list and game state are repeatable. Pixel output varies with graphics settings and hardware.

### Reproduce the review clip

Run `python3 tests/replay.py` with Python Playwright and Chromium installed. The test automatically plots both sides of the first two Havel Gate turns, then checks turn two for firing distances, model scale, arrival before firing, increasing simulation time, hidden fire, repeatable camera and rig poses, infantry reactions and planted feet, smoke and debris after a reverse seek, repeatable audio, touch seeking and unchanged combat state. Turn three checks infantry losses across two withdrawals, rewind and save recovery. A separate skirmish checks save migration, spotting, weapon range and terrain blocking. Add `--mp4 havel-gate.mp4` to capture the clean game canvas at 1280 × 576 and 24 fps with the film's sound effects. This optional test export uses FFmpeg with libx264 and AAC. On headless Linux with Mesa, `EGL_PLATFORM=surfaceless` selects EGL rendering. The existing in-game desktop WebM recorder remains video-only.

## Play on Android

Open **Iron-Front-Command-v28.apk** on a phone or tablet running Android 9 or newer. If prompted, allow the app you used to open the APK to install it. You can turn that permission off again after installation. Use an up-to-date Android System WebView with WebGL2 support. The app runs in landscape and includes the game, fonts and artwork. It requires no server or internet permission.

- Tap a unit and then a highlighted hex to move, or tap a spotted enemy to attack. Tap the selected unit's name at the bottom for more orders.
- Drag to pan, pinch to zoom and use the curved arrows to rotate the map. Tap the eye to inspect a unit, then drag to orbit.
- Tap **Execute turn** in WEGO. Use Android Back to close a panel, exit inspection or pause. On the main menu Back minimizes the game.
- The app saves locally when you leave during planning, including pending orders. Choose **Continue operation** to resume. Clearing app storage or uninstalling deletes these saves. Browser saves are separate.

Performance graphics are the default on touch-first devices. Switch to High in Preferences if your device runs comfortably. Turn replays work in the app. The separate WebM recorder is available in supported desktop browsers.

![Havel Gate on a simulated 892 × 412 Android screen](docs/android.png)

## Play offline on desktop

1. Extract the full folder. Install Python 3 if needed.
2. On Windows, double-click **start-local.bat**. On macOS or Linux, run `python3 start-local.py` from the game directory.
3. Use the local address printed by the launcher in a WebGL2 browser. Leave the launcher running. No package installation or internet access is required to play once Python and the browser are available.

Saves use browser storage. To keep using an existing save, use the same browser profile, hostname and port. If v10 is running on port 8765, stop its launcher before starting this edition.

## First operation

Choose **Campaigns → Western Shield → Havel Gate → Begin operation**. Click a highlighted hex to plot a move. In WEGO, each unit holds by default until you give it orders. Press **Enter** to execute the turn.

| Control | Action |
|---|---|
| V | Inspect a friendly unit or return to the planning map |
| Left and right arrows in inspection | Browse the force without changing selection or orders |
| Drag and scroll | Orbit and zoom |
| Right drag or WASD | Pan the tactical map |
| G / F / L | Overview / centre selection / toggle labels |
| Q / E | Rotate camera |
| Space | Next ready unit |
| Escape | Leave inspection or pause the game |

The title uses illustrated key art. The screenshots on this page and in the [visual audit](AUDIT.md) show the actual WebGL scene. Use **Pause → Preferences → Graphics** to switch between High and Performance. Hardware acceleration is recommended.

![Operation Havel Gate at the start of WEGO planning](docs/orders.png)

## Build the Android APK

On Linux, install JDK 17, zip, Android SDK Platform 35 and Build Tools 35.0.1. Set `ANDROID_HOME` to the SDK directory. From the repository root run `./android/build.sh`. The script compiles the WebView activity, packages the offline files and signs and verifies `android/out/Iron-Front-Command-v28.apk`.

By default the script generates a local test key in `~/.android/iron-front-debug.p12`. Keep it private. Updates that preserve saved games require the same signing key. For a distribution build set `IRON_KEYSTORE`, `IRON_ALIAS` and `IRON_KEYPASS` to use your own signing key. Keep signing credentials outside the repository.

Run `python3 tests/touch.py` after building. The test serves files from the APK to Chromium with touch emulation and exercises controls, saves and turn execution. It requires Python Playwright and Chromium. Verify installation, graphics performance and lifecycle behavior separately on Android hardware.

## Project layout

- [android/](android/) contains the Android activity, manifest, icon and build script.
- [field/touch.js](field/touch.js) and [field/mobile.css](field/mobile.css) handle touch input and phone and tablet layouts.

- [field/director.js](field/director.js) plans WEGO shots and maps playback time to the battle clock. [field/foley.js](field/foley.js) builds the matching effects track.
- [field/renderer.js](field/renderer.js) builds terrain, vegetation, vehicle parts, infantry and materials using the existing Three.js instance.
- [field/menu.js](field/menu.js) and [field/command.css](field/command.css) implement the main menu, inspection controls and HUD styling.
- [assets/index-CsqUHKYJ.js](assets/index-CsqUHKYJ.js) is the reformatted production bundle supplied with v10, including engine and UI integration changes. The original component sources and build configuration were absent from that archive.
- [tests/smoke.py](tests/smoke.py) runs repeatable browser checks. For development, install Python Playwright and its Chromium browser, then run `python3 tests/smoke.py`. These dependencies are optional for players.

See [full play instructions](HOW-TO-RUN.txt) and [credits and notices](CREDITS.md).

## Offline cinematic reconstruction

- [Desktop rendering proposal and Vulkan comparison plan](docs/desktop-rendering.md)
- Phase 1 technical audit: [docs/architecture-audit-v20.md](docs/architecture-audit-v20.md)
- Phases 3–9 roadmap (incl. remaining §18 hardware benchmark): [docs/roadmap-phases-3-9.md](docs/roadmap-phases-3-9.md)
- Offline Blender/Cycles reconstruction status, commands, licences and limitations: [docs/CINEMATIC_OFFLINE.md](docs/CINEMATIC_OFFLINE.md)
- Asset provenance and generative-AI scope disclosure: [docs/ASSET_PROVENANCE.md](docs/ASSET_PROVENANCE.md)

The repository includes the scripts, asset provenance and small reports for Havel Gate.
Regenerate the large assets, local replay buffers, soundtrack and movies using the guide above.
The five-second firing and impact test covers frames 277–396. The full 24-second edit still needs a render and review.
