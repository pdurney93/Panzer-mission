# Iron Front Command v20 — Phase 1 architecture and realism audit

Scope: **Phase 1 only** of the 22-section realism and tactical-simulation specification, paired with the
Phase 2 offline Blender/Cycles reconstruction experiment. Phases 3–9 (gameplay and engine changes) are
deliberately **not** implemented here; their design and prioritisation are in
[roadmap-phases-3-9.md](roadmap-phases-3-9.md). Gameplay, simulation, rules, AI, save and Android runtime
code were left unmodified. Additions are confined to `tools/cinematic/`, `cinematic/` (replay benchmark and
asset provenance), `licenses/CC-BY-4.0.txt` (offline licence text), additive `CREDITS.md` / `README.md`
sections, `.gitignore` and `docs/`.

Evidence classes used throughout this document (never conflated):

- **Measured**: obtained by executing the unmodified game or exported replay in Chromium/Playwright or by
  running Cycles headless on this machine. Measured values carry exact figures and, where applicable, SHA-256
  digests.
- **Static**: read directly from repository source/bundle files with line references. Not claimed to have
  been exercised on hardware unless also stated as measured.
- **Not measured**: requires hardware or environments absent from this build machine (physical Android
  handset, hardware GPU, 4K native renders).

Audit-domain numbering note: after context compaction, the verbatim numbered list of the 13 technical audit
prompts was not persisted in the repository. Rather than fabricate quotation marks or claim verbatim
reproduction, this audit enumerates **13 explicitly titled technical audit domains** covering the
specification's audit scope, and maps every finding to file/line and measured evidence.

## 1. Executive summary

Iron Front Command v20 has a genuinely strong core: a deterministic hex-grid WEGO simulation with a seeded
Mulberry32 PRNG whose state is serialised into game state, replayable turn logs, stateless replay review
emitters, an asset-only Android WebView with **no `INTERNET` permission** and a hardened `FilmSave` bridge,
and four detailed, properly attributed CC BY 4.0 imported tank models plus CC0 Poly Haven vegetation and
textures. Its limitations are structural rather than conceptual:

1. **Compiled-release architecture.** The application is a 2.17 MB prebuilt ES bundle
   (`assets/index-CsqUHKYJ.js`, 70,941 lines, minified local identifiers) spliced to 10 `field/*.js` modules
   via static imports, with **no `package.json`, lockfile, bundler config, TypeScript config or component
   sources** for the engine and React UI. `AUDIT.md` already acknowledged dependence on internal bundle
   symbols; the splice points are now a brittle integration boundary for deep simulation or renderer work.
2. **The cinematic detail models disappear at observation distances.** `showArmour`
   (`field/armour.js:240`) enables imported `detail.full` meshes only when
   `unit.root.position.distanceToSquared(camera.position) < 16` **squared scene units** — i.e. within
   **66.7 m** of camera (`16^0.5 / worldMetre = 4 / 0.06`). Measured during v20 directed review at
   `r = 4.26` (`fair_before_meta.json`): Sherman `camDistSq = 84.9` and Panzer IV `camDistSq = 165.3`
   (`detail0 = false, proxy0 = true`). Both tanks were therefore drawn as **procedural proxy boxes** (box
   turrets, slab mantlets, simplified tracks) in close-looking telephoto review frames, explaining the
   white slab-sided tank seen in `before_cinematic_v20.png` and `before_r_4.31.png`.
3. **Planning versus review scale is a deliberate 4.17× two-regime split.** `worldMetre = 0.06` and
   `metre = 0.25` differ by a factor of `4.1667`. In turn review and inspection `fieldScale = 0.24` exactly
   cancels `metre/worldMetre` (`0.25 / 0.06 * 0.24 = 1.0`), making review hulls **true scale relative to
   terrain metres** (measured Sherman hull `6.2740 m × 2.6671 m`, M10 `5.9700 m`, bridge clear width
   `4.26 m`). On the planning map (`scale = 1.0`), pieces are **4.1667× enlarged** relative to landscape
   metres so a tank hull spans ~74% of a 35.2 m hex spacing — a boardgame convention that leaks into player
   perception whenever planning and cinematic views are compared.
4. **Review time compression distorts physics timing.** In directed review, vehicle road moves run at
   measured screen speeds of **~68–82 m/s** and turret traverse runs at **~329°/s** in step-clock seconds
   (`i`), because `sampleFilm` (`field/director.js:102–111`) compresses each shot's `start → active` segment
   into `0.86` of shot length (`t <= k`) and `active → end` into the remaining `0.14`. Replaying poses at
   uniform step-clock `i` without remapping produces visibly toy-like, over-speed motion. Phase 2 solves
   this presentation-side by mapping simulation step clock `i` through monotone PCHIP film-time knots and
   inverting `sampleFilm` exactly back to the director clock `r` expected by `updateCinema(r)`.
5. **Panzer IV imported gun-forward envelope is short by 0.490 m (-7.0%) and existing tests cannot see it.**
   Measured from imported hull rear to muzzle along bore: **6.5296 m** vs `SCALE.md` / `field/scale.js`
   profile target **7.02 m** (`-0.4904 m`). Root cause is a mixed datum in `field/armour.js:199–214`
   (`rear` read from procedural proxy hull `boundingBox.min.z`, combined with imported `bore` pivots), while
   `tests/smoke.py:117–143` checks local `.position.z` sums, local `box.max.z - box.min.z` and local
   `tube` tip vs local `muzzle.position.z` — never `body.position + body.geometry.boundingBox` rear bumper
   to world muzzle. Left untouched per Phase 1 scope; specified fix in Phase 3+ roadmap.
6. **Tracks on imported models are static geometry.** `SCALE.md` states it explicitly, and the imported
   `full[0]` chassis mesh contains baked track shoes. Wheels rotate
   (`field/armour.js:246–249` scales `rig.wheels[0].rotation.x` by `wheelRadius/radius`), barrels recoil and
   turrets traverse, but track links do not articulate around sprockets — a clear close-up realism limit.
7. **Post chain in directed review creates low-contrast haze and miniature depth blur.** The High-quality
   composer order is Render → `lens` (`field/optics.js:7–78`) → UnrealBloom (`strength 0.115, radius 0.46,
   threshold 0.86`, bundle line 50382) → `OutputPass` → `finish` (`field/optics.js:79–128`). In directed
   review (`directed = 1`), `lens` DOF blur begins at only **12% relative focus error**
   (`|1 - focus/z| - 0.12`) with radius up to `size.y * 0.0063` (~4.5 px radius at 720p, before the
   `circle` clamp of 1.4 allows up to ~6.35 px), and `finish` then desaturates non-warm colours by up to
   **24%**, lifts black to `0.038`, applies 29% corner vignette and adds `±0.014` grain **after** tone
   mapping. Combined with fog colour `0x8c9da9` and `fog.near = max(1, dist * 0.76)` for `dist <= 32`
   (fog already starts between camera and target), this produces the milky grey veil and miniature-model
   softness seen in `before_cinematic_v20.png`.
8. **Cover is hex-level, not prop-level.** Trees, hedges and individual fences are visual scenery; cover and
   line of fire resolve on the hex grid (`AUDIT.md`, rules and scope). Rendering individual trunks and
   walls more realistically without changing tactical visibility makes some visual cover look protective
   when the rules treat it as non-cover — a design coupling Phase 3+ must address explicitly.

### Bottom-line answer to the experiment question

Yes — an offline Blender/Cycles reconstruction can present the same recorded WEGO turn with materially
higher fidelity (true-scale imported geometry at all camera distances, PBR material and weathering models,
physical sun/sky lighting and bounce behaviour, real telephoto depth of field, spatially timed audio) without
touching Android compatibility and with **zero AI generation services, credits or subscriptions**. On a
GPU-less 2-core CPU container it is a **render-time budget experiment**, not a real-time engine replacement:
frame times and memory measured on this box (two-pass benchmark ~65–86 s/frame at 960x540 before optimisation)
are reported in `docs/CINEMATIC_OFFLINE.md`; full-resolution movie performance was not measured because
the full movie render was paused. Android compatibility is preserved by construction
because the pipeline runs entirely offline outside the game runtime and nothing under `cinematic/` or
`tools/cinematic/` is packaged into the APK.

## Audit domain 1 — Repository structure, build provenance and source availability

Evidence:

- `index.html` (840 bytes, 19 lines) loads `./assets/index-CsqUHKYJ.js` as an ES module plus
  `./assets/index-C3f8n16M.css`, `field/command.css`, `field/mobile.css` and `field/filmLab.css`.
- `assets/index-CsqUHKYJ.js` is **2,169,641 bytes and 70,941 lines** — reformatted/prettified production
  output with minified identifiers (`bt` for `Color`, `cM` for `DirectionalLight`, `ap` for `Fog`,
  `_u` for the PRNG). It has **exactly 10 `import` statements, all pointing to `../field/*.js`**:
  `filmLab.js`, `filmFX.js`, `armour.js`, `scale.js`, `optics.js`, `foley.js`, `director.js`, `touch.js`,
  `renderer.js`, `menu.js` (several multiline imports). Three.js r180, React, React Router, Lucide and
  Mediabunny 1.66.8 are inlined inside the bundle.
- `field/` has 19 `.js` modules totalling **258,466 bytes / 7,914 lines** (`renderer.js` 44,829 B /
  1,450 lines; `equipment.js` 28,334 B / 1,041 lines; `filmFX.js` 14,667 B; `director.js` 13,548 B;
  `armour.js` 9,641 B; `scale.js` 3,023 B), plus CSS and texture files (directory total 19.65 MB).
- **Absent from repository**: `package.json`, lockfile, `vite.config.*`, `tsconfig.json`, original React
  component sources and the TypeScript/engine source tree that produced the v10 bundle. README `Project
  layout` confirms: *"The original component sources and build configuration were absent from that archive."*
- **Test harness monkey-patches bundle source on the wire.** `tests/smoke.py:28–34` (`manual_clock`) fetches
  `**/assets/index-*.js` over HTTP and string-replaces `"this.loop.start(),"` with `"(window.game = this),"`
  (`assert code.count("this.loop.start(),") == 1`), exposing the app instance as `window.game` and stepping
  the loop manually on GPU-less machines. Any rebuild that changes that exact substring count breaks the
  test harness silently at startup.
