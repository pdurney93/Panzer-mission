# Phases 3–9 prioritised roadmap — realism and tactical simulation

This document groups engineering tasks by implementation order. Use the original programme
milestones below for progress reporting. The sections that follow use a different numbering scheme.

| Programme phase | Evidence in v21 | Still open |
|---|---|---|
| 3 · Assets and test scenario | Four imported vehicle types, improved M10 fittings, projected-size detail | Articulated tracks, detailed remaining vehicles, 2 km encounter with four Panthers and six Shermans |
| 4 · Continuous ground | Shared ground, deck heights and building footprints for sight | Sub-hex movement, windows and destructible cover |
| 5 · WEGO and awareness | Optional personal sightings and delayed reports on both sides | Confidence, command links and timed order queues |
| 6 · Damage | Existing facing, penetration, suppression and immobilisation | Crew and component casualties |
| 7 · Replay | 24/30 fps export, automatic camera selection, short firing test | Full-length film and quality review |
| 8 · Desktop and Android | Offline browser and APK, emulated touch checks | Physical phone testing and desktop GPU measurements |
| 9 · Campaign | Existing linked missions and surviving units | Recovery, logistics and persistent damage |

Priority key: **P0** = correctness / test integrity blocking further work; **P1** = highest visual and
physical-credibility return per engineering cost; **P2** = significant fidelity expansion after P0/P1 gates;
**P3** = high-cost deep simulation requiring explicit rules approval.

---

## Phase 3 — Source recovery, build reproducibility and replay benchmark harness (P0 foundation + §18 benchmark)

### Goal

Eliminate the prebuilt-bundle integration hazard and establish a repeatable, hardware-measured performance
and visual benchmark before touching gameplay rules or rendering architecture.

### Work items

1. **P0-A · Recover a buildable ES source tree (`src/`) with deterministic build**:
   - De-minify `assets/index-CsqUHKYJ.js` into owned modules (`src/engine/`, `src/scene/`, `src/ui/`, `src/audio/`),
     resolving the 10 `../field/*.js` imports cleanly and eliminating hidden symbol coupling between bundle
     internals and `field/` modules. Add `package.json`, committed lockfile (`npm ci` reproducible offline
     from a cached npm tarball mirror), `vite.config.js` and source maps for development builds.
   - **Preserve simulation semantics bit-for-bit**: no identifier logic edits during extraction. Gate every
     extraction commit on the golden replay test below (`state` and `steps` SHA-256 unchanged from v20
     baseline for identical seed and order plan).
   - Replace the fragile `manual_clock` string replacement of `"this.loop.start(),"` (`tests/smoke.py:28–34`)
     with an explicit build-time/runtime debug flag (e.g. `window.__IFC_MANUAL_CLOCK__` checked before
     starting the animation loop, and `window.__IFC_APP__` handle exported directly). Keep old route hook
     working during transition.
2. **P0-B · Lock determinism in CI and cross-machine test vectors**:
   - Golden replay vectors: for each of the six scenarios (`havel-gate`, `elbe-crossing`, `spree-heights`,
     `seelow-counterstroke`, `spremberg-relief`, `teltow-stand`), fixed seed + fixed order plan executed for
     1, 2 and 3 rounds → record `{stateSha256, eventsSha256, finalRngState}`.
   - Verify on: V8 (desktop Chromium), JSC/WebKit or Gecko if available, and Android System WebView (physical
     device). Mulberry32 (`uint32` + `Math.imul`) is integer-exact; audit any floating-point transcendental
     calls (`Math.sin`, `Math.cos`, `Math.atan2`, `Math.hypot`, `Math.pow`) in authoritative combat resolution
     — JS specifies implementation-approximated results for some transcendental functions, which can differ
     by 1 ULP across engines. Replace authoritative sim trig with deterministic lookup/polynomial or integer
     fixed-point geometry (presentation-only trig may stay `Math.*`).
3. **P0-C · Fix scale registration tests (blind spots found in Phase 1)**:
   - The v21 aligned measurement confirms the imported Panzer IV already reaches 7.02 m.
     Preserve this geometry and the intact, forward-facing test pose.
   - Extend `tests/smoke.py` `check_landscape` with composed world/local chain assertions using
     `Object3D.updateMatrixWorld` and local-to-world matrices: project `body` mesh vertices and `muzzle`
     world position along horizontal bore direction and assert `abs(gunForwardMeasured - profile[2]) <=
     0.005 m` for all imported profiles (sherman, panzer4, pershing, panther). Add infantry metric height
     check (target soldier standing height ~1.75–1.80 m apparent ground metres in review scale).
   - Update `SCALE.md` with measured post-fix envelopes.
