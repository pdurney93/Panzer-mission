# Metric playtest

Fresh installs use metric maps. If classic progress or a classic battle exists, the game preserves that selection until you change Map scale in Preferences. Switching reloads the app and keeps separate campaigns and battle saves. Graphics preferences are shared. For repeatable runs, use `?metricGeometry=1` for metric and `?metricGeometry=0` for classic. The query overrides the stored preference for this visit.

A 4,000 m² regular hex puts adjacent centres 67.962 m apart. The renderer uses 0.06 scene units per metre on all three axes, keeping the hulls and houses at their model dimensions. The terrain blends across wider tiles. Roads follow the raised bridge approaches and leave an open channel below each span. The 4.26 m clear width and 37.33 m span are fictional scenario dimensions. The field rule alone selects collision dimensions. Use the URL to select the matching map and clock as well.

Crew sight checks ground and damaged walls with the same sweep implementation used for ballistics. Only static terrain visibility is cached. Intervening units and projectile drop remain specific to fire.

The WEGO review uses the full 60-second timeline. Muzzle events retain the recorded time and visible projectiles use the recorded flight interval. Travel time is based on measured route length at approximate limits of 3.5 m/s on foot, 9 m/s for reconnaissance vehicles and 6.5 m/s for other vehicles. Orders still resolve in five-second pulses with time reserved for detours. The game still resolves combat at discrete locations. Retreat animations may extend beyond the review boundary. The director can select cuts.

The standalone metric module includes rotated clearance checks and immutable event records for plain JSON data. These records are separate from the campaign save format. The game hides the unseen shooter's origin, ID, ammunition and trajectory on strike events. Full local clips retain private simulation snapshots and must not be distributed as side-safe replays.

## Checks

- `node --test tests/metric.mjs tests/simulation.mjs tests/desktop.mjs`
- `IFC_METRIC=1 EGL_PLATFORM=surfaceless python tests/smoke.py` checks the six missions and bridge approaches.
- `EGL_PLATFORM=surfaceless python tests/metric_review.py` checks the time scale, travel, shots and seeking.
- Run the existing smoke and replay tests without the experimental flag to check the original profile.

Save log in the replay list exports the player’s turn summary, including friendly rosters, observed movements and friendly engagements. The JSON omits enemy snapshots, private observations, hidden firing origins and diagnostic terrain. It is a report, not a loadable cinematic package. The local viewer and offline converter still require trusted access to both armies.

## Route and timing checks

Metric movement uses a rest-to-rest acceleration profile for each leg, with peak speeds of 3.5, 6.5 and 9 m/s for foot, armour and reconnaissance units. The distance function and its inverse share the same ramp time. Marks and collision effects therefore follow the vehicle when scrubbing. The command scheduler still operates on five-second pulses. A forced withdrawal cancels subsequent legs, and a target must remain at its recorded post through impact before a new leg can start.

Vehicle pathfinding checks the hull swept along each straight section against oriented building footprints and wrecks. WEGO execution checks the destination post and other vehicles again. Corner pivot arcs and simultaneous moving-vs-moving sweeps are still open. A blocked vehicle can wait for the rest of a turn. Units still use automatic in-hex posts.

Scenario authors can set `clearWidth` (metres) and `limitTonnes` on bridges, and `tonnes` on vehicles. The 4.26 m and 55 t defaults and the damage factors 1, 0.9, 0.7, 0.4 and 0 are gameplay assumptions. The approximate mass table in field/scale.js is provisional. These values describe fictional crossings.