- `window.__IRON_DEBUG__` (bundle) is the supported automation surface used by tests and by our exporter
  (`startMission`, `getState`, `executeWego`, `autoPlotWegoPlayer`, `plotWegoMove`, `plotWegoAttack`,
  `watchTurnReview`, `getLastTurnReview`, etc.).

Assessment: the boundary between "engine inside minified bundle" and "new features in readable ES modules
under `field/`" has already produced tight coupling to private bundle symbols (`fieldKit`, `fitRig`,
`plumeLayer` and internal view properties `unitVisuals`, `unitYaws`, `unitMoveInfo`, `cinema`, `filmGround`).
Any Phase 3+ physics, cover or destruction feature that needs to modify combat resolution cannot cleanly
patch `engine` methods inside a minified class without brittle prototype monkey-patching. Recovering a
buildable source tree is the single highest-leverage structural investment (see roadmap Phase 3-A).

## Audit domain 2 — WEGO simulation architecture, turn state machine and rules boundaries

Evidence (measured via `window.__IRON_DEBUG__` and static code):

- Simulation lives on `game.engine` (`state` object, `units`, `tiles`, `round`, `weather`, `status`,
  `combatModel`, `rngState`). Turn flow: `startMission("havel-gate", "standard")` → planning
  (`plotWegoMove`, `plotWegoAttack`, `autoPlotWegoPlayer`) → `executeWego(instant)` resolves both sides and
  produces `turnEvents` (`getTurnEvents()`) and `getLastTurnReview()`. Sequential turn mode also exists
  (`endPlayerTurn` / `resolveEnemyTurn` in bundle `executeWego` wrapper).
- `state.combatModel !== "classic"` selects `hybridRules` (bundle `buildUnits`:
  `this.hybridRules = e.state.combatModel !== "classic"`). Havel Gate runs on the hybrid WEGO model; `README`
  notes turns with no eligible subject or sequential reviews keep the previous review camera.
- Hex geometry is **axial coordinates** (`q, r`) with `hexSize = Fn = 1.22` scene units:
  `Wt(q, r) = (sqrt(3)*Fn*(q + r/2), 1.5*Fn*r)` in Three `(x, z)` (`worldMetre = 0.06`). Adjacent hex centres
  are `sqrt(3) * 1.22 = 2.113` scene units apart = **35.22 m** on landscape ground. Map width/depth and tile
  types (river, bridge crossings, town lots, forest) are deterministic from `mapSeed` (`ED(mapSeed, ...)`).
- Movement and route lengths in review are interpolated world-space polylines (`buildPathData` path lengths
  in `tests/smoke.py:176–181`, `tests/replay.py` checks arrival before firing and increasing simulation time).
  At the exported step-clock sampling we measured **step-clock event windows**:
  - M8 (`id 0`) bridge approach: `i ∈ [3.50, 4.016]` s (`0.516` step-s duration, ~`42.3 m` displacement →
    compressed review speed ~**82 m/s**).
  - Sherman 1 (`id 1`) stationary at `(52.83, -30.50)` m (Blender coordinates relative to West bridge
    origin); turret traverse `relYaw +90.00° → +136.11°` (`46.11°`) during `i ∈ [4.1728, 4.3128]` s
    (**`329.4°/s` step-clock traverse rate**; real M4A3 hydraulic traverse is ~15–24°/s at full rate, manual
    much slower).
  - Panzer IV 12 (`id 12`) fires at Sherman at step-clock `i = 4.2596` s (outcome `miss`, shell arrival
    `i = 4.6196` s via `approach` offset ~4.8 m from Sherman). Sherman fires back at `i = 4.3128` s, flank
    penetration kills Panzer IV 12 at `i = 4.6728` s (`wreck` flag transitions 0 → 1 at that exact step time;
    unit `step` destroyed event at index 13 in effect/event enumeration).
  - `u7`/`u8` retreat `i ∈ [4.656, 5.36]` s; M10 (`id 5`) road move (`step 15`) and Rifle Platoon 3 (`id 3`)
    move (`step 14`) run `i ∈ [5.40, 5.913]` s (`35.2 m` path travel over `0.513` step-s → **~68.6 m/s** raw
    review speed).
  - Fog-of-war hidden enemy units (`u14, u15, u16` in exported manifest) have `visible = 0` throughout;
    hidden fire steps (`event.sourceVisible === false`) are tested by `tests/replay.py` to collapse firing
    position to target (`path[0].distanceTo(path[1]) === 0`).

Assessment: WEGO resolution itself is a solid discrete turn event producer — events carry `time`,
`duration`, `from`/`to`, `outcome`, `sourceVisible`, unit ids and `step` indices. The **review clock is
presentation-side time compression**, not physics time. Treating `steps[].start` / `effects[].time` as
director seconds (rather than step-clock seconds) was the first clock bug found and fixed during Phase 2;
the exact two-clock mapping is documented in `docs/CINEMATIC_OFFLINE.md`.

## Audit domain 3 — Determinism, random number generation and replay integrity

This area is strong and worth preserving verbatim in any engine migration.

- **PRNG is Mulberry32 over an integer state field.** Bundle line 17111:
  `n.rngState = (n.rngState + 1831565813) >>> 0`, then `Math.imul` avalanche and `/ 4294967296`. Initialised
  from `mapSeed` (`state.rngState = mapSeed >>> 0`, `state.version = 1`, bundle line 18315). There is **no
  reliance on `Math.random()` in combat resolution**.
- We scanned all **21 `Math.random` occurrences** in the bundle: all belong to React fiber/listener names,
  `three` UUID/vector random helpers and a BigInt UUID generator. Zero `Math.random` calls occur in `field/`.
- **Replay stateless design in `field/filmFX.js`**: header comment states *"All emitters are evaluated in
  seconds from a public cue or the recorded movement timeline. No integration or random state survives
  between frames, including when scrubbing backwards."* Verified: particles are closed-form functions of
  `(cue, age)` and a stateless integer hash (`random(k)`).
- `field/optics.js` comment (lines 1–2): *"All filters are spatial: the same frame must render identically
  even after a seek in the opposite direction."* `finish` grain clock is driven by `filmClock` (not wall
  time: bundle `this.finish.uniforms.clock.value = this.cinema?.filmClock ?? 0`).
- **Measured determinism on exported replay package** (`verify_cinematic.py` and exporter logs):
  - Two independent fresh browser passes (`run1`, `run2`) executing the same 3-round Havel Gate plan gave
    **identical final state SHA-256** `8cc0f60c300f6eb5ba623e0d780ae9156d344aa54bf3c43e728b8e853e2a2337`,
    `steps=True`, `anim=True` (identical packed animation matrices bit-for-bit across passes).
  - Re-execution check (`reexecuteFinalTurn` via engine) returned `ok=True, rngMatch=True`
    (`rngState = 1752666520`), `liveStateUntouched=True`, `engineStateUntouchedByReviewSampling=True`.
  - `updateCinema(r)` at exact step times produced `v.elapsed` equal to requested step time `i` to within
    `1.07e-14 s` in the motion probe and `< 1e-8 s` in packed frames (`step_time` stored in package
    `tracks.npz` and verified `< 1e-9` against `review_to_step(review_clock)`).

Implication for migration: cross-platform determinism requires integer-exact PRNG (`uint32` arithmetic and
`Math.imul`-equivalent 32-bit wrap semantics, not floating-point RNG or platform-dependent `rand()`), exact
event ordering (stable sort on recorded sequence index rather than unordered hash/dict iteration — JS
`Map` preserves insertion order, Python 3.7+ `dict` preserves insertion order, C++ `unordered_map` does
not, Godot `Dictionary` preserves insertion order), and keeping simulation ticks independent of render
frame rate. See engine comparison in section 15.

## Audit domain 4 — Save persistence, migration and lifecycle compatibility

Evidence:

- Simulation state carries `version: 1` (`state.version = 1`, `seed`, `rngState`, `difficulty`, `weather`,
  `round`, `maxRounds`, etc.). Campaign progress object also uses `version: 1` (bundle line 54704).
- `localStorage` keys in bundle: `"iron-front.save.v1"` (`UE`), `"iron-front.settings.v1"` (`kE`),
  `"iron-front.campaign.v1"` (`IE`), `"game.muted"` (`_2`). Saves are JSON strings wrapped in `try/catch`
  (quota or storage errors do not crash gameplay). Save validation (`NL(n)` predicate) and normalisation on
  load handle old or malformed saves (`tests/replay.py` explicitly exercises save migration and spotting,
  weapon range and terrain blocking on a separate skirmish).
- Browser save continuation and same-browser profile dependence are documented in `README.md`; browser
  saves and Android WebView saves are separate (`README` Android section).
- Android lifecycle: `android/MainActivity.java:221–234` calls `window.__ironSuspend?.()` and
  `game.onPause()` on `onPause`, and `game.onResume()` plus `window.__ironResume?.()` on `onResume`.
  `field/touch.js` implements `suspend`, `androidBack`, `installMapInput`.
- **Measured**: `savedSame=True` in baseline capture scripts (`JSON.stringify(dbg.getState())` before and
  after entering and scrubbing directed review is byte-identical), and our exporter verified
  `engineStateUntouchedByReviewSampling=True`. Phase 2 never touches `localStorage` in game code.

Risk for Phase 3+: adding new unit fields (armour facing, component damage, building damage states) requires
defaulting in the load normaliser so `version: 1` saves from v20 still load — bump a sub-schema field or keep
`version: 1` with additive defaults and regression-test old saves. Never change `rngState` draw order
conditionally on presentation state.

## Audit domain 5 — Scale systems, coordinate spaces and vehicle envelope registration

Scale algebra (verified from `field/scale.js` and measured mesh bounds):

- `metre = 0.25` modelling units per metre; `worldMetre = 0.06` landscape scene units per metre;
  `fieldScale = worldMetre / metre = 0.24`.