4. **P0-D · §18 hardware benchmark harness (remaining deliverable — not done in Phase 1/2)**:
   - Automated benchmark runner (`tools/benchmark/run_replay_benchmark.py` + browser harness) that replays
     fixed Havel Gate turns 1–3 in both planning and directed review at fixed camera paths, recording per-
     frame CPU (`performance.now()` around update and render submission), GPU frame time via
     `EXT_disjoint_timer_query_webgl2` where available (with disjoint handling and fallback disclosure),
     draw calls / triangles from `renderer.info.render`, texture/geometry memory counters, JS heap
     (`performance.memory` / `measureUserAgentSpecificMemory` where exposed), shader compile stalls and
     long-task count (`PerformanceObserver` `longtask`).
   - Run matrix on **real hardware**: desktop discrete GPU (e.g. GTX 1050 / GTX 1660 class), desktop integrated
     GPU (Intel UHD/Iris), and **at least two physical Android handsets** (a mid-range Adreno 610/612 or
     Mali-G52 device and a higher-tier Adreno 730/Mali-G710 device) running the built APK natively (not HTTP
     harness alone) at Performance and High tiers.
   - Outputs: JSON + Markdown report with 1% / 5% low and median frame times (ms and fps), 95th-percentile
     update vs GPU split, peak RSS/native heap MB, APK cold-start time to interactive planning, review scrub
     latency (seek `r` to rendered frame ms), save/load latency, 30-minute thermal soak on Android (frame
     time drift after 10/20/30 min and battery/thermal throttle notes). Publish hardware model, SoC, RAM,
     Android version, WebView version, driver string and power/battery state for every run — **never report
     software-WebGL container frame rates as hardware GPU performance**.

### Acceptance gates for Phase 3

- All v20 unmodified logic passes golden state/event SHA-256 vectors on all 6 missions after source extraction.
- `tests/smoke.py` (with updated unweakened — only strengthened — world-space imported gun-forward check),
  `tests/replay.py` (`EGL_PLATFORM=surfaceless`), `tests/touch.py` and `tests/test_film_lab.py` pass without
  weakening assertions.
- Verified Panzer IV gun-forward within `±0.02 m` of `7.02 m` on imported rig; `SCALE.md` reconciled.
- §18 benchmark report populated from named physical hardware devices with reproducible scripts.

---

## Phase 4 — Rendering and lighting pipeline modernisation within WebGL2 (P1 visual foundation)

### Goal

Remove the toy-like post/lighting artefacts identified in Audit domain 6 while staying inside WebGL2 on Android
WebView. **No simulation or combat rule changes.**

### Work items (in dependency order)

1. **P1-1 · Post chain order and film grade fix (`field/optics.js`)**:
   - Move colour grade (`film` contrast, split toning, desaturation) **before** `OutputPass` (scene-linear
     HDR space) or remove post-tonemap black lift (`0.038 + 0.942*c`) and desaturation (`0.76` mix) in directed
     review. Keep the spatial-only hash noise property (deterministic under reverse seek) and NaN/Inf guard.
   - Reduce directed cinema `lens` DOF: compute circle of confusion from physical pinhole optics
     (`CoC_px = |1 - focus/z| * (f_mm / fstop) * (f_mm / (focus_mm - f_mm)) * (size.y / sensor_h_mm)` or a
     bounded approximation with explicit `aperture` parameter per shot) and cap pixel radius (`<= 3 px` at
     720p for midground, wider only for intentional foreground bokeh); raise blur onset from `0.12` to
     physically derived threshold so midground hull details stay sharp.
2. **P1-2 · Overcast and clear lighting separation**:
   - Under `overcast` in review, reduce directional sun-to-sky ratio: sun intensity down ~35–45%, sun angular
     softness up (larger PCF/VSM radius or multi-sample shadow jitter with deterministic spatial kernel, not
     temporal noise), hemisphere/sky intensity up and sky ambient colour neutral-cool (`0xcdd8e6` instead of
     strong blue tint `0xb8d4f4` at high weight); keep `clear` days crisp with higher sun contrast.
   - Make fog start **beyond** camera focus plane in close review: `fog.near = max(dist * 1.15, min_near)` and
     `fog.far = fog.near + span` where `span` scales with visibility range — removes foreground milky wash on
     tanks closer than camera target while preserving distant aerial perspective.
