# Iron Front Command development log

Baseline main 18c7e02. The GitHub API reports [workflow 52163123433](https://github.com/pdurney93/Panzer-mission/actions/runs/52163123433) completed successfully for this revision.

- [x] Check shell, disk, network, repository and Chromium 156 via Playwright. Installed tools include Godot 4.7.2, Blender 4.3.2, FFmpeg, Pillow and NumPy.
- [x] 24 Node checks under Node 24 (module detection is built in), three Python converter tests including Godot headless and Chromium metric turn review.
- [ ] Complete field, stress, spotting, replay and campaign checks and rerun after changes.
- [ ] Metric settings, compatibility, movement, collision and turn boundaries.
- [ ] Side-specific records and seek verification.
- [ ] Havel and Elbe Forward+ validation, visual comparisons and benchmark. No exposed GPU on this machine.
- [ ] Materials, equipment, structures, landscape, damage and infantry.
- [ ] Combat, command, AI and reusable theatre data.
- [ ] Cinematic export, sound, credits, decoding and delivery builds.

Until checked, items remain open. See ASSET_PROVENANCE.md and ../CREDITS.md for existing licences.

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
- [ ] Recheck final browser integration after changes to individual sight, hit chances, equipment and treatment.
- [ ] Compare the revised materials at matched frames. The native viewer remains an experiment. Do not infer real GPU frame times from runs here.

## Remaining modelling limits

Metric review timing is continuous between recorded events. Authoritative attacks and movement still resolve at pulses. Retreat carry-over, fully concurrent path reservations, pivot collisions and tactical terrain deformation remain open. Vehicle mass, crew positions and three silhouette samples are approximations. A medic can only treat a casualty at the same tile. Equipment varies with the roster in the browser. The offline package still shares one prototype per archetype. Recheck crew and cover balance before relying on these values as historical data.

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
- [ ] Rerun metric integration for observed artillery, command and post-based aspect. The observer check uses a one-pulse correction window. The inherited ratings remain provisional.

## Turn boundaries

- [x] The focused engine fixture forces a withdrawal at second 55, verifies no teleport, restores twice and confirms the withdrawal overrides a fortify order on the following turn. It also saves after a spotting round, compares two salvos, tests lost communications and checks consumed ammunition.
- [x] Six metric missions with the revised support rules passed the stress check before the withdrawal work. The browser played, sought and saved a byte-identical copy of the five-second Havel clip over a loopback HTTP server.
- [ ] Verify combined changes and rerun spotting after a 30-second click timeout during simultaneous CPU rendering. Full temporal hull sweeps, accurate firing on the move and physical ground deformation remain open.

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