- Apparent ground size of a hull authored with length `L` modelling metres at rig root scale `s` is:
  `L_ground_m = (L * 0.25 * s) / 0.06 = L * 4.1667 * s`.
  - Review / inspection (`s = 0.24`): `L_ground_m = L * 1.0` — **true 1:1 scale to landscape metres**.
  - Planning map (`s = 1.0`, `README` "tactical map retains enlarged pieces"): `L_ground_m = L * 4.1667` —
    a Sherman hull appears as `26.14 m` on the tactical grid where hex spacing is `35.22 m` (74.2% of hex
    spacing, deliberately oversized for selection).
- Bridge: bank separation gives `37.33 m` deck length, `4.26 m` clear deck width (`bridgeClear = 4.26 *
  worldMetre` in scene units), 160 transverse boards, 1.10 m handrails, 1.80 m post spacing (`SCALE.md`).
  Measured clear width `4.26 m` and Sherman side margin ~`0.80 m` per side (checked in
  `verify_cinematic.py`: `bridge_clear_width_4_26m` and `sherman_bridge_margin_over_0_6m_per_side` pass).

Measured envelopes from exported imported meshes (`tracks` / world pivot matrices in `verify_cinematic.py`,
Blender metric units):

| Vehicle (source) | Hull length measured | Hull width measured | Gun-forward measured | Profile target length / forward | Status |
|---|---:|---:|---:|---:|---|
| M4A3(75) Sherman (`id 1`, imported `sherman.bin`) | 6.2740 m | 2.6671 m | 6.2740 m | 6.274 / 6.274 m | Exact match |
| M10 Wolverine (`id 5`, procedural rig — not an imported `.bin`) | 5.9700 m | 3.0500 m | 6.8300 m (muzzle reach along bore) | 5.97 / 6.83 m | Exact match |
| Panzer IV Ausf H (`id 12`, imported `panzer4.bin`) | 5.92 m chassis hull bbox (5.30 m projected rear-front at rest frame excluding some fittings) | 2.88 m nominal / 3.29 m with side screens | **6.5296 m** | 5.92 / **7.02 m** | **Gun-forward -0.4904 m (-7.0%)** |

Root cause of the Panzer IV `-0.4904 m` discrepancy (measured pivot chain, rest frame index 10 where turret
is centred and bore level):

- In `field/armour.js:199–214`: `rear` is `chassis.find(c => c.isMesh).geometry.boundingBox.min.z` — the
  **procedural proxy chassis hull's** minimum local `z` after `fitRig` scaling. `turret.position` is set to
  `rear + race[1]*metre`, `gun.position` to `rear + bore[1]*metre` minus `turret.position`, and
  `muzzle.position.z = (profiles[type][2] - bore[1]) * metre` (`profiles.panzer4[2] = 7.02`, `bore[1] =
  4.3754878 m` from `media/armour/panzer4.bin` header). Thus the muzzle is placed `7.02 m` ahead of the
  **proxy** rear datum.
- Imported part `full[0]` (`body` mesh) is placed at `piece.position = (0, 0*metre, rear + 0*metre)` because
  `asset.pivots[0] = [0, 0]` for Panzer IV (`pivots[1] = [1.6244, 3.1364]`, `pivots[2] = [2.0483, 4.3755]`).
- Measured along gun bearing `muzzle_dir` at frame index 10: Sherman imported rear from root = `-3.1694 m`
  and implied `gun - bore[1]` datum = `-3.1694 m` (**datum error `0.0000 m`**). Panzer IV imported rear-most
  chassis vertex from root = **`-2.8708 m`** while implied `gun - bore[1]` datum = **`-3.3349 m`** — the datum
  sits **`0.4641 m` further aft than the imported mesh's rear bumper** along that bearing (`0.464 m` datum
  offset plus muzzle-to-bore projection angle accounts for the `-0.4904 m` net envelope deficit measured by
  `verify_cinematic.py`). In short: **the imported hull's local rear vertex extent does not start at its
  local origin `z = 0`; its rear extends to roughly `z_local` corresponding to `+0.46 m` in front of the
  datum**, whereas the code places `body` origin at `rear` assuming local `z = 0` is the rear bumper.
- Why `tests/smoke.py:117–143` passes anyway:
  1. Line 117–124 checks `hull = rig.suspension.children.find(o => o.isMesh).geometry` (procedural proxy
     hull) and `rig.turret.position.z + rig.gun.position.z + rig.muzzle.position.z - min.z` (sum of unrotated
     local `.position.z` values), not composed world transforms of imported `body.position + box.min.z`.
  2. Lines 138–143 check imported `body.geometry.boundingBox` `max.z - min.z` (hull length 5.92 m — passes
     because length is measured between its own two vertices regardless of origin offset!) and
     `tube.geometry.boundingBox.max.z - rig.muzzle.position.z` (local barrel tip vs local muzzle offset —
     passes by construction). Neither test compares world rear of `body` with world `muzzle`.
- Additional scale notes in `SCALE.md`: M26 Pershing uses aft-facing length as proxy; roof lines, turret
  widths and barrel diameters are visual estimates; Panzer IV fitted width with skirts is `3.29 m` (crossing
  test explicitly tests `[5.92, 3.29]` alongside profile table, `tests/smoke.py:197`).
- Infantry and non-profile units in `fitRig` (`field/scale.js:22–26`): archetypes not in `profiles`
  (infantry, PaK etc.) take `rig.body.scale.setScalar(unit.cls === "infantry" ? 0.69 : 0.76)` — uniform body
  scale factor without per-mesh dimension verification; there is no equivalent `profiles` ground-metric
  height target test for soldiers in `smoke.py`.

## Audit domain 6 — Rendering pipeline, lighting, shadows, fog, post-processing and materials

Renderer and post chain (High quality tier, measured/static):

- Three.js **r180** on WebGL2 (`CREDITS.md`; renderer `SRGBColorSpace` output, ACES/AgX-family tone mapping
  token `l1` in bundle with `toneMappingExposure = 1.06` — `l1` is minified Three tone-mapping constant).
  EffectComposer chain order in bundle (around line 50375–50392): RenderPass → **`this.optics`** (`lens`
  depth shader) → **`UnrealBloomPass`** (`strength = 0.115`, `radius = 0.46`, `threshold = 0.86`) →
  **`OutputPass`** (`$O`, applies tone mapping and sRGB conversion) → **`finish`** (`CE(finish)` grade).
- Lights (bundle lines 50183+): hemisphere `HemisphereLight(0xe2ecfa, 0xc3ab94, 1.68)`; sun
  `DirectionalLight(0xffebd0, 3.15)` positioned at `(mapCenter.x - 24, 50, mapCenter.z + 26)`, shadow map
  `2048` on High else `1024`, PCF-style shadow map type (`I2`), init bias `-0.00035`, `normalBias = 0.022`;
  cool fill `DirectionalLight(0xb5cff0, 0.49)` at `(30, 20, -25)`; procedural environment map target with
  `environmentIntensity = 0.5`; two flash point lights `PointLight(0xff.., 0, 16, 2)`.
- Weather light adjustment: `sun.intensity` set to `3.09` (clear), `2.15` (overcast), `1.65` (other);
  `hemi.intensity` `1.68` (default), `1.95` (snow), `1.48` (rain).
- Dynamic per-frame fog and shadow (`assets/index-CsqUHKYJ.js:54312` region):
  - `scene.fog.near = Math.max(1, dist * (dist > 32 ? 0.98 : 0.76))` and `scene.fog.far = dist + (clear ? (dist < 10 ? 36 : 50) : rain ? 24 : 31)` — linear `Fog` in **scene units** (`dist` is camera distance in scene units).
    For close review at `dist = 4` scene units (`66.7 m`), fog starts at `3.04` scene units (**50.7 m**) and
    saturates at `35` scene units (`583 m`). Fog colour overcast `0x8c9da9` (`field/director.js:373`).
    Note: because `fog.near` is `0.76 * dist` when `dist <= 32`, foreground objects closer than the camera
    focus target already accumulate linear fog — a direct contributor to the milky foreground wash.
  - `filmLight` (`field/director.js:352–386`) sets sun position offset `(-32, +27 overcast / +15 clear, -24)`
    relative to target (overcast sun elevation ~**34°** — fairly steep directional sunlight even under
    overcast sky), sun colour `0xe7e9f1`, `sun.intensity *= 1.21` (overcast → ~`2.60` combined with base
    multiplier), `hemi.color = 0xb8d4f4`, `hemi.intensity *= 0.81`, `scene.fog.color = 0x8c9da9`,
    `scene.fog.far = 13`, `sky.material.color.setScalar(0.76)` — and returns a restore callback. Since the
    per-frame block reassigns `fog.near` and `fog.far` from `dist` (checked in bundle), `fog.far = 13` is
    superseded per frame; `fog.color` and sun/hemi multipliers persist while review light is active.
    (An earlier concern about `fog.far < fog.near` was checked against per-frame code and rejected.)
  - Dynamic shadow frustum (`if (this.sun.castShadow)` block): `radius = Math.max(cinema?.directed ? 2.7 : 6, Math.min(35, dist * 0.83))` scene units, `shadow.camera` square `±radius`. At `dist = 8` scene units
    (`133 m`) radius is `6.64` units (`110.7 m` half-width → `221 m` full width → `221 / 2048 = 0.108 m` texels
    at 2048 map, `0.216 m` at 1024); at `dist = 30` scene units radius hits `24.9` units (`830 m` full width →
    `0.81 m` texels on 2048 map). Close-up shadow softness is bounded by camera-distance-coupled shadow texel
    density. `normalBias` is `0.0019` when `low` else `0.013`.
- `field/optics.js` (`lens` pass, High quality only): screen-space horizon contact AO (9 taps, up to 55%
  darkening floor `0.45`), plus depth-of-field disc blur (`10` spiral taps). Directed cinema (`directed > .5`)
  uses `circle = clamp(abs(1 - focus/z) - .12, 0, 1.4)` and `blur = circle * size.y * .0063` (radius up to
  ~6.35 px at 720p) — shallow camera-distance focus with strong blur threshold of only 12% relative focus
  error creates tilt-shift miniature separation. Spatial-only hash noise keeps this repeatable after seeks.