3. **P1-3 · Shadow density and stability**:
   - Fit shadow ortho bounds to the intersection of camera view frustum and battlefield ground bounds rather
     than `max(2.7, min(35, dist * 0.83))` scene units. Snap shadow camera texel positions to shadow-map texel
     grid in light space to eliminate shadow shimmer during tracking shots.
   - Prefer PCF (`PCFSoftShadowMap` tuned with texel-size radius) or Poisson/Vogel deterministic 16-tap PCF
     with per-pixel spatial rotation (hash of `gl_FragCoord` only — keeps seek determinism).
4. **P1-4 · Detail LOD driven by screen-space size, not world distance (`field/armour.js`)**:
   - Replace `distSq < 16` with projected pixel radius of `rig.detail.radius`: enable imported `detail.full`
     whenever projected hull length exceeds a threshold (e.g. `> 70 px` on 720p — covers telephoto observation
     at 200+ m with a 240 mm lens) and keep `proxy` only for genuinely tiny screen projections. Hysteresis band
     (e.g. switch to full at `> 80 px`, back to proxy at `< 65 px`) to avoid LOD popping during zoom.
   - Keep deterministic hysteresis state keyed by unit id in view state and reset on review seek (`seek`
     recomputes directly from projected size without hysteresis memory, so backward seek is exact).
   - If GPU budget is tight at large telephoto draw calls, reduce shadow pass cost by drawing distant LODs as
     `castShadow` with simplified proxy caster mesh (custom depth material or invisible shadow-proxy) while
     rendering full imported hull to camera.
5. **P1-5 · Terrain micro-relief and contact grounding**:
   - Strengthen road shoulder blending and wheel rut depression using existing rut mask (`road_mask` B
     channel) in terrain vertex/fragment shader (small vertex normal perturbation + wet roughness/specular
     variation) without changing travel/suspension height inputs used by physics.
   - Add screen-space ambient occlusion (SSAO/GTAO-lite with deterministic spatial rotation, Half-res +
     bilateral upsample) on High tier to ground hulls, wheels and walls; keep Performance tier SSAO off.

### Acceptance gates for Phase 4

- Determinism preserved: `tests/replay.py` seek-repeatability checks pass including reverse seeks across LOD
  boundaries; combat state SHA-256 unchanged from Phase 3 vectors.
- Pixel-repeatability test for review at fixed `filmClock` (same browser launch, two renders of same `r` →
  pixel-identical readback) passes on both High and Performance tiers.
- Measured GPU frame-time budget on §18 benchmark devices: High tier desktop median frame time does not regress
  more than 15% from v20 High baseline at 1280×720; Android Performance tier median frame time ≤ 33 ms on
  mid-range reference handset and no new long tasks > 100 ms during scrubbing.

---

## Phase 5 — Vehicle and track motion fidelity, suspension and crew/infantry presentation (P1–P2)

### Goal

Make close-range vehicles move like multi-ton machines rather than sliding models, without altering WEGO
outcomes or replay logs.

### Work items

1. **P1 · Physical review-time motion profiles**:
   - Replace compressed linear point-to-point segment interpolation in review with time-parameterised motion
     splines derived from recorded path geometry and timestamps: compute per-unit cumulative arc length along
     recorded path; map review time through monotone cubic Hermite (Fritsch–Carlson PCHIP, same algorithm
     proven in Phase 2 `time_mapping.py`) with speed caps in **metres per real review second** (e.g. Sherman
     road march ~6–9 m/s review-scaled so a 35 m hex takes ~4–5 s screen time, wheel angular velocity
     `omega = v / wheelRadius` consistent with ground contact — no skidding wheels).
   - Explicitly record both `stepTime` (authoritative simulation step seconds, used by effects/ballistics/death
     cues) and `reviewTime` in replay clip metadata with named fields — eliminate the dual-clock naming
     ambiguity found in `field/director.js` (`start`, `active`, `end` being step clock while `at`, `length`
     are director clock). Migrate `sampleFilm` to explicit `{at, length, stepStart, stepActive, stepEnd}`.
   - Turret traverse rate cap in review (e.g. 18–28°/s screen traverse for hydraulic Shermans, 12–18°/s for
     manual traverse vehicles, class-specific table) with ease-in/ease-out, starting early enough within the
     shot window to finish before `muzzleAt` (`arrival before firing` rule preserved — update
     `tests/replay.py` to assert traverse completion with physical angle tolerance rather than only time order).
