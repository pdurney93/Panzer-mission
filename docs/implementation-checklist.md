# Iron Front Command development log

Baseline main 18c7e02. The GitHub API reports [workflow 52163123433](https://github.com/pdurney93/Panzer-mission/actions/runs/52163123433) completed successfully for this revision.

## Current status

| Area | Evidence | Outstanding work |
| --- | --- | --- |
| Validation | Local Node and Python suites, Chromium, browser recovery and [Actions history](https://github.com/pdurney93/Panzer-mission/actions/workflows/metric-replay.yml) | Test on physical devices |
| Rules | Metric profile, classic save path, 8 m local moves, swept hull checks, load limits and withdrawal carry-over | Replace five-second decision pulses with finer authoritative movement and intercept timing. Validate curved bridge approaches and opposing traffic |
| Replay | 1× preserves 60 seconds. Private 3D review and restricted JSON and offline map exports. Rewind tests | Side-specific 3D distribution, additional observers and multiplayer support |
| Desktop | [Forward+ and Cycles output](render-tests/README.md), software Vulkan, native viewer package | GPU timings, capture shutdown reliability and a native command client |
| Art | Ground contact, independent wheel motion, vehicle wear, smoke, terrain detail and scale controls | Photorealism, species and building variety, interior gameplay and independently validated historical specifications |
| Personnel and terrain | Roster, treatment, suppression, cover, artillery craters and damage stages | Anatomical rigs, further casualty pose variation and terrain contact over shell holes |
| Combat | Provisional armour tables, fire correction, command succession and Veteran cooperation | Historical loadouts, reliability data and balance |
| Reuse | Portable rules, doctrine, motion and damage modules with six theatre presets | Extract remaining game logic from bundled UI and author actual period equipment datasets |
| Film and delivery | Browser capture, stereo mix, FFmpeg, verified 1080p minute and six-chapter campaign MP4, desktop archive, Android debug package | Hardware playback, release signing and full manual campaign playthroughs |

The sections below are chronological checkpoints. Check marks refer to the specific tests and versions in each entry. See [asset provenance](ASSET_PROVENANCE.md) and [credits](../CREDITS.md) for sources and terms.

## Environment

- [x] Shell, disk, network, GitHub and Chromium 156 via Playwright. Installed tools include Godot 4.7.2, Blender 4.3.2, FFmpeg, Pillow and NumPy.
- [x] Initial 24 Node checks under Node 24 (module detection is built in), three Python converter tests including Godot headless and Chromium metric turn review.

## Map and review changes

- [x] Profile preference with classic save detection and explicit capture overrides.
- [x] Friendly log export and regression checks for private fields. Full playable side-specific clips remain open.
- [x] Classic field integration, stress (all six missions), replay and spotting passed. 26 Node checks passed.
- [x] CC0 preparation and verification of 38 provenance records and 24 derived maps. No licence changes.
- [x] Android 35 debug build, signature and alignment checks. Device testing remains open.

## Integration checkpoint

- [x] Headless viewer and actual Forward+ startup on Mesa llvmpipe, Vulkan 1.4.305. Havel first pass rendered at 960×540. This is a software correctness run.
- [x] Havel Gate and Elbe Crossing each exported twice from a metric crew-sight run, 1,440 samples at 24 fps. State, geometry, pose and re-execution checks agreed within each pair. These captures predate the latest combat changes.
- [x] Classic smoke passed all six operations and 16 bridge checks. Field, stress and spotting passed on the initial metric run. A metric replay failure revealed a displaced unit resuming an obsolete path. The corrected metric fixture passed position, timing, track contact, pose rewind, damage and state checks.
- [x] 30 Node checks, including reversible acceleration profiles, swept hulls, bridge damage thresholds and silhouette sampling. Three Godot conversion checks. Eight offline cinematic tests passed, one legacy package fixture skipped.
- [x] Rechecked browser integration after changes to individual sight, hit chances, equipment and treatment.
- [x] Compared the revised materials at matched frames. The native viewer remains an experiment. Do not infer real GPU frame times from runs here.

## Early modelling limits

Metric review timing is continuous between recorded events. Authoritative attacks and movement still resolve at pulses. Later checkpoints add retreat carry-over, conservative reservations, pivot checks and crater effects. Vehicle mass, crew positions and three silhouette samples are approximations. A medic can only treat a casualty at the same tile. Equipment varies with the roster in the browser. The offline package still shares one prototype per archetype. Recheck crew and cover balance before relying on these values as historical data.

## v27 candidate

- [x] A local advance or reverse keeps the original hex and facing. The browser test chose a Sherman, saved the order, resumed it, moved 8 m, checked negative belt travel and repeated the mid-move pose after seeking.
- [x] The revised metric stress run replayed all six missions from saves on every round. Western Shield operations ended in victory, defeat and victory. Iron Ring ended in defeat, defeat and victory. These are automated scenarios, not a player balance study.
- [x] Classic and metric smoke each reached all six maps and 16 bridges. The GitHub replay workflow succeeded on fbb0e45.
- [x] The v27 Android debug APK passed signature and alignment verification with API 35. Its local development signing key differs from other installations. Keep previous saves backed up before changing installations.
- [x] The browser movie passed a complete FFmpeg decode and probe of 120 frames, 24 fps, 960×540, H.264 yuv420p and 48 kHz stereo AAC. An earlier full-range JPEG conversion failed the pixel format check. The corrected encoder converts to TV range before encoding.

## Traffic and progression

- [x] Both campaign ladders advanced through all three missions, applied replacements, preserved veteran XP and stored six records after reload. The progression fixture injects wins. Stress runs exercise combat separately.
- [x] All 32 Node tests passed, including overlapping vehicle routes, conflict rollback and angular clearance. WEGO now checks stationary pivots and reserves swept vehicle corridors. A conflicting vehicle can retry next pulse. Conservative reservations can delay followers. Retreats and turns along curved routes still need fuller treatment.
- [x] GitHub Actions succeeded at 08f4289. The metric browser suite passed field, stress, review, replay and spotting before the traffic changes.
- [x] Matched 960×540 Havel frames 1 and 192 on Mesa Vulkan. The revised vegetation has lower contrast but individual cards remain apparent. The packaged Linux viewer loaded both scenarios headlessly, with a two-object cleanup warning at exit.

## Replay, artillery and personnel

- [x] [Actual captures](render-tests/README.md) include the matched comparison, Elbe and a Cycles CPU frame. The packaged Havel frame 192 exactly matched the revised Forward+ PNG. The first Cycles run flagged a billboard error. Camera-facing quads passed the original test on the second run, with 300 active instances checked.
- [x] Save map creates a self-contained player-side WEGO diagram. Chromium loaded the saved document content offline, played and rewound it, and passed private-field tests. Direct file navigation is restricted on this host. Full local 3D captures remain private.
- [x] 35 Node tests including command succession, medic eligibility, optional armour plates and metre range tables. The six missions passed the vehicle reservation stress run. Classic replay verified touch, damage, zoom and save recovery. GitHub Actions passed on 746f7db.
- [x] Reran metric integration for observed artillery, command and post-based aspect. The observer check uses a one-pulse correction window. The inherited ratings remain provisional.

## Turn boundaries

- [x] The focused engine fixture forces a withdrawal at second 55, verifies no teleport, restores twice and confirms the withdrawal overrides a fortify order on the following turn. It also saves after a spotting round, compares two salvos, tests lost communications and checks consumed ammunition.
- [x] Six metric missions with the revised support rules passed the stress check before the withdrawal work. The browser played, sought and saved a byte-identical copy of the five-second Havel clip over a loopback HTTP server.
- [x] Verified combined changes and reran spotting after a 30-second click timeout during simultaneous CPU rendering. Full temporal hull sweeps, accurate firing on the move and physical ground deformation remain open.

## Recovery and verification

- [x] GitHub Actions replay checks passed at 3a13bba and 0bcf18f. An earlier run caught an incompatible string evaluation in the map browser test. It now observes the clock without weakening the document security policy. [Build run](https://github.com/pdurney93/Panzer-mission/actions/runs/52169932275) packaged desktop and Android. Each CI debug build uses an ephemeral key.
- [x] Fresh local metric field, spotting, turn boundaries, reverse orders, replay, desktop controls, both smoke suites and all 16 bridge approaches passed. The isolated [spotting job](https://github.com/pdurney93/Panzer-mission/actions/runs/52170142788) also passed.
- [x] Combined 17-second Havel film with seven seconds of planning screens and ten seconds of recorded review. FFmpeg confirmed 408 frames at 24 fps, 960 × 540 yuv420p, 48 kHz stereo AAC. Chromium played, sought and saved matching bytes. The review uses events from turn 2 between seconds 17 and 27, before the latest withdrawal adjustment.
- [x] Native terrain marks and smoke atlas correction. Both caches loaded headlessly. Godot 4.7.2 captured the corrected smoke at Havel frame 384. Capture shutdown is unreliable under software Vulkan. Do not use these timings to size a GPU.
- [x] Resume restored a missing Desktop High 720p sample exactly and reproduced the original sound mix. The exporter has two checkpoint integrity tests.
- [x] All 36 Node checks. Veteran planning changes passed six stress operations with matching reloads. Five defeats and one victory for the automated player call for further balance tests.

## Ground interaction and scale

- [x] Browser true-scale toggle, scout wheel contact and reverse seeking passed the desktop test. GitHub [checks on 779081b](https://github.com/pdurney93/Panzer-mission/actions/runs/52173894015) passed.
- [x] Metric artillery now stores up to 32 separate impact positions on land per tile. Nearby infantry gain cover, squads seek vacant craters on clear ground, and multiple impacts slow vehicles. A new Node check covers saves, wetness, and exclusions for bridges and rivers. All 37 checks pass. These are tuning values. Terrain marks do not alter the elevation mesh.
- [x] Two 320×180 Forward+ tests with a tiny three-frame fixture exited normally. Large software Vulkan captures remain unreliable on shutdown.

## Player-side review

- [x] Restricted records omit persistent IDs for observed enemies, suppress unseen firing positions and retain friendly HE and smoke support. The review title no longer discloses aggregate enemy losses. Friendly travel on the map uses an acceleration curve. The exported record is intended for the player commanding side zero.
- [x] All 38 Node checks, offline map playback and seek, classic and metric browser replay suites passed. Full local diagnostics still contain enemy information.
- [x] [GitHub Actions](https://github.com/pdurney93/Panzer-mission/actions/runs/52174449394) passed on 86fc96a. Metric field integration confirmed HE craters retained after loading a sequential game. The capture watchdog distinguishes incomplete files, failed exits and stalled shutdowns in isolated process tests.

## Crew stations

- [x] Metric vehicle crew wounds survive mechanical repair. Driver loss reduces movement, gunner and loader losses reduce firepower, command and radio losses disrupt orders, and the sight solver removes incapacitated observers. Existing classic part damage remains supported. Field orders display affected crew.
- [x] Node passed 39 tests including crew station selection and save restoration. The nine station lists are provisional design data in field/data/crew.js. A scenario may override crewStations. This does not simulate exact vehicle interiors, historical casualty probabilities or dismounted vehicle crew units.
- [x] The new capture watchdog verified five 960×540 Havel images (192, 384, 392, 720 and 1200) from the packaged cache. Godot exited with code zero on this run. Prior hangs remain a known issue.

## Vehicle and bridge checks

- [x] Driver wound reduced movement and observer count. The browser verified the wound persisted after a gun repair and reload. Standard and Veteran stress runs reached an outcome in all six missions with matching turn re-executions. The automated player won two Standard and one Veteran operation.
- [x] Deck rail sweeps now check real route segments and hull rotations at bends. Node passed 40 tests. A fresh metric stress run passed all six scenarios, including both directions of the road entries with a Pershing-sized probe. The sweep assumes a straight centreline per segment and conservatively bounds rotation at joints.
- [x] All five Elbe Crossing captures passed the same checks as Havel with a clean exit.

## Route clocks and contact reports

- [x] Record metric duration and acceleration from the actual route to the selected post. Use these times for traffic, browser review and the player map. The movement scheduler still makes decisions at five-second boundaries. The browser can sample a slightly different soil height from the simulation.
- [x] A forced enemy withdrawal now checks observation at departure and arrival. The test hides the starting post, reveals the destination and verifies the route length against the recorded speed curve. Forty Node checks and the browser boundary fixture passed.

## Mixed ammunition

- [x] Metric vehicles have AP and HE allocations measured in engagements. The rack selects ammunition for the original target, even if something else intercepts the shot. Field orders show available types. Hybrid forecasts and resolution reduce penetration for HE against armour and the soft-target effect of AP. Classic saves without a rack retain their total supply.
- [x] Forty-one Node checks, all six Standard stress operations (including rack totals on every surviving unit after every turn), replayed saves and turn boundaries passed. The initial proportions in field/data/ammunition.js and fallback multipliers are uncalibrated. The simplified combat mode still uses aggregate damage.

## Restricted native cache

- [x] The friendly-only converter generated a Havel cache with ten allied units, three friendly flashes, no enemy pivots and no original soundtrack. The alternative camera follows the Sherman using only its own body coordinates. Godot cleanly captured frames 1, 192 and 720. All five converter tests passed. Original diagnostic files remain private.

## Native paint and release checks

- [x] Six Godot converter tests. Matched Sherman frame 259 before and after restoring the live patina data. Both PNGs verified with shutdown timeouts. The earlier smoke shot at 384 is an M10, corrected in the render notes. The native release contains refreshed Havel, Elbe and friendly Havel caches. Each passed headless startup.
- [x] GitHub Actions passed at 2ac24a0. The release archives were checked against 106 common game and media files. The APK passed v3 signature verification. Further local metric checks passed spotting, touch, field, replay, smoke and Veteran. These ran across successive revisions. No physical Android or GPU test.
- [x] Style tests checked both finishes at seven points of Elbe with unchanged game state. The checkpoint rejects switching styles mid-recording. Provenance verified 38 entries and 24 derived maps.

## Offline media verification

- [x] The revised 16-second Havel preview combines three two-second order screenshots and ten seconds of uncompressed game time (turn two, seconds 17–27). 1280 × 720, 384 frames. Browser playback, seek and download passed. Game source 21488a5 for the excerpt. No footage generated by an external service.
- [x] The natural Havel Gate full-minute export, from the earlier ecf41c8 game snapshot, passed 1,440 frames at 24 fps with stereo sound. Both the master and a smaller 720p version passed Chromium seek and download, and Film Lab import and byte-identical save checks.
- [x] Film Lab now accepts local files above 128 MiB for playback and saving. Processing retains its size limit. OpenCV contrib 5.1.0.95 advertised the API but failed to load the bundled model. Capability detection now checks the model itself. Version 4.14.0.94 passed all six Film Lab tests. The browser consent test used a stand-in service without spending credits.
- [x] [GitHub workflow 52178323571](https://github.com/pdurney93/Panzer-mission/actions/runs/52178323571) passed the native armour revision.

## Campaign combat

- [x] Western Shield completed on Standard with three actual Minor Victories. The order-only test executed all 37 turns through browser WEGO, checked paths, imported the next mission's core and verified campaign records after a reload. Candidate orders were selected offline by trying branches from saves. This is a regression test for attainable outcomes, not a blind player or a balance rating.
- [x] Campaign deployment now clears incompatible crew, infantry lines, placement and ammunition when a core replaces a different platform. The boundary test swapped a Sherman and rifle squad and verified both rosters.
- [x] Both Standard campaigns passed together through the browser with all 71 turns and all six final records after reloading. Iron Ring used 12 turns at Oderbruch, 12 at Spremberg and 10 at Teltow. The run earned two Minor Victories and one Decisive Victory. No result flags were injected. Run `python tests/campaign_play.py` in a Chromium environment with WebGL2. The fixture path test uses automated entries in the order queue and does not test mouse input on every turn.

## Recording the campaign runs

- [x] GitHub [run 52183685081](https://github.com/pdurney93/Panzer-mission/actions/runs/52183685081) passed. Three checkpoint tests passed locally, including order histories and refusal of changed prior mission orders. The recorder checks the expected core progression, active units and paths and captures the plotted orders screen.
- [x] All six chapters verified. See the delivery checks below.

## Artillery relief and replay

- [x] Ground vertices now sink into shallow bowls around metric HE shell holes. Rims overlap without stacking. The mesh recomputes normals when the set changes. The original heights are restored on rewind. The 0.31 m centre depth and 0.09 m lip are visual approximations. The tactical model uses saved hole locations for cover and travel costs. Collision, undercarriage and LOS still use the undisturbed height sampler.
- [x] All 42 Node tests passed. The metric browser field suite caught a missing excavation flag in the replay event projection, then passed after the fix. It verified displacement at impact, zero on rewind, identical changed vertex count on repeat and persistent relief after review. Ranging and correction information now accompany public off-map events. Pre-change recordings retain their old event format.

## Manual fire selection

- [x] The Field orders panel now offers Auto, AP and HE on mixed-rack vehicles. A unit keeps its preference when one type runs out, falls back to its remaining ammunition and resumes the selected type after resupply. Auto is still the default. Total ammunition counts engagements, not individual shells.
- [x] 43 Node tests passed. Chromium verified actual button clicks, the loaded-round forecast, the saved preference, the reset to Auto and both artillery replay and sequential fire tests. GitHub [run 52184538302](https://github.com/pdurney93/Panzer-mission/actions/runs/52184538302) passed for the crater change and both packages matched all 107 runtime files at that revision.

## Browser frame pacing

- [x] Added the [desktop browser benchmark](desktop-rendering.md#browser-frame-pacing). A functional test on Havel Gate completed the command and review passes at High with a verified 1920×1080 drawing buffer and unchanged game state. Chromium needed the software mode launch flags in this environment. Mesa llvmpipe used one CPU thread alongside two other offline renders. The three-frame warm medians were 8750 ms for command and 7050 ms for review. The short overloaded smoke run only verifies the tool. No GPU or sustained frame-rate result is available.
- [x] [GitHub run 52185283699](https://github.com/pdurney93/Panzer-mission/actions/runs/52185283699) passed the ammunition selector revision.

## Time-dependent vehicle clearance

- [x] Added optional Timed crossings for metric WEGO. All 44 Node checks passed, including opposing vehicles, staggered traffic, near misses, concurrent crossings and curved approaches. Chromium verified the setup checkbox, save/restore and reverse playback for an eight-metre move taking 5.011 s.
- [x] With the option enabled, six Standard operations ran to completion with identical outcomes after repeating every turn from a save. Two were victories for the automated player. Alternative arrivals changed the second Elbe turn, so the earlier order fixtures are pinned to the default whole-corridor rule. Both default campaign histories passed all 71 turns again. See [movement assumptions](metric-prototype.md#timed-crossings-beta).

## Release verification at 4950076

- [x] [GitHub run 52189248954](https://github.com/pdurney93/Panzer-mission/actions/runs/52189248954) succeeded. All 107 runtime files in the desktop archive and locally signed Android v27 APK matched the checkout. The offline touch checks passed the four viewport layouts, inspection, planning, gestures, reload and both turn modes in Chromium. No hardware device installation or Google Play signing was tested.
- [x] The full Elbe Crossing turn-two Acrylic render from 2ac24a0 recovered its first 1441 frames after a Cloud restart. The 1920×1080 and 1280×720 copies passed media probes for 1800 frames of H.264 at 30 fps with 60 seconds of AAC audio. Chromium verified playback, seeking and byte-identical downloads over loopback. The original framebuffer was rendered offline using software WebGL. Those frame rates describe the exported movies.

## Residential lots

- [x] Captured four Havel Gate lots using fixed cameras in High at 1280×720. Added open window recesses, partition walls, floors, a stove and sideboard, rain pipes and ironwork to both residential kits across maps. The first comparison exposed stretched brick textures. Aligned wall courses in local space and repeated the four shots. See [matched cameras](render-tests/README.md#residential-lots).
- The Android path retains simplified closed shells. The desktop rooms are visible through the openings. There is no room-by-room pathfinding, window firing logic or simulation of glass.

## Crew service and delivery checks

- [x] Temporary breech stoppages after discharge use an independent deterministic sample per engagement. Metric WEGO vehicles with mixed or HE racks can lose 10 to 25 seconds based on firing interval and crew availability. Rapid fire, wear and fatigue increase the risk. Field resupply services the gun. The default 0.012 base chance per engagement is provisional. Use `stoppageRate: 0` in a scenario to disable it. Classic rules, sequential play and small arms keep their previous behavior.
- [x] All 45 Node tests and both full campaign order histories passed. The metric Chromium field test forced a stoppage at 55 seconds, checked five seconds remaining at the next turn, then verified restored range and resupply.
- [x] The 90-second campaign film contains 2160 measured frames at 1280×720, 24 fps and six chapters. Each starts with three seconds of the actual plotted orders followed by a 12-second game review excerpt with game effects. The source was 6cdae17 with the campaign recorder subsequently committed in 4f1eef1. It predates room, mesh relief, stoppage and manual ammunition changes. The six orders histories were also verified after these changes. The 15-second Havel artillery clip used 4950076, with the newer relief and manual ammunition available. All recordings used local rendering.
- [x] Chromium played, sought and downloaded both movies, verifying SHA-256 against the source bytes. The desktop Film Lab imported and downloaded the campaign movie offline. These checks use a loopback server and an isolated browser profile. They cannot establish how a recipient's ChatGPT client handles attachments.

## Native navigation

- [x] Added a seek bar, frame clock, free camera and return to the recorded camera. A headless integration test checks restoration of position and lens after seeks. The Havel Forward+ scene rendered the overlay on frame 259 and the elevated free camera on frame 260, 960×540. The free camera mutes the precomputed director soundtrack and is not collision constrained.
- [x] Chromium metric smoke passed all six operations, 16 bridge and approach checks, sequential play and browser error checks after the residential kit and breech update. [GitHub Actions 52196546044](https://github.com/pdurney93/Panzer-mission/actions/runs/52196546044) passed for aa3b744.
- [ ] The first updated software Vulkan batch captured both Havel images but hung on shutdown. Elbe exited prematurely once. A fresh X display produced both requested frames for Havel, Elbe and the allied cache. The full Havel process still needed a watchdog. Keep the timeout visible until the cause is isolated.

## Field record and native delivery

- [x] Player-only map records add unit selection, strength, route traces, shot navigation, friendly ammunition and friendly ranging reports. Enemy ammunition, enemy IDs and private aim offsets remain excluded. Node passed 46 tests. An isolated Chromium page played the exported Havel turn-three HTML with networking disabled. Selection, skipping forward and back, repeated seeks and pause passed. Run `python tests/player_map.py captures/player` to repeat the export.
- [x] The updated Linux zip passed headless camera and seeking assertions against all three shipped caches. [GitHub Actions 52198610407](https://github.com/pdurney93/Panzer-mission/actions/runs/52198610407) passed. A reduced-quality capture of Havel frames 259 and 384 exited normally with two valid PNGs. The full-quality shutdown issue persists on software Vulkan. Experimental alternate rendering paths were excluded after frame mismatches.

## Optional engagement distances

- [x] The new Long-range fire checkbox is off by default. Scenario authors can configure direct fire limits in metres. The operational survey, limits and test assumptions are described in [metric geometry](metric-prototype.md#long-range-fire-beta). Averages in the source provide context, not per-gun accuracy claims.
- [x] The setup and reload test placed a target 18 sectors from a Sherman. Changing the target post by 25 m crossed its 1,200 m test limit. A broken gun could not fire. All six Standard long-range stress runs completed and re-executed every turn identically after restoring. Only Teltow was an automated victory. Long-range balance needs additional playtesting. Both default campaigns passed again.
- [x] All 14 final browser regression suites at 6be3ef8 passed including both spotting, replay, stress and smoke profiles, desktop style switching and campaign progress. The offline APK test passed. The desktop archive and APK both matched 109 runtime files. [GitHub Actions 52199275116](https://github.com/pdurney93/Panzer-mission/actions/runs/52199275116) passed.

## Combined realism options

- [x] 35fec4c passed [GitHub run 52202226233](https://github.com/pdurney93/Panzer-mission/actions/runs/52202226233), local packaging, offline touch and both turn systems. All 110 runtime files matched the desktop zip, signed APK and checkout.
- [x] Enabled crew sight, Timed crossings and Long-range fire together. Every turn of all six scenarios reproduced from saves in both Standard and Veteran. The automated player won Teltow on each difficulty and lost the other five. These independent scenarios used automatic orders, not the campaign fixtures.
- [x] Measured direct tank strike events with both endpoints. Excluded support, collateral, obstacle and intervening hits. All 587 checked events were within the configured post range. Maximum 1,159 m. Means below are approximate, weighted from rounded mission means.

| Difficulty | Turns | Tank events | Mean distance |
| --- | ---: | ---: | ---: |
| Standard | 71 | 274 | 595 m |
| Veteran | 71 | 313 | 574 m |

Repeat with `IFC_METRIC=1 IFC_LONG_RANGE=1 IFC_TIMED=1 IFC_CREW=1 python tests/field_stress.py`. Set `IFC_DIFFICULTY=veteran` to run the second pass. These game measurements cannot verify historical accuracy.

## Final integration rerun

- [x] Repeated all 14 browser suites with the engagement changes at 9a0c7f1. All returned zero. [GitHub run 52203416682](https://github.com/pdurney93/Panzer-mission/actions/runs/52203416682) passed. Both plotting and reloading with the two beta options were covered by the metric orders test.
- [x] The batch capture watchdog now accepts an explicit Performance setting and records the selected preset. At 960×540 on llvmpipe the reduced-cost run saved frames 259 and 384 of the full Havel cache and exited with code 0. Do not mix its output with the default preset when comparing revisions.

## Delivery

- [x] Launched the extracted offline desktop archive and verified HTTP Range returned 206. All 110 game files matched the APK and checkout. All six Film Lab unit tests passed with compatible OpenCV. The native viewer script matched the Linux package.
- [x] Captured Western Shield turn 3 at Havel Gate from aa3b744 with campaign orders, crew sight off and High Natural selected. The 1,800 frames at 1920×1080 and 30 fps cover 60 seconds at 1×. The 1280×720 film holds on the plotted orders for three seconds before the full turn. Later changes added optional long-range fire and more public map controls. Recorded play uses default range and traffic rules.
- [x] Local Chromium playback, seeking and SHA-256 download comparisons passed on both Havel films. Film Lab saved the 63-second copy. Verified the offline review ZIP, all three portable movies, four comparison sliders, the 390 px layout and tactical map navigation using the included loopback launcher with non-local requests disabled. The Cloud browser blocked direct file:// navigation. External chat downloads and user hardware remain unverified.