- `finish` pass (`field/optics.js:79–128`): 5-tap FXAA-like edge filter (`mix` factor `mask*.68`) + unsharp
  term `0.119`. In directed cinema (`film = 2`, `film > 1.5`): desaturation toward luma by factor `0.76 +
  0.27*warm` (**24% desaturation** on cool/neutral surfaces — desaturates olive drab and greens toward grey),
  contrast `(c - 0.37)*1.13 + 0.371`, cool-toe/warm-highlight split toning, black lift `c = 0.038 +
  0.942*clamp(c,0,1)` (**raises black floor by 0.038 and compresses white to 0.98**), corner vignette up to
  **29%**, and grain `(n - 0.5)*0.028` (`±0.014` amplitude). Applied after `OutputPass`, it reduces micro-
  contrast and saturation of already sRGB-encoded pixels — directly visible as grey wash in baseline stills.
- Terrain and materials: continuous `fieldSurface` mesh interpolated from original tile elevations with
  road mask (`R` road, `G` contact shadow, `B` rut/wetness — exported in `road_mask.png`); photographic
  `onBeforeCompile` materials combine diffuse JPEGs, OpenGL normal maps and rust/grime detail; imported
  armour material (`field/armour.js:50–154`) uses `patina` (`surface` Uint8 normalised attribute) channels as
  `(cavity, polish/wear, kind/255)`, `coat` = `rusty_metal_05_diff` and `grime` = `forest_leaves_04_diff`
  (`field/equipment.js:943–944`), procedural wavy 3-tone German camouflage (`axisPaint`) or olive plate
  (`vec3(0.115, 0.112, 0.065)`), stencil cross/star projection and height-based `dirt`.
  - Phase 2 finding on our first port: simplifying edge wear into a large unclamped `edge_mask` with high
    metallic (`0.78`) produced light grey metallic panels on Sherman side/rear plates; replacing it with the
    faithful `armour.js` shader port (`field/armour.js:87–120` exact formulas, coat/grime textures, cavity
    `pow(cavity,1.3)` AO, stencils and dirt) eliminated those false grey plates. This demonstrates how much of
    the vehicles' realistic appearance comes from the custom GLSL material formula, not just mesh geometry.
- Baseline measured Havel Gate High inspection submission (~830,000 triangles across passes) is reported in
  `AUDIT.md` item 3; shadow map and alpha-card overdraw are the dominant costs on real GPUs (hardware frame
  rates were not measured on this GPU-less container).

## Audit domain 7 — Vehicle models, articulated rigs, suspension and detail LOD

- Four imported chassis rigs (`media/armour/{sherman,pershing,panzer4,panther}.bin`, 2.5–5.0 MB each; gzip-
  compressed custom binary: `uint32 jsonSize`, JSON `{parts, pivots, radius}`, then aligned `Float32` position,
  `Int8` normal, `Uint8` surface/patina, `Uint16/32` index arrays). Authored by Joanthan To (Toshueyi),
  CC BY 4.0, adapted by welding, scaling, gun elevation changes, surface/material replacement, part splitting
  and baked occlusion (`CREDITS.md`).
- Pivot hierarchy from `.bin` `pivots`: `full[0]` chassis on `suspension` (position `(0, y*metre, rear +
  z*metre)`), `full[1]` turret on `turret`, `full[2]` gun on `recoilSlide` (position `(0,0,0)` relative to
  recoil slide, vertices pre-offset), `full[3..]` wheels on `suspension` (or hull-root frame via local slot
  transforms). Articulation tested in `smoke.py`: `top.parent === rig.turret`, `tube.parent ===
  rig.recoilSlide`, `body.parent === rig.suspension`, axle pair counts `8/6/8/6` for panzer4/sherman/pershing
  (note: `smoke.py:128` expects `{panzer4:8, sherman:6, panther:8, pershing:6}` pairs of road wheels; our
  exported manifest labels `full3..` wheel pivots accordingly and `verify_cinematic` confirms hull/gun sizes).
- Detail LOD (`field/armour.js:232–250` `showArmour`): `enabled = !!close && distSq < 16` scene units².
  - `close` passed from caller is `this.cinema || low` (bundle line 54259: `showArmour(u, this.camera,
    this.cinema || low)` — so in cinema review `close` is truthy, but **the `distSq < 16` distance gate still
    applies**).
  - Consequence measured in v20 review (`fair_before_meta.json`): Sherman at `camDistSq = 84.9` and Panzer IV
    at `camDistSq = 165.3` render `proxy` meshes (`proxy0.visible = true`, `detail0.visible = false`) — i.e.
    the crude procedural kits (`rig.detail.proxy` hidden when `enabled`, shown when `!enabled`).
  - Wheel-part count check in `tests/smoke.py:127–131`: `pairs = [...rig.detail.full].slice(3)` has length
    equal to `{panzer4:8, sherman:6, panther:8, pershing:6}` (`asset.pivots.length - 3`); the test names
    this constant `axles`, so it counts wheel pivot entries, not necessarily individual road wheels.
  - Consequence for Phase 2: our Blender scene builds **all imported `full` parts unconditionally** and
    skips `proxy` meshes for imported units (verified in `browser_export.js` mesh selection). This is an
    intentional visual improvement over v20 review LOD and is disclosed: the Cycles reconstruction shows
    the true imported models that v20 review switches off beyond 66.7 m, rather than hiding that difference.
- Suspension and motion: wheels spin around local X using recorded `wheels[0].rotation.x` ratio; `tracks` are
  static baked geometry on imported chassis (`SCALE.md`); barrel recoil slides `recoilSlide` along bore and
  returns (`u.maxRecoil = 0.18` m measured in manifest; visually confirmed barrel retraction ~0.5 m scale
  variation between frame 290 and 293 in Cycles stills before spring return — recoil curve from engine event
  drives `recoilSlide`). Hulls pitch/roll with terrain (`applyWegoCinemaPosesAndRigs` driven by step clock
  `i`); suspension offset base `0.003` modelling units (`fitRig`). Track ribbons/ground chevrons were tested
  in Phase 2 and rejected visually (raised reflective rails on banks); ground contact uses rut mask, wet mud
  shading, track dust and wheel rotation instead.

## Audit domain 8 — Infantry models, crews and articulation

- Infantry uses `method: "leg"` procedural articulated rigs (`u.rig.leg.flex`, `leg.straight` variants) with
  2-bone sagittal IK in `field/director.js` (`stepLeg` directly below `sampleFilm`, lines ~115–145: computes
  knee/ankle joint lengths, `distance = Math.min(a + b, Math.hypot(down, reach))`, plants soles on ground as
  hips drop and lift varies). Web-based crews and `gunCrew` seats toggle `seat.original.visible`
  (`bundle` near `showArmour` caller).
- `tests/replay.py` asserts infantry reactions, planted feet, gun barrel/rig poses and reverse-seek pose
  repeatability in real turn review.
- Phase 2 export handles leg rigs by keeping `leg.straight.visible = true` and `leg.flex.visible = false`
  during rigid pose export and exporting articulated limb slot transforms from `unitVisuals` world
  matrices (`browser_export.js` lines 206–215); soldier visibility follows recorded fog-of-war and strength
  windows. Infantry helmets/bodies are procedural approximations (not scanned/photoreal humans); at wide
  distances they read as squad groups, at close range they remain stylised game miniatures. This is disclosed
  as a visual limitation rather than hidden by camera distance.

## Audit domain 9 — Vegetation, terrain surface, water, structures and weather

- **Static world meshes**: continuous `fieldSurface` terrain mesh plus horizon ring and water plane
  (`field/renderer.js`, `landscape.js`, `river.js`, `structures.js`). Water surface sits at scene `y = 0.11`
  (`GroundGrid.water_surface_z()`), river banks slope into it; road/contact-shadow/rut information is
  painted into a canvas texture (`landscape.paint`) which our exporter captured directly as
  `road_mask.png` (`R = road`, `G = contact shadow`, `B = rut/wetness`) — exact ground feature alignment,
  verified by roads meeting bridge approaches in Cycles S2 stills.
- **Vegetation sources** (`CREDITS.md`, Poly Haven CC0):
  - `media/grove.bin`: Poly Haven Tree Small 02 (Rico Cilliers) trunks/branches/leaf cluster positions,
    Fern 02 (Rob Tuytel and Rico Cilliers) fronds + `field/fern.webp`, Rock Moss Set 01 (Kless Gyzen) boulders
    + `field/rock_moss_set_01.jpg`.
  - Composed cutout atlases: `bough.webp` from Tree Small 02 leaf cutouts on procedural twigs; `needles.webp`
    from Fir Tree 01 (Rob Tuytel, Rico Cilliers); `sward.webp` from Grass Medium 01 (Rob Tuytel, Rico Cilliers);
    `fern.webp` colour+opacity maps. All four verified RGBA WebP with meaningful alpha channels in Phase 2
    (`sward.webp` 1024×512 alpha median 155/255; `bough.webp` 1024×1024 alpha median 0 — sparse leaf clusters
    with cutout gaps).
- **Dynamic instance compaction (`field/vegetation.js:113–175`)**: `trimPlants()` rebuilds compacted instance
  arrays per sector whenever camera anchor changes (`p * 3` rounded), keeping `sites` within tier distance
  `limit` from camera (`far` tiers invert the distance predicate). Saved `matrices` and `colors` slices per
  batch. **Consequence for any offline exporter**: `InstancedMesh.count` and `instanceMatrix.array` at a
  single browser instant only describe the camera-relative sector window active at export time — not the
  full immutable battlefield site list. Far trees/hedges outside that window are already absent from the
  exported buffers (visible in Phase 2 as tree coverage thinning toward distant field edges; horizon ring
  and atmospheric mist cover the outer boundary).
- **`instanceColor` per-instance tint**: `vegetation.js` `tier()` batches and `undergrowth` use
  `mesh.setColorAt` (`instanceColor`), which `browser_export.js` did **not** export (it groups instances
  solely by `matricesB64`, concatenating `parts`). Phase 2 compensates for linked foliage with `ObjectInfo.
  Random` brightness variation (`0.80–1.15`) and for merged sward with a baked deterministic per-clump
  `tint_rand` attribute. Disclosed as an intentional simplification, not exact `instanceColor` reproduction.