2. **P1 · Articulated track loops on hero close models**:
   - Build track-chain geometry for imported Sherman, Panzer IV, Pershing, Panther (and procedural M10/M8):
     links instanced along a closed sprocket/idler/road-wheel spline path in side-skirt silhouette (sprocket
     radius and idler radius measured from rig wheels, track pitch measured from existing track shoe width,
     ~80–90 links per side depending on model). Drive link arc-length phase from integrated wheel travel
     (`s_track = wheelRotation * sprocketRadius`) so track translation matches ground speed exactly (no slip
     when hull stationary, reverse rotation on reverse movement).
   - Implement via `InstancedMesh` per track side (2 instanced draws per vehicle, ~90 instances each — tiny
     draw cost) or single merged dynamic buffer updated on CPU for visible close units only (screen-LOD gated
     with screen-size LOD from Phase 4); `proxy` distant rigs keep baked track band. Freeze pose analytically
     from `travelDistance` (pure function of replay state — **no accumulated per-frame integration state**,
     so seeking backwards gives exact link positions).
3. **P2 · Suspension response (visual only, deterministic)**:
   - Analytic suspension pitch/roll damping from path curvature and acceleration derived from recorded path
     (`a = dv/dt` computed by finite difference of the deterministic spline at fixed time offsets — not frame
     history): body pitch kick on gun recoil and braking, roll into turns within `±2.5°`, hull settling after
     stops. Pure function of `(unitId, stepTime)` so scrub/seek reproducible.
4. **P2 · Infantry and crew presentation**:
   - Calibrate soldier standing metric height against `profiles`-independent ground scale (verify ~1.78 m
     apparent ground metres in review at `fieldScale`); add mortar/AT-gun crew equipment variants per archetype
     and muzzle flash on individual infantry small-arms volleys tied to recorded small-arms events only.
   - Upgrade rifle platoon close LOD with articulated knee/elbow bends already present in `stepLeg`, correct
     rifle grip alignment to shoulder/hand pivots and helmet/pack material separation.

### Acceptance gates for Phase 5

- Pure-function seek determinism: random-access seek sequence `[t1, t2, t3, ...]` (including backward jumps)
  produces identical unit matrices, track link phases, suspension angles and turret angles to forward playback
  at same times (`max abs diff < 1e-6` modelling units).
- `tests/replay.py` extended and passing: arrival before firing, traverse completes before discharge with
  physical rate cap bounds, track phase consistent with wheel travel (`dPhase` matches `dDistance/radius` to
  `< 1%`), gun-forward world envelope within tolerance.
- State/event SHA-256 golden vectors unchanged (all changes strictly inside review presentation).

---

## Phase 6 — Terrain interaction, environmental realism and effects coupling (P2)

### Goal

Ground vehicles and effects into the landscape: mud, ruts, water interaction, building proximity and weather —
without breaking hex gameplay.

### Work items

1. **P2 · Persistent track ruts and churned mud (bounded ring-buffer decal system, presentation-only)**:
   - Deterministic function of recorded path samples (baked once when review clip is built, not accumulated
     frame-by-frame): bake wheel/track rut ribbons into a dedicated ground-conforming ribbon mesh (offset
     `0.008 m` above interpolated ground with polygon offset, terrain-projected vertices — Phase 2 lesson:
     do not build raised ribbon geometry that cuts across slopes like rails; conform ribbon vertices to
     bilinear terrain height per vertex with normal matching).
   - Shader blends `brown_mud_02` albedo and normal along ruts with wetness darkening (`roughness` down to
     `0.35` in damp ruts, no chrome mirror coat) and fades over review time or weather rain wash. Pure function
     of review clock `r` → exact after seek.
2. **P2 · Ballistic visual trails and terrain strikes consistent with outcomes**:
   - Keep `field/filmFX.js` emitters authoritative; add sub-second muzzle pressure distortion (subtle refractive
     normal ripple quad `0.15 s` lifetime, disabled on Performance tier), directional dirt kick from impact
     along `approach` vector, and scorch decal placement at recorded miss/ricochet impact ground positions
     (computed via exported `approach` ground intersection — never move or invent impact coordinates).
