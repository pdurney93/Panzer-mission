# Metric playtest

Fresh installs use metric maps. If classic progress or a classic battle exists, the game preserves that selection until you change Map scale in Preferences. Switching reloads the app and keeps separate campaigns and battle saves. Graphics preferences are shared. For repeatable runs, use `?metricGeometry=1` for metric and `?metricGeometry=0` for classic. The query overrides the stored preference for this visit.

A 4,000 m² regular hex puts adjacent centres 67.962 m apart. The renderer uses 0.06 scene units per metre on all three axes, keeping the hulls and houses at their model dimensions. The terrain blends across wider tiles. Roads follow the raised bridge approaches and leave an open channel below each span. The 4.26 m clear width and 37.33 m span are fictional scenario dimensions. The field rule alone selects collision dimensions. Use the URL to select the matching map and clock as well.

Crew sight checks ground and damaged walls with the same sweep implementation used for ballistics. Only static terrain visibility is cached. Intervening units and projectile drop remain specific to fire.

The WEGO review uses the full 60-second timeline. Muzzle events retain the recorded time and visible projectiles use the recorded flight interval. Travel time is based on measured route length at approximate limits of 3.5 m/s on foot, 9 m/s for reconnaissance vehicles and 6.5 m/s for other vehicles. Orders still resolve in five-second pulses with time reserved for detours. The game still resolves combat at discrete locations. Late retreats with insufficient time for a full leg remain at the exposed post and take precedence over orders on the next turn. A blocked withdrawal has one turn to try its route. The director can select cuts.

The standalone metric module includes rotated clearance checks and immutable event records for plain JSON data. These records are separate from the campaign save format. The game hides the unseen shooter's origin, ID, ammunition and trajectory on strike events. Full local clips retain private simulation snapshots and must not be distributed as side-safe replays.

## Checks

- `node --test tests/metric.mjs tests/simulation.mjs tests/desktop.mjs`
- `IFC_METRIC=1 EGL_PLATFORM=surfaceless python tests/smoke.py` checks the six missions and bridge approaches.
- `EGL_PLATFORM=surfaceless python tests/metric_review.py` checks the time scale, travel, shots and seeking.
- Run the smoke and replay tests with `IFC_METRIC=0` to check the original profile.

Save log in the replay list exports the player’s turn summary, including friendly rosters, observed movements and friendly engagements. The JSON omits enemy snapshots, private observations, hidden firing origins and diagnostic terrain. It is a report, not a loadable cinematic package. The local viewer and offline converter still require trusted access to both armies.

## Route and timing checks

Metric movement uses a rest-to-rest acceleration profile for each leg, with peak speeds of 3.5, 6.5 and 9 m/s for foot, armour and reconnaissance units. The distance function and its inverse share the same ramp time. Marks and collision effects therefore follow the vehicle when scrubbing. The command scheduler still operates on five-second pulses. A forced withdrawal cancels subsequent legs, and a target must remain at its recorded post through impact before a new leg can start.

Vehicle pathfinding checks the hull swept along each straight section against oriented building footprints and wrecks. WEGO execution checks the destination post and other vehicles again. Each accepted vehicle leg reserves its swept rectangles over the movement window. Another vehicle with an overlapping interval must wait if it would cross one of those rectangles. This can queue vehicles that could have crossed at different instants. A stationary pivot checks corner clearance, and pivots on bridges are refused. Corner arcs at bends are still approximate. Use the advance and reverse actions for short moves from an automatic post.

Scenario authors can set `clearWidth` (metres) and `limitTonnes` on bridges, and `tonnes` on vehicles. The 4.26 m and 55 t defaults and the damage factors 1, 0.9, 0.7, 0.4 and 0 are gameplay assumptions. The approximate mass table in field/scale.js is provisional. These values describe fictional crossings.

## Sharing a turn

In the replay list, **Save map** writes a standalone HTML file for a WEGO turn. Open the file locally in a browser. Use Play, the scrubber and the speed control to inspect friendly movement and reported contacts. Terrain comes from an allowlist of static tile properties. Enemy retreats are excluded because seeing the destination alone cannot confirm the origin. The diagram interpolates between tile or post reports. It omits camera cuts, exact track dynamics and unreported contact positions. Keep full simulation captures private.

## Observed fire

Metric WEGO HE calls expend one round of the salvo on ranging. Observation at impact and continued sight and communications one pulse later allow corrected dispersion for the rest. A lost link gives wider scatter. The total ammunition charge remains one mission. Sequential fire and smoke retain their previous schedules.

### Timed crossings (beta)

Select **Timed crossings** in metric WEGO setup with field rules enabled.
The setting applies to new operations and is stored in the battle's rules.
The default retains whole-route reservations to preserve existing order histories.
Vehicles still check buildings, bridge rails, wrecks and other parked vehicles.
For overlapping moving paths, the optional rule compares the swept rectangles
only over the time shared by each pair of segments. It bisects ambiguous
intervals until the hulls separate or the interval reaches five milliseconds.
An unresolved interval blocks the move. The clock uses distance along the
route and the same acceleration ramp as the unit's order.

Use `IFC_TIMED=1 IFC_METRIC=1 python tests/field_stress.py` for all six
missions. Orders generated with one mode can be illegal in the other.
Arrivals, fire decisions and movement priority are still resolved in pulses.
The calculation assumes heading along each straight segment. A parking
position can still block an entire approach and mid-leg turns between moving
hulls are approximate. The rule does not simulate individual soldier collisions.

### Long-range fire (beta)

Select **Long-range fire** during setup for a new metric WEGO operation
with field rules and hybrid combat. The default retains the shorter
engagements used by the original campaigns. A saved battle keeps its choice.

The Army Operational Research Group's
[Survey of Tank Warfare in Europe](https://lmharchive.ca/wp-content/uploads/2014/08/Survey-of-Tank-Warfare-in-Europe.pdf)
reports mean engagement distances of 1,204 yards in open country and
405 yards in close country in its section on ranges. Those are about
1,101 m and 370 m. This sample covers D-Day to 12 August 1944. Terrain,
spotting and lines of fire should lead to a distribution of distances.

The game uses provisional, independently chosen limits between 450 and
1,500 metres by weapon platform, plus wider observation sectors. These are
playtest values. The survey does not establish per-weapon limits. Authors
can supply a replacement `directFireMetres` map keyed by archetype.
Deliberate fire checks horizontal distance between actual posts even when
both shots would appear to cross the same number of sectors. AI planning
uses the centre for a prospective destination. Actual execution checks
the arrived post. Dispersion uses metric range. Close reactions, small
arms and indirect batteries retain their previous sectors. A sight line,
known target, functioning gun and ammunition are still required.

Reproduce the six-operation save comparison with
`IFC_LONG_RANGE=1 IFC_METRIC=1 python tests/field_stress.py`. For an
equipment limit and saved preference check run `python tests/metric_orders.py`.