- **`field/undergrowth.js` is a near-camera, camera-locked grass window, not world scenery**:
  - Builds `25 * 21^2 = 11,025` instance capacity of 20-blade tufts (each 3 vertices per blade, 20 triangles
    per tuft, `vertexColors` greyscale gradient `0.28..0.86` tinted by `hues` via `setColorAt`).
  - Vertex shader (`line 69`) shrinks blades with `transformed.y -= .115 * smoothstep(1.45, 2.24,
    length(cameraPosition - instanceMatrix[3].xyz))` — blades collapse to zero height once the game camera
    is more than `2.24` scene units (**37.3 m**) away.
  - `v.updateGrass` (lines 127–130) sets `mesh.visible = v.qualityTier === "high" && p.y < 2.8 &&
    v.controls.getDistance() < 6` — drawn only for ground-level cameras close to `controls.target`.
  - Exporting its `instanceMatrix` snapshot into Blender produced **11,025 static solid grey-olive 3D tufts**
    (`map: null`, opaque procedural material in our first pass, unexported `instanceColor` hues missing)
    scattered in the wrong place for cinematic cameras. In Phase 2 we **removed this group from Blender
    placement** (`skipped_undergrowth_instances: 11025`, removing 52% of all linked-instance objects and
    cutting scene sync time and RAM) and instead rely on `sward.webp` grass clumps with upward normals,
    non-shadow-casting cards and mottled terrain grass texture. We also tested a dedicated 93k single-
    triangle 3D grass blade mesh and rejected it visually (uniform rigid needles looked worse than
    textured sward cards).
- **Structures and cover**: procedural farmhouses (red clay or medieval brick walls, timber boards, plaster
  brick, stone footings — maps credited in `CREDITS.md`), bridge (`structures` / crossings). Visual props do
  not individually block fire; `AUDIT.md` explicitly states cover and fire resolve at hex level. Imported
  armour `.bin` materials use `DoubleSide`; in Cycles all unit materials render two-sided.
- **Foliage normal and shadow lesson from Phase 2 iterations**: setting `sward`/`fern` card normals upward
  (`(0,0,1)` world) with smooth shading and `visible_shadow = False` removed the black backface blobs and
  sharp card shadows on the ground and matched card irradiance to the terrain — standard foliage-card
  practice that also reduces CPU shadow-ray alpha work. Earlier foliage albedo multiplied by an extra
  `2.0 × 1.35` gain produced pastel chartreuse cards; removing that boost and using direct texture × tint
  albedo restored natural linear leaf reflectance.

## Audit domain 10 — Cinematics director, shot planning and review time clocks

This domain was the single most important correctness discovery for Phase 2.

- `field/director.js` exports `planFilm` (line 6) and `sampleFilm` (line 102). `sampleFilm(film, seconds)`:
  - Finds shot `s` containing director seconds `r` (`seconds < s.at + s.length`, else last shot);
  - `t = clamp((r - s.at) / s.length, 0, 1)`;
  - `k = s.active < s.end ? 0.86 : 1` (for `establish` shots `active` is undefined, so `undefined < end`
    is false → `k = 1`);
  - `time = t <= k ? mix(s.start, s.active ?? s.end, t / k) : mix(s.active, s.end, (t - k) / (1 - k))`;
  - returns `{ shot, t, time }`. `updateCinema(r)` clamps `r` to `film.duration`, calls `sampleFilm`, and
    drives step-clock-dependent systems with `i = frame.time` (`v.elapsed = i`).

- **Two distinct clocks exist**:
  1. **Director clock `r`**: the argument passed to `v.updateCinema(r)`. Shot `at` and `length` and
     `film.duration` (`19.4964 s` for the recorded Havel Gate auto film with 7 shots) are in `r` seconds.
  2. **Step clock `i`** (`v.elapsed`): the time passed to `applyWegoCinemaPosesAndRigs(i)`,
     `syncCinemaEffects(i, t)` and `followSquad(view, c, subject, time)`. `steps[].start`, muzzle/fire
     timestamps, `effects[].time`, `effects[].endTime`, shell `from/to` interpolation `p = i - e.time` and
     `units[].deathReviewTime` are all in **step-clock `i` seconds**. `effects[].endTime` / `steps[].end` and
     `shot.end` extend to ~`26.6` step-s in the exported Havel Gate record.

- Consequence of getting this wrong (encountered and fixed in Phase 2): passing a step-clock timestamp
  `t_fire = s.start + muzzleAt` directly as `r` to `updateCinema` samples a *different* shot at the wrong
  local `t`, yielding a different `i` (`i = 4.522` instead of `4.3128` — a `0.21` step-s error that misses
  the exact discharge frame). Correct approach: compute `step_time` (`i`) per output frame from a monotone
  time-warp designed in step clock, then compute director clock `r = step_to_review(i)` by piecewise-linear
  inversion of `sampleFilm` over `(r_nodes, i_nodes)` (`tools/cinematic/review_clock.py`). Then pass `r` to
  browser `updateCinema(r)` and assert `abs(v.elapsed - i_target) < 1e-8` (measured `< 1.07e-14 s`).
- **Auto-director output** on the recorded Havel Gate turn 3 clip (`manifest.gameShotsReference`, identical
  across independent runs): 7 shots — `establish` unit 6 (`at 0`, `len 2.4`, `i 0→3.7996`), `gun` unit 6
  (`at 2.4`, `len 3.1`, `i 3.7996→4.9696`), `track` unit 7 (`at 5.5`, `len 2.25`, `i 4.9696→5.6996`),
  `impact` unit 8 (`at 7.75`, `len 3.65`, `i 5.6996→10.78`), `track` unit 5 (`at 11.4`, `len 2.8`,
  `i 10.78→14.58`), `track` unit 3 (`at 14.2`, `len 2.4964`, `i 14.58→16.72`), `withdraw` unit 3
  (`at 16.6964`, `len 2.8`, `i 16.72→26.6`). Total director duration `sum(len) = 19.4964 s`.