3. **P2 · River and bridge presentation**:
   - Water normal ripples and flow direction along river channel axis; ford/splash particle sheet at bridge
     approach water crossings only when unit path touches water polygons (height query vs `water` y `0.11` scene
     units). Bridge board normal maps and timber albedo variation (per-board UV atlas randomisation in
     `structures` shader via vertex index hash).
4. **P2 · Weather presentation alignment with simulation `weather`**:
   - Rain (`weather === "rain"`) ground wetness sheen map (puddle mask in low spots via height curvature), rain
     streak particles around camera (spatial-only deterministic positions hashed by grid cell and film clock
     tick so reverse seek reproduces exact drops), overcast sky fog colour harmonisation; snow variant retains
     existing state rules and adds ground cover blend without altering tile costs.

### Acceptance gates for Phase 6

- Reverse seek test verifies ruts, decals, splashes and rain particles restore exact state after scrubbing
  to `r - 5 s` and forward to `r`.
- Performance on §18 mid-range Android device: added decal/rut draw calls ≤ 6 per frame in review; GPU frame
  time median regression ≤ 10% on Performance tier.

---

## Phase 7 — Sub-hex cover, line-of-sight preview and component-level vehicle damage (P2–P3 rules-coupled; requires explicit approval)

### Goal

Resolve the visual-versus-tactical cover mismatch honestly and add component realism **only if the user
explicitly authorises rules changes**. Unlike Phases 3–6, Phase 7 changes combat rules and **will** change
golden state vectors — isolate behind an explicit `rulesModel` version and campaign/difficulty flag.

### Work items

1. **Design decision gate (P3 · opt-in rules model)**: present design doc and playtest data before coding;
   keep `rulesModel = "v20-hex"` as default for old saves and replays. New model `rulesModel = "subhex-cover"`
   versioned separately with its own seed stream offset (never perturb `v20-hex` RNG draw order).
2. **P2 · Cover and line-of-sight transparency first (no rule change version)**:
   - Even without changing rules, display an explicit tactical overlay during planning and on impact in review
     showing **hex-level cover value, spotting modifiers and line-of-fire corridor** so players understand
     why fire passed through or past a tree. This is pure UI information over existing rules — zero RNG impact
     and can be pulled forward ahead of any rules change if desired.
3. **P3 · Sub-hex cover model (if approved)**:
   - Sample deterministic cover footprints from static `sites` (tree trunks/hedgerows/walls/lots) along firing
     line in hex space with probability-mass integration (fixed-point probability weights in basis points,
     integer arithmetic `0..10000` so no float branching in RNG comparisons). Draw from `_u(state)` Mulberry32
     exactly once per combat event with order independent of visual effects.
   - Hull-down / turret-facing cover preview on hex selection; unit movement paths route around blocking
     building lots using existing path data (`buildPathData`) with reserved lanes (Phase 2/AUDIT item 2).
4. **P3 · Facing and component damage (if approved)**:
   - Track facing angle per unit in authoritative state; compute impact angle between incoming `from` bearing
     and hull facing (`front / side / rear` armour thickness multipliers in integer percent), and component
     state flags (`gunDamaged`, `tracksDamaged`, `turretJam`, `engineHit`) as integer enums in `state`.
   - Save schema bump with explicit migration from `version: 1` (old saves get default facing from hex
     orientation and zero damage flags; save round-trip tests on original v20 save fixtures required).

### Acceptance gates for Phase 7

- `rulesModel = "v20-hex"` produces byte-identical `state` SHA-256 to v20 golden vectors (proves new code
  did not alter legacy rules or RNG consumption).
- New model has its own pinned golden vectors (two independent runs, different order plans, seeded repeat
  runs, save/reload continuation mid-turn equal to uninterrupted run — including `rngState` equality).
- Preview UI explains cover/facing modifiers numerically before player commits an order.

---

## Phase 8 — Engine and asset pipeline upgrade within retained Three.js (P1–P2 long-horizon asset quality)

### Goal

Move from procedural kits and adapted `.bin` assets toward measured, physically coherent glTF assets and a
cleaner rendering pipeline — guided by `AUDIT.md` recommendation 1 and Phase 2 lessons.

### Work items

1. **P1 · Standardise asset build pipeline (glTF 2.0 + KTX2/Basis compressed textures)**:
   - Build-time Node pipeline (`tools/assets/`) converting licensed source GLBs + procedural kits into
     measured glTF 2.0 with explicit `pivots` (`body`, `turret`, `gun`, `recoilSlide`, `muzzle`, wheel hubs,
     track loop splines) in metres, normal maps, ORM (occlusion/roughness/metallic) packed channels and
     provenance metadata embedded (`asset.extras.license`, `author`, `sourceUrl`, `modifications`).
   - Keep CC BY 4.0 attribution (`Toshueyi` for adapted models) and modification notice per file; verify
     licences with an automated asset-manifest checker in CI (no unverified or unlicensed binary can enter
     `public/assets`). Evaluate KTX2 UASTC/ETC1S only with baseline textures fallback for WebGL2 devices
     lacking compressed format support (check `renderer.extensions` at load and fall back cleanly on Android).
2. **P2 · Reference-quality hero platoon and village structures**:
   - Measured M4A3(75)W Sherman, Panther, Panzer IV H, M10 and rifle squad matching `SCALE.md` tables to `< 1%`
     length/width/gun-forward and gun elevation limits (front/rear overhang, hull-down sighting height,
     turret ring diameter, barrel OD from reference data cited in `SCALE.md`). Side-profile and top-view
     overlay test rendered headless (project model silhouette to orthographic camera and compare bounding
     extents against reference line drawing landmarks).
   - Village buildings with damaged states linked to explicit game events (`damageState` from `turnEvents`
     building-hit records if/when present, else cosmetic-only scorch states that do not imply damage to
     occupants — never fabricate building damage that contradicts simulation).
3. **P2 · Mesh material separation and surface response**:
   - Distinct physical material classes: painted armour (dielectric paint over metal, roughness ~0.65–0.85,
     edge wear exposing metallic steel with `metalness` only on exposed chips), track manganese steel
     (`metalness 0.7–0.85`, `roughness 0.4–0.6`, polished contact faces), rubber rims (`metalness 0`, `roughness
     0.85`), canvas/tarp (`roughness 0.95`, sheen), timber, masonry. Phase 2 verified cavity/patina shader
     port works well — carry that logic into standard glTF KHR_materials_pbrSpecular or custom `onBeforeCompile`
     cleanly factored with tests.
4. **P2 · LOD chain and streaming budgets**:
   - Define 3 LOD levels per hero asset (`LOD0` full imported/detail, `LOD1` ~40% triangles, `LOD2` proxy),
     generated offline by mesh simplification preserving pivot empties (meshoptimizer/gltfpack offline at
     build time — runtime never runs decimation). Select by projected pixel size with hysteresis, deterministic
     on seek. Track GPU resident MB budget target (`<= 220 MB` texture + geometry heap on mid-range Android
     High, `<= 120 MB` on Performance).

### Acceptance gates for Phase 8

- All 6 missions load on Android WebGL2 with texture format fallback when KTX2 native format missing; load
  failure of any hero asset falls back gracefully to `LOD2`/procedural rig without blocking mission start
  (matching `armour.js` current `try/catch` fallback philosophy).
- Automated glTF audit verifies pivot names, metric bounding boxes, UV existence, non-NaN normals, embedded
  licence strings and SHA-256 manifest match.
- Deterministic state/replay tests unchanged (`Phase 3` golden vectors still green on legacy rules).

---

## Phase 9 — Cinematic presentation integration, shot authoring and cross-platform release hardening (P2)

### Goal

Unify in-game review, Film Lab export and offline Blender/Cycles reconstruction around one deterministic
recorded engagement contract, and harden release quality on desktop and Android.

### Work items

1. **P1 · Unify cinematic replay record format (share Phase 2 schema)**:
   - Promote Phase 2's versioned replay package schema (`manifest.json`, `shot_plan.json`, `tracks.npz`/
     animation pivots, `simulation_record.json`, provenance and SHA-256 verification) to an official
     `cinematicReplay.v1` export produced directly inside the game (browser "Export replay package" in Film
     Lab → JSON + binary bundle download, and on Android via a bounded SAF file export alongside existing
     MP4 `FilmSave` bridge — reuse the `FilmSave` streaming pattern, never expose raw filesystem paths to JS).
   - Keep package small (binary geometry + quantized float16 pivot tracks option with error bound checked
     `< 0.5 mm` or float32 default; gzip via built-in `CompressionStream('gzip')` — already used in reverse
     via `DecompressionStream('gzip')` in `armour.js`).