- Phase 2 spec §19 requires six specific narrative beats (`S1` tracked vehicle on muddy road, `S2`
  countryside/bridge, `S3` long-lens Sherman, `S4` turret finishes traverse & fires, `S5` timed impact on
  Panzer IV 12, `S6` wider aftermath/advance). Because `updateCinema(r)` only obeys recorded step times, we
  chose **which recorded moments `i` to visit and for how long** via PCHIP knots over film time and inverted
  to `r` — **the game still computes every unit pose, turret angle, recoil slide, wheel rotation, visibility
  flag and `wreck` transition natively inside `updateCinema(r)`**; we never synthesise unit poses or
  fabricate events. The cost is that on-screen motion speed follows our film-time warp (physically plausible
  `~4.5 m/s` M10 road march instead of `68 m/s`), and the event order in `i` is non-monotonic across shot
  cuts when a later shot revisits an earlier step window (e.g. S1 visits `i ∈ [5.41, 5.675]` on M10's
  advance before S3 visits `i ∈ [4.16, 4.32]` on Sherman's traverse). Within each shot `i` is strictly
  monotone (verified in QA); cuts between shots re-order step windows deliberately as cinema editing does.
  This trade-off — non-linear review-time montage of a single simultaneous WEGO timeline — is fundamental to
  showing simultaneous events from separate cinematic angles and is explicitly disclosed.

## Audit domain 11 — Effects, smoke, ballistics visuals and audio synthesis

- `field/filmFX.js` (`plumeLayer`, 490 lines): WebGL replay-only particle pass on a custom `ShaderMaterial`
  with a `4 × 4` tile atlas `field/plume.webp` (576×576 RGB greyscale channels — **RGB has no alpha channel**,
  density is encoded in RGB: `rho = cloud.r * (1 - smoothstep(.35, .475, length(local)))`, lighting `shade =
  .27 + 1.19*cloud.g + .17*(local.y + .5)`, flame heat from `cloud.b` and `cloud.g` via `heat = flame *
  clamp(1.43*cloud.b + .25*cloud.g + .06, 0, 1)` and colour term `vec3(2.9, 1.12, .3)*heat*smoothstep(...)`
  with component factors). Procedural tiles `tile < 0` use radial falloff (`tile < -1.5` squares alpha).
  Fragment discards at `alpha < 0.004`.
- Emitters (all deterministic functions of `(age, seed)` with `random(k)` hash):
  - `muzzle(e, age)` (`filmFX.js:143–212`): 7 flash jet puffs over `0.064` step-s (`jet = 1 - age/0.064`) at
    `along` distances `s*(0.015 + i*0.023)*(0.68 + 0.5*rise)` scene units and widths `s*(0.052 + i*0.009)`
    scene units, plus core glow `0.5*s` wide at `p` (`tile = -2`), 14 smoke puffs over `rise = 1 -
    exp(-age*13)` with fade `0.66*exp(-age*1.63)`, and 13 ground pressure dust puffs for full-scale guns.
  - `impact(e, age, c)`: outcome branches `miss` / `ricochet` (`bounce`) / hit, and `fatal` determined by
    `abs(unitDeathTime - e.time) < 0.06` (matches `deathReviewTime` — Panzer IV 12 fatal impact at
    `i = 4.6728`); velocity-aligned fragments, lobes, arc soil pieces and ground dust; camera flash light.
  - `burn` on knocked-out hulls by integer emission ticks, `track` dust for moving non-infantry units within
    distance cull (`track` emission gated on `inMoveInfo`, `speedEnv > 0`, `weather !== "rain"`).
  - Shell / tracer streak quads oriented along velocity between `p_a` at `m` and `p_b` at `m + 0.03`.
- Blending: Three `ShaderMaterial` transparent normal alpha blending applies tone mapping and sRGB
  conversion inside fragment shader (`#include <tonemapping_fragment>`, `<colorspace_fragment>`) **before**
  framebuffer alpha blend (`gl_FragColor.rgb` is display-encoded, alpha linear).
- Phase 2 Cycles port lesson (verified by cross-seed variance and float EXR tests, corrected after an
  earlier false positive): Cycles path tracing performs **Monte Carlo closure sampling on BOTH
  `MixShader(Transparent, Emission)` AND `AddShader(Transparent, Emission)`**. A controlled 15-layer test
  (`alpha = 0.35`, 32 fixed samples, denoiser off, 4 seeds) measured identical per-pixel cross-seed standard
  deviation (`0.01279` mean, `0.03479` max) for `MixShader` and `AddShader`. An earlier 2-quad mean-only check
  matched `AddShader` to `< 0.007` sRGB because matching the *expected* value does not remove Monte Carlo
  variance; fixed 32-sample renders of the full scene (`test_fixed_spp`) still showed stipple, and
  `AddShader(Transparent(1 - alpha), Emission(rgb, strength = alpha))` also wrote wrong premultiplied EXR
  alpha (alpha became path-termination probability while emission was scaled by `alpha^2`).
  - Exact alpha match (verified to `< 1e-4` at 256 samples on 5 overlapping layers): `MixShader(factor = alpha,
    Transparent(color = white), Emission(color = rgb, strength = 1))` with `film_transparent = True` writes
    exact premultiplied `C = alpha * rgb`, `A = alpha` (5-layer test: `alpha` mean `0.83203` vs analytic
    `1 - 0.7^5 = 0.83193`; composite `max_err = 0.00008`).
  - Working stipple remedy (`tools/cinematic/two_pass.py`): **two-pass compositing**. Pass 1 renders the
    scene without FX (adaptive sampling + OIDN safe once stochastic smoke is absent); Pass 2 renders only FX
    over `film_transparent` with deterministic Holdout occluders (`Holdout` for opaque meshes,
    `MixShader(Transparent, Holdout, binary cut)` for cutout foliage, so binary factor 0/1 adds no sampling
    variance), `max_bounces = 0` and compositor/mist disabled. In linear float, premultiplied FX RGB and alpha
    are Gaussian-filtered (`sigma = 1.1 px`, conventional image filter, no AI denoiser on FX) and composited as
    `fx_rgb + (1 - fx_a) * bg_rgb` before AgX. At 960x540 on frames 293 and 370, local 5x5 high-pass noise std
    in smoke regions fell from `0.0218` (single-pass fixed 32 spp) to `0.0081` and `0.0245` to `0.0123`.
    Measured cost was `65.5 s` and `85.6 s` per frame (BG `45.3 s`/`60.1 s`, FX `19.5 s`/`24.9 s`, composite
    `< 0.7 s`) — still too slow on 2 CPU cores for a 576-frame movie without background-pass optimisation.
    These two composites were checked by pixel-noise metrics; final S1–S6 visual sign-off and full movie
    render were not completed (work paused).
- Also critical in Blender: keyframing `rotation_quaternion` requires `obj.rotation_mode = "QUATERNION"`
  explicitly — Blender objects default to `'XYZ'` Euler and silently ignore quaternion F-curves (our rounds
  3–4 early stills rendered flat horizontal quads seen edge-on as thin streaks for exactly this reason).
  `build_vfx_in_blender` now sets `rotation_mode` and asserts both evaluated `p_op > 0.05` and median
  billboard-normal-to-camera `|dot| > 0.95` at active frames after build.
- Audio (`field/foley.js` + Phase 2 `tools/cinematic/render_audio.py`): game synthesises engine, gunfire and
  impact sounds locally in WebAudio (no sample packs required, repeatable). Phase 2 offline audio is a
  separate pure-NumPy synthesiser evaluated from the recorded simulation cues mapped to final film times,
  with physical speed-of-sound propagation delay (`t_recv = f_emit + d / 343` m/s), camera-relative
  equal-power stereo pan, distance attenuation and air-absorption one-pole low-pass, continuous phase-
  integrated engine/track rattle and wind, peak normalised to `0.84` (-1.5 dBFS peak). Verified QA:
  48 kHz stereo, exact 24.0 s duration, zero clipping, exact propagation delays.

## Audit domain 12 — Film Lab, video capture and AI / FSRCNN features

- `field/filmCapture.js` and `filmLab.js`: desktop browser recording captures the game canvas (`canvas
  captureStream` / WebCodecs frames) and muxes MP4 locally with **mp4-muxer 5.2.2** (MIT, `field/mp4-muxer.js`,
  `licenses/mp4-muxer.txt`) or WebM via MediaRecorder. `README` notes the bundled archive clip
  `media/operation-havel-sample.webm` (625 KB) is the original **v10** sample, not v20 graphics.
- `film_lab/` Python tools (`render.py`, `local.py`, `wan.py`, `http_api.py`, `FSRCNN_x2.pb`, `README.md`):
  - Local upscaling uses **FSRCNN ×2** (`FSRCNN_x2.pb` from Saafke's TensorFlow project, Apache 2.0,
    `licenses/FSRCNN.txt`, OpenCV contrib) and runs in OpenCV without external API calls when OpenCV contrib
    is installed (`test_film_lab.py` skips `test_offline` if OpenCV contrib is absent). The Android APK does
    not include `FSRCNN_x2.pb` (`CREDITS.md`).
  - Optional `wan.py` / `http_api.py` implement **Wan video-to-video restyling** via external weights or API.
    `CREDITS.md` explicitly warns *"AI edits may change the depicted vehicles"* and that `Wan weights and
    third-party API access are separate`. This is opt-in Film Lab functionality, not needed for gameplay or
    review.
- **Pre-existing generative-AI asset in baseline**: menu key art `media/havel.png` (referenced by
  `field/command.css` lines 28, 35) was generated with **OpenAI ImageGen** (`CREDITS.md` first paragraph).
  It is a menu background illustration only, not a 3D texture or runtime input to battle rendering.
- Phase 2 provenance boundary: our reconstruction uses **zero generative-AI image or video models** (no Wan,
  no diffusion, no AI frame interpolation — all movie frames are native Cycles path traces at the target
  frame rate). AI involvement in this project is limited to the coding assistant that wrote the
  non-generative Python/NumPy/GLSL-port scripts and to baseline's pre-existing `media/havel.png` and optional
  Film Lab features, which are disclosed and unused in renders.

## Audit domain 13 — Android packaging, offline guarantees, licences and test coverage

Android build and sandboxing (verified from `android/build.sh`, `AndroidManifest.xml` and `MainActivity.java`):

- `android/build.sh` copies **only** `index.html`, `assets/`, `field/`, `media/`, `licenses/` and `CREDITS.md`
  into `www/` inside the APK — `cinematic/`, `tools/`, `docs/`, `film_lab/` and `README.md` are **never**
  packaged into Android.
- Build chain: `aapt2` (platform android-35, build-tools 35.0.1, `-0 webm -0 ttf` uncompressed asset types),
  `ECJ` (`-1.8`) or `javac -source 8 -target 8` against `android.jar` only (no androidx dependency — custom
  asset interception), `d8 --min-api 28`, `zipalign -P 16 -f 4`, `apksigner` (v1+ signing with local PKCS12
  debug keystore default at `~/.android/iron-front-debug.p12` or caller-provided `IRON_KEYSTORE`), then
  `apksigner verify --verbose --print-certs` and `zipalign -c`.
- Manifest (`android/AndroidManifest.xml`): `package="io.github.pdurney93.ironfront"`, `versionCode="20"`,
  `versionName="20.0"`, `minSdkVersion="28"` (Android 9), `targetSdkVersion="35"`, requires GLES 3.0
  (`0x00030000`), **`usesCleartextTraffic="false"`, `allowBackup="false"`**, and **zero `<uses-permission>`
  declarations — no `INTERNET` permission at all**. OS-level guarantee that the app cannot make network
  connections. `README` Android section states this and it is verified by manifest inspection.
- WebView configuration (`MainActivity.java:25–26`, `160–200`):
  - Loaded from `https://appassets.androidplatform.net/` (`HOME`) via custom `LocalClient.shouldInterceptRequest`
    (not `file://`), giving a secure context for ES modules, WebCodecs, `crypto` and `DecompressionStream`.
  - Request guard rejects non-HTTPS, wrong host, non-GET, missing leading `/`, `..`, `\` or `//` (path
    traversal and protocol escape blocked); correct MIME types (`text/javascript` for `.js`, `text/css`,
    `text/html`, `font/ttf`, image and video MIME types; `.bin` served as `application/octet-stream`).
  - `setJavaScriptEnabled(true)`, `setDomStorageEnabled(true)`, `setAllowFileAccess(false)`,
    `setAllowContentAccess(false)`, `shouldOverrideUrlLoading` blocks navigation away from exact `HOME`.
  - `@JavascriptInterface FilmSave` (`filmSave` object): bounded MP4 stream writer (`begin` length 16 B–128 MB,
    `write` base64 chunks ≤ 262,144 chars, `data.length <= remaining`, checks `ftyp` box signature on first
    12 bytes, writes temp file in `getCacheDir()`, `save()` opens `ACTION_CREATE_DOCUMENT` SAF picker and
    copies stream to `content://` URI on a background thread, cleans up on cancel/failure). Exposes **no**
    arbitrary file paths, file reads, URLs, API keys or network to JS. Early audit inspection briefly flagged
    a duplicate `stream.write(data)` — this was verified false: an overlapping `sed` range (`1,60` and
    `60,130`) printed line 60 twice; `nl` confirms `stream.write(data)` occurs once at line 60. No defect here.

Licence inventory and compliance:

| Component / asset | Licence | Attribution & notices verified | Offline licence file |
|---|---|---|---|
| Three.js r180 | MIT | `CREDITS.md`, bundled notices | `licenses/Three.txt` |
| React, React Router | MIT | `CREDITS.md`, bundled notices | `licenses/React.txt`, `React-Router.txt` |
| Lucide | ISC (per licence file) | `CREDITS.md`, `licenses/Lucide.txt` | `licenses/Lucide.txt` |
| Mediabunny 1.66.8 | **MPL-2.0** (header of `Mediabunny-LICENSE.txt` verified — weak file-level copyleft; unmodified library shipped in bundle) | `licenses/Mediabunny-LICENSE.txt` | `licenses/Mediabunny-LICENSE.txt` (16,726 B, MPL-2.0 text) |
| mp4-muxer 5.2.2 | MIT | `CREDITS.md` Film Lab section | `licenses/mp4-muxer.txt` |
| Anton, Noto Sans Condensed | SIL OFL | `CREDITS.md` | `licenses/Anton.txt`, `NotoSans.txt` |
| FSRCNN_x2.pb (desktop `film_lab/` only, not in APK) | Apache 2.0 | `CREDITS.md` | `licenses/FSRCNN.txt` |
| Four imported tank `.bin` models — Joanthan To (`Toshueyi`), via Objaverse GLBs | **CC BY 4.0** | `CREDITS.md` full links, modification list and CC BY 4.0 notice; in-app manual "Model credits" modal (bundle ~byte 2,023,714) names author, `sketchfab.com/Toshueyi`, CC BY 4.0, adaptation notice and licence URL. `CREDITS.md` copied into APK. | Link + attribution in `CREDITS.md`; **added** official legal text `licenses/CC-BY-4.0.txt` (18,657 B) for offline availability (enters APK `licenses/` via `build.sh`) |
| Poly Haven meshes (`grove.bin`) and diffuse/normal/ARM textures + kloofendal sky | CC0 1.0 | `CREDITS.md` names each asset and artist; Phase 2 adds `cinematic/assets/PROVENANCE.json` (38 entries, all SHA-256 verified against files on disk, including 24 derived `_1k` normal/ARM maps with source hash and Lanczos operation recorded) | Public domain / CC0 dedication link |