2. **P1 · In-game director improvements driven by Phase 2 measurements**:
   - Shot composer uses named step-clock vs review-clock fields and physically capped camera motion speeds
     (pan/tracking speed in m/s, lens focal length and focus distance per shot, aperture-class DOF from Phase 4).
   - Six-beat combat story template as an optional review preset (matching spec §19 beats: ground advance →
     countryside/orientation → long-lens reconnaissance → gunnery shot → target strike → aftermath/advance)
     **selected from actual recorded events** (`planFilm` chooses matching recorded move, traverse, strike,
     penetration and aftermath cues; omits beats with no matching event rather than fabricating them — spec
     rule *"Adapt these shots to actual recorded events"* built into the director itself).
   - Deterministic camera shake and post FX driven by `filmClock` only (already spatially keyed in
     `optics.js` — keep grain clock on `filmClock`, never `performance.now()`).
3. **P2 · Sound design parity between WebGL review and offline renders**:
   - Share the cue-to-sound event table (gun calibre class, muzzle cue time, impact time and outcome, wreck
     burn loop, vehicle engine load from `speedEnv`) between `field/foley.js` and offline `render_audio.py`
     so in-game review and exported offline MP4 have matching timing, pan and gun calibre character. Add
     distant artillery rumble and environmental wind bed scaled by weather with peak limiter (`DynamicsCompressor`)
     and LUFS/normalisation check in tests.
4. **P2 · Cross-platform release verification and documentation**:
   - Full test matrix on Chromium, Firefox, Safari (where WebCodecs H.264 support differs — detect codec
     support with `VideoEncoder.isConfigSupported` and fall back to WebM via MediaRecorder with clear UI
     label rather than failing silently — v20 README already notes browser-specific video export limits).
   - Physical Android install test of release-signed APK (`zipalign -c`, `apksigner verify`), `adb install`
     upgrade-in-place over v20 preserving `localStorage` save (verify saved campaign continues after upgrade),
     Android Back behaviour, lifecycle suspend/resume across phone calls/rotation, offline airplane-mode run
     from cold boot proving zero network dependence.
   - Optional offline Blender reconstruction documentation and one-click export scripts shipped separately
     from the game download (never bundled into APK), with asset provenance and CC BY 4.0 notices included
     alongside rendered videos (sidecar credits file and `CREDITS.md`/`docs/ASSET_PROVENANCE.md` attribution
     blocks as in Phase 2, plus embedded MP4 `copyright`/`comment` tags added in `encode_video.py`).
   - Run full §18 benchmark on final release candidate and publish before/after comparison report against v20
     (frame times, memory, APK size, GPU/CPU split, hardware strings) plus qualitative frame comparisons.

### Acceptance gates for Phase 9

- Export → import round-trip: an in-game exported `cinematicReplay.v1` package reconstructs identical unit
  poses and cue times offline in Blender to the browser's own review poses at matched step times (`< 1 mm`
  matrix position error verified by `verify_cinematic.py --blender-check`).
- Save compatibility: v20 saves load and continue identically under `rulesModel = "v20-hex"`, and upgrade-
  in-place on Android preserves local saves.
- Release APK contains **zero** `cinematic/` offline Blender files and **no `INTERNET` permission** (verified
  by manifest and zip-entry hash checks in CI).
- Published §18 before/after report and all provenance/credit files ship with the release.

---

## Cross-phase invariants (apply to every phase 3–9 commit)

1. **Determinism**: simulation advances only from `(state, orders, seed)` using `rngState` Mulberry32; render
   and review never draw from simulation `rngState` or `Math.random`.
2. **Seek purity**: any visual quantity that depends on time is a pure function of recorded clip + clock, not
   accumulated frame history. Backward scrub must equal forward arrival at the same timestamp.
3. **Save compatibility**: old `version: 1` saves load with defaults; migration tests never overwritten to
   expect failure.
4. **No hidden AI/subscription cost**: baseline gameplay, review and exports run fully offline. AI/LLM/Wan
   restyling remains strictly opt-in Film Lab plugins, never required for core realism and never used in
   offline Cycles reconstruction.
5. **Honest claims and licences**: do not label output photorealistic without inspecting actual images; do not
   call a feature implemented until integrated and tested; retain Toshueyi CC BY 4.0 attribution and
   modification notices on every redistributed asset/render bundle; commit locally in small reviewable
   stages and push only with explicit user authorisation (push for Phase 1/2 work was authorised by the user
   on 2026-12-27: *"Then push when done"* and later *"Push and pause"* to push current state and pause).