Recommended minor compliance hygiene (Phase 3+, not blocking): `licenses/Mediabunny-LICENSE.txt` begins
with MPL-2.0 — keep unmodified and retain notice (already satisfied); consider noting MPL-2.0 explicitly in
`CREDITS.md` library paragraph rather than grouping it silently with MIT libraries (Phase 2 additive credits
section notes it). Because Phase 2 adds `licenses/CC-BY-4.0.txt` into `licenses/` and edits `CREDITS.md`, expected APK payload
changes are **one added file (`licenses/CC-BY-4.0.txt`) and one modified text file (`CREDITS.md`)** with zero
`cinematic/` entries (since `build.sh` packages only `licenses/` and `CREDITS.md` from Phase 2 additions).
APK rebuild and zip-entry hash comparison against `/tmp/apk_verify/baseline_v20.apk` were **not run before
pause** and remain to be verified on resume.

Test suite coverage and gaps (`tests/`):

- `tests/smoke.py`: field manual and credits modal presence, WEGO order plotting and execution on a mission,
  sequential turn execution, `unitVisuals` count match, scale checks (`check_landscape`, lines 110–207:
  procedural rig profiles within 0.001 m, imported hull bbox and muzzle local checks, equal wheel `y/z`
  scale, bridges and route clearance tested for hull rectangles including `[5.92, 3.29]` skirts width across
  10 sub-segments per bridge span). **Gaps**: imported world-space gun-forward datum blind spot (domain 5);
  no infantry metric height envelope check; tests patch bundle source via HTTP route (`manual_clock`) so
  they test `start-local.py` HTTP serving, not `file://` or the APK virtual HTTPS origin directly.
- `tests/replay.py` (`EGL_PLATFORM=surfaceless` selects Mesa EGL flags `--ignore-gpu-blocklist
  --use-gl=angle --use-angle=gl-egl --disable-software-rasterizer`; default flags use
  `--enable-unsafe-swiftshader`): replays 2 turns, checks firing distances, model scale, arrival before
  firing, increasing simulation time, hidden fire, repeatable camera and rig poses, infantry reactions and
  planted feet, smoke/debris after reverse seek, repeatable audio, touch seeking and unchanged combat state,
  plus skirmish save migration and terrain/range rules. Optional `--mp4` captures 1280×576 24 fps review
  clip via WebCodecs/FFmpeg.
- `tests/touch.py` (`--enable-unsafe-swiftshader`, mobile viewport/touch emulation) and `tests/film_ui.py`:
  touch controls, saves, turn execution; README notes `tests/touch.py` serves files from the APK to Chromium
  with touch emulation (APK-serving harness exercises the exact packaged payload over HTTP).
- `tests/test_film_lab.py`: unittest suite for Film Lab capability detection, video probing, FSRCNN offline
  mode (skipped when OpenCV contrib missing) and video-to-video provider payloads.
- Coverage gaps for realism phases: no automated test checks screen-space motion speed in m/s or °/s during
  review; no pixel-level determinism test across two separate browser launches (`README` explicitly states
  pixel output varies with graphics settings and hardware — poses and state are what is deterministic);
  no test verifies imported `showArmour` LOD stays on `full` models in cinematic review; no physical Android
  handset GPU frame-time or thermal test in CI.

## 14. Root-cause synthesis: why v20 reads as a tabletop miniature and how each cause is addressed

Ranked by measured impact on close-up cinematic perception:

| Rank | Cause (verified) | Mechanism and measured numbers | Phase 2 offline experiment treatment (no game code change) | Game-side fix priority (Phases 3+) |
|---:|---|---|---|---|
| 1 | Proxy armour shown at most review camera distances | `showArmour` `distSq < 16` scene units² = 66.7 m cut-off; measured `detail0=false` for Sherman & Panzer IV at `camDistSq` 84.9 / 165.3 | Render imported `detail.full` meshes unconditionally (exact pivots, baked AO/patina, full camo & stencils) | P0 — drive LOD from **projected screen size** (mesh pixel height / solid angle) and review intent, not world camera distance alone; disable or shorten proxy cut-off in directed review |
| 2 | Review time compression | `sampleFilm` `k=0.86` mapping compresses motion; M8 ~82 m/s, M10 ~68.6 m/s, turret 329°/s in step clock | PCHIP step-clock remap giving ~4.5–7 m/s road speed and ~10–14°/s turret traverse; exact `r` inverse via `sampleFilm` so native poses/effects stay exact | P1 — decouple shot duration from event step timestamps; compute review trajectories at physical speed caps (m/s, m/s², °/s) with interpolation splines rather than linear point-to-point hex jumps |
| 3 | Planning-scale icons vs ground scale | `metre/worldMetre = 4.1667`; planning `scale=1` enlarges pieces 4.17× vs true review scale (`fieldScale=0.24`) | Export in review mode (`fieldScale=0.24`) where vehicles are already 1:1 true scale with terrain & bridge (measured 6.274 m Sherman hull on 35.22 m hex landscape) | Keep planning enlargement as explicit UX convention; show true-scale silhouette toggle for hull-down/clearance preview; label hex size (35.2 m spacing) in field manual |
| 4 | Heavy post-processing haze, desaturation and tilt-shift DOF | Directed `lens` DOF from 12% focus error up to ~6.35 px radius at 720p; `finish` 24% desaturation, black lift 0.038, 29% vignette after OutputPass; fog starts at `0.76*dist` | Cycles physical camera DOF (only shots 1, 3, 4; f/2.8–5.6 on real metric focus distances); AgX colour management without black lift or 24% desaturation; physically blended haze/mist starting beyond near field (start 70 m, depth 900 m) | P1 — in cinema review move `finish` grade before `OutputPass` (or remove post-tonemap black lift/desaturation), reduce directed DOF coefficient or compute CoC from real focal length/aperture, set `fog.near >= 1.05*dist` in review |
| 5 | Lighting contrast & shadow texel density | Overcast sun elevation ~34°, intensity `2.15*1.21`, hemisphere `1.68*0.81`, fill `0.49`, env `0.5`; shadow radius tied to `dist` (`0.83*dist` scene units) giving up to ~0.8 m texels at wide review | HDRI `kloofendal_overcast_puresky` environment sky lighting + soft broad sun (32° angle) for subtle form, Cycles BVH ray-traced shadows with true geometric penumbra, baked `patina` cavity AO multiplied into armour albedo | P1 — tighten shadow ortho radius to view frustum slice intersecting battlefield rather than `dist*0.83`; keep `radius` in scene units bounded by frustum ground footprint; soften overcast sun angle/intensity ratio |
| 6 | Static tracks & non-articulated ground detail | Track shoes baked in `full[0]`; dynamic `undergrowth` shrinks beyond 37.3 m and tracks `cameraPosition` in vertex shader | Wheel rotation from replay, recoil slide motion, muzzle smoke/dust, track dust plumes, rut/wet mud ground shading; static dynamic-undergrowth window removed in favour of upward-normal sward cards | P2 — for hero close models, split track links into looping instanced track-chain geometry driven by distance travelled (`phase = distance / pitch`), or animate UV offset along track band for far LOD |
| 7 | Hex-level cover vs 3D visual cover | Trees/hedges/fences do not block fire individually | Cameras and shot plan adapted to actual recorded sightlines and target events (never claim foliage concealed a shot from ballistics when hex LOS allowed it); disclose hex cover in shot metadata | P2/P3 (Phase 7 design decision) — optional explicit sub-hex cover/LOS overlay preview explaining why a shot penetrated visual foliage (hex cover value shown on impact marker) |

## 15. Retain / refactor / replace matrix and §16 engine comparison

### 15.1 Subsystem disposition (recommended for Phases 3–9 on current platform)

| Subsystem | Decision | Rationale and concrete boundary |
|---|---|---|
| WEGO hex simulation, combat resolution, AI orders, seeded Mulberry32 RNG, state schema (`version: 1`) | **Retain** (extract into standalone ES module with tests) | Deterministic, replayable, `rngState` serialised and verified, small (~150–250 KB of logic inside bundle), zero runtime deps. Extract from minified bundle into `src/sim/` by behaviour-preserving de-minification + golden replay test vectors (state SHA-256 across N turns on all 6 missions) |
| `localStorage` save format and campaign unlocks | **Retain** with versioned migrations | Works offline in browser and Android WebView; add explicit schema version + migration table and keep v1 load regression tests |
| `field/director.js` review clock model | **Refactor** (keep `sampleFilm` pure function interface, replace time base) | Keep pure-function film sampling and determinism, but separate `stepClock` from `reviewClock` explicitly in shot objects (name them `stepStart/stepEnd/stepActive` instead of overloading `start/end`) and cap motion speeds physically |
| `field/armour.js` imported rigs and `armourWorkshop` shader | **Retain geometry & shader formula**; refactor LOD and datum code | Toshueyi assets are good CC BY 4.0 meshes; fix `rear` datum to `body.geometry.boundingBox.min.z` (or `full0` rear bbox in pivot space) and test world-space gun-forward; replace `distSq < 16` gate with screen-space projected size LOD |
| `field/equipment.js`, `field/renderer.js` procedural base rigs & vegetation | **Refactor** incrementally (mesh quality / normals / sward card density) | Procedural M10/M8 are serviceable at mid-distance (M10 measured 5.97 m exact); focus on normal smoothing, material response, and foliage LOD management rather than replacing every mesh |
| `field/optics.js` `lens`/`finish` post passes | **Refactor** (re-order around OutputPass; physical CoC) | Keep spatially deterministic design and NaN guard, remove post-tonemap black lift/desaturation in directed review, compute CoC from real focal length and f-number, tighten directed blur coefficient |
| `field/filmFX.js` emitters & `plume.webp` atlas | **Retain** (tune blending/contrast only) | Deterministic stateless particles are replay-correct and visually effective (baseline fireball at `r=4.72` is already strong); retain exact cue → particle mapping so WebGL review and offline renders describe the same events |
| `field/foley.js` WebAudio foley | **Retain** | Deterministic local synthesis, no asset downloads; keep event cue list shared with offline audio renderer |
| `field/filmLab.js`, `filmCapture.js`, mp4-muxer | **Retain** local WebCodecs path; **isolate** AI/Wan features as optional plugins | Local MP4 export is free/offline/MIT muxer; keep Wan/HTTP restyling strictly opt-in and excluded from Android and from any realism benchmark |
| `assets/index-CsqUHKYJ.js` monolithic prebuilt bundle | **Replace build pipeline** (not necessarily game engine) over Phases 3-A → 3-B | Recover source modules (`src/engine/`, `src/ui/`, `src/scene/`) with `package.json`, lockfile, Vite build producing deterministic hashed bundle; keep `manual_clock` hook via explicit `window.__IFC_APP__` export instead of string replacement of `this.loop.start(),` |
| Android WebView wrapper (`MainActivity.java` + `build.sh`) | **Retain** | Zero permissions, hardened asset origin and bounded `FilmSave` bridge, tiny Java surface (~240 lines), reproducible SDK 35 build; only extend bridge if new export formats needed |

### 15.2 §16 engine comparison: Godot 4 vs Unity 6 vs Unreal Engine 5 vs retaining custom Three.js (WebGL2)

Criteria weighted for **this project's explicit constraints**: deterministic WEGO simulation, zero mandatory
subscriptions/API credits, full offline runtime, Android compatibility on mid-range devices, preservation of
existing investment, and incremental deliverability rather than big-bang rewrite.

| Criterion | Retain custom Three.js r180 (WebGL2) + ES modules | Godot 4.x (Mobile renderer) | Unity 6 (URP) | Unreal Engine 5.x |
|---|---|---|---|---|
| Licence and recurring cost | MIT Three.js; project code owned by user; zero royalties, zero seat fees, zero AI credits required | MIT engine; zero royalties, zero seat fees | Proprietary Unity Terms (Runtime Fee cancelled in 2024 but pricing/seat policy subject to vendor change); Personal free below revenue threshold, Pro seats for commercial thresholds | Unreal Engine EULA: free to use, 5% royalty on gross revenue above threshold for non-custom-licence games (custom royalty-free terms possible via Epic agreement); source access included |
| Offline runtime and build | Runs offline from local static files or `file://` launcher; Android APK needs zero network permission (already proven in v20 manifest) | Fully offline runtime and editor; export templates downloaded once | Editor requires periodic online licence activation for Personal/Pro workflows (offline grace period only); offline runtime once built | Editor and builds run offline once installed; large binary/toolchain footprint (tens of GB) |
| Android platform fit | Android System WebView + WebGL2. Already working on API 28+, landscape, touch, local saves, no permissions. Fragmentation of WebView GPU drivers is the main risk (software WebGL fallback risk on weak GPUs; v20 already has Performance tier) | Native GLES3 / Vulkan Mobile export to APK/AAB. Predictable native GPU performance vs WebView; adds native binary size (~30–80 MB+ per ABI) and Play 16 KB page-size ABI packaging considerations | Mature Android export (IL2CPP/Mono), good mid-range GPU performance with URP tuning; larger native APK/AAB and more build tooling (`sdkmanager`, Gradle/NDK) | Native Android shipping possible but heavy: high baseline RAM/GPU demand (Nanite/Lumen typically disabled or restricted on mobile), large APK/pak sizes (hundreds of MB–GB) — poor fit for low-end tablets |
| Deterministic WEGO simulation | Proven in v20 (Mulberry32 `uint32` `Math.imul`, `rngState` serialised; two-pass SHA-256 identical). JS `Number` float ops are IEEE-754 double with deterministic `Math.imul` for integers — deterministic across JS engines if transcendentals avoided or tabulated | GDScript float is 64-bit double; integer PRNG (`RandomNumberGenerator` PCG32 or custom Mulberry32 in C#/GDExtension) deterministic if authored statelessly. Must disable engine physics (`RigidBody`) for tactical units and drive positions analytically — straightforward for WEGO | C# `double` deterministic for `+ - * /` and integer ops under .NET (avoid `System.Math` transcendental differences via own approximations); `System.Random` differs across runtimes — use custom Mulberry32/xorshift. Disable PhysX for unit motion | C++ IEEE-754 double math deterministic for basic ops on same architecture/compiler flags; cross-platform float determinism requires care (`-ffp-contract=off` etc.); Chaos physics unsuitable for authoritative WEGO without custom lockstep abstraction |
| Compatibility with current combat, AI, hex map, saves and replay logs | Direct reuse (~100% of rules/AI/save logic retained once extracted from bundle) | Rewrite simulation, hex map, AI, order plotting and save serialisation in GDScript or C# (C# cleaner for porting JS logic line-by-line); JSON save migration layer needed to read `version: 1` saves | Rewrite simulation in C#; porting logic from readable ES modules to C# classes is mechanical once source recovered; JSON save importer for v1 format required | Full C++ rewrite of rules/AI/save systems; Blueprints unsuitable for deep hex AI/simulation maintainability; highest porting and testing burden |
| Visual ceiling for cinematic realism | WebGL2 forward/PBR with shadow maps, custom GLSL materials, SSAO/post: strong stylised realism, capped vs offline ray tracing or AAA deferred engines; can exceed current v20 substantially via better LOD, lighting, PBR and materials without engine change | Forward+ / Mobile clustered lighting, SDFGI/SSAO/SSIL (Mobile tier limited), physical sky, compositor effects; good mid-tier realism on desktop, constrained by Mobile renderer on Android | URP (mobile-compatible) or HDRP (desktop/console only — HDRP is heavy and not recommended for low-end Android): URP offers PBR, SSAO, post volume, decals; HDRP gives high-end lighting but breaks single-codebase mobile simplicity | Highest native real-time ceiling (Nanite, Lumen, virtual shadow maps, volumetrics) on high-end PC/console, but the features driving photorealism are precisely the ones disabled or heavily cut down on Android — causing PC/Android visual divergence |
| Offline cinematic rendering (§19) | Three.js WebGL canvas capture (current Film Lab) or external offline Blender/Cycles reconstruction (Phase 2 proven path, decoupled from runtime) | Built-in Movie Maker mode (offline non-realtime frame stepping to PNG/AVI/MP4 via FFmpeg) — solid built-in deterministic offline capture | Unity Recorder / offline frame-stepping (time.captureFramerate) to PNG → FFmpeg; Editor licensing required to render | Sequencer + Movie Render Queue (MRQ) with offline anti-aliasing, temporal/spatial sub-sampling and path-tracer plugin — best native cinematic pipeline, at cost of huge engine footprint |
| Migration effort and risk from v20 | **Low–medium**: recover source build for bundle, keep sim & saves, incrementally refactor renderer modules. Months of risk concentrated in de-minifying bundle integration, not rewriting game | **High**: full rewrite of sim + UI (React menu/HUD replaced by Godot Control nodes or embedded web UI) + new Android packaging; 6–12+ person-months to reach feature parity with 6 missions, campaign meta, touch UI, saves and Film Lab | **High**: full C# sim/UI rewrite and asset re-authoring (`field/*.js` procedural geometry builders must be ported to C# `Mesh` builders or exported once as glTF); Unity asset/licence setup | **Very high**: C++ sim rewrite, Blueprint/UI replacement (UMG), Nanite mesh conversion of procedural builders, large mobile optimisation programme |
| Best use case where it genuinely wins | Incremental realism and tactical depth on the existing v20 codebase with zero recurring cost and guaranteed Android continuity | Team wants open-source native engine, built-in offline Movie Maker and cleaner engine APIs and accepts a full port over many months | Studio already licensed into Unity ecosystem with C# tooling and console/desktop targets, accepting licence dependence | Team has funded PC/console art pipeline and treats Android as a separate reduced-spec build or drops low-end Android |

### 15.3 Engine verdict

**Recommendation: retain the custom Three.js r180 / WebGL2 platform through Phases 3–9**, while replacing
the *build and source architecture* around it (recover source modules, Vite build, explicit engine API,
modular renderer). The decisive facts are measured, not aesthetic preference:

- The simulation, AI, saves, replay log and Android wrapper are already deterministic, offline and working
  on Android with zero permissions; the visual gap identified in the audit is dominated by LOD policy,
  camera/shader/post constants and track articulation — **none of which require changing game engines**.
- Every engine's headline photorealism features (Unreal Lumen/Nanite, Unity HDRP, Godot Forward+ GI) are
  either unavailable or heavily restricted on mid-range Android — the exact platform the user wants to
  protect. Migrating engines buys PC-only visual ceilings at the price of a full simulation/UI/save rewrite
  and a split mobile experience.
- Offline photorealistic cinematics are already separable from the real-time engine: Phase 2 demonstrates
  exporting deterministic replay state and rendering it in Blender/Cycles with zero impact on APK payload
  or runtime subscriptions. That pipeline remains valid regardless of future engine choices.

**Conditions that would justify revisiting engine choice**: (a) a hard product requirement for console
distribution where native PS5/Xbox binaries are mandatory and Android is dropped; or (b) a requirement for
large-scale continuous rigid-body physics and fully dynamic voxel/CSG building destruction as *authoritative
simulation* (not cosmetic) that makes maintaining a custom deterministic JS physics core costlier than
porting to a native engine with deterministic physics settings (Godot 4 with custom deterministic
integration, or a custom native core compiled to both WASM and Android native via NDK). A **native C++/Rust
deterministic simulation core compiled to WebAssembly for WebView and to native for future ports** is a
lower-risk middle path if Phase 7+ physics complexity ever exceeds maintainable JS — evaluated on its own
benchmarks before any commitment.
