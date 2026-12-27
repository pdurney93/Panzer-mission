# Reusable field simulation

Copy the full `field/simulation` directory including `contact.js`, `vendor` and both ISC notices into an ES module project. They use standard JavaScript, run under Node and in the browser, and have no dependency on Three.js, Iron Front, Android, storage or a server. See [the executable examples](../../tests/simulation.mjs). Run them from the repository root with Node 22.12 or later.

```sh
node --test tests/simulation.mjs
```

## Adapting a scenario

```js
import {rulesFor} from "./rules.js";
import {admits, cost, indirect, spacing, flight} from "./physics.js";

const rules = rulesFor("pacific", {area: 4000, he: 3});
const environment = {wetness: rules.wetness, wind: rules.wind};
const shore = {type: "river", damage: 0};
const carrier = {id: 1, side: 0, strength: 6, method: "track", amphibious: true};
const passable = cost(99, shore, carrier, environment, rules) < 20;
const canLand = passable && admits(shore, carrier, [], rules);
const distance = spacing(rules);
const path = flight(
  {x: 0, y: 1.5, z: 0}, {x: distance, y: 1.3, z: 0},
  [{id: "bank", x: 28, z: 0, radius: 3, top: 2.2}], rules
);
```

The same modules handle all six profiles. The numbers are gameplay starting points. Historical equipment, manoeuvre, weapons tables and graphics belong to the host game.

| Profile | What changes |
| --- | --- |
| western | Temperate ground, radio links and mixed forces |
| eastern | Wet start, shorter command links and six HE missions |
| pacific | Soft ground, slower jungle movement, shorter radio links and less fire spread |
| korea | More smoke, shorter fire request times and longer command links |
| greatWar | Runners, slow orders, wet ground and more shelling |
| civilWar | Runners and bearers, lower velocity, wider dispersion, no smoke battery or vehicle components |

## Host responsibilities

- Supply the map and time step. Use axial coordinates or any topology with a neighbour callback. The area in square metres sets centre spacing for regular hexes. A 4,000 m² regular hex gives about 68 m between centres. The existing Iron Front artwork uses compressed map distances. Its adapter converts horizontal distances for the simulation. The renderer still uses its existing terrain and scale.
- Use stable unique unit IDs and numeric sides. Set `method` to `leg` for dismounted units. Other units use two spaces unless the scenario supplies `slots`. Check both movement cost and occupancy before moving. A cost of 99 means impassable. Infantry can use rubble for local cover even after structural protection falls.
- Use metres and seconds for `flight(a, b, candidates, rules, ground)`. Y is up. Give each obstacle an ID, kind, centre x/z, base and top plus either radius or halfWidth, halfLength and yaw in radians about Y. At zero yaw the long axis runs along Z. The solver clips the arc to the footprint and checks the full vertical interval. The result includes a contact point, fraction, horizontal distance, elapsed seconds and rise above the chord at its midpoint. Check `unreachable` before reading the result.
- Set `velocity` for constant horizontal speed or `muzzleSpeed` to solve a gravity-only low arc at a given initial speed. The optional terrain function takes x and z and returns elevation. Terrain samples default to 1 m spacing with bisection at the first crossing. Narrow features can fall between samples. Lower `terrainStep` or provide explicit obstacle volumes for these. Hosts choose dispersion, penetration and the effects of an impact.
- Build a `SurfaceIndex` once from static obstacles. Flatbush and FlatQueue are bundled locally under ISC. Pass `index.between(a,b)` plus moving bodies to the solver. Apply changes to height at query time. Rebuild after changing footprints. The [Iron Front adapter](../physicalMap.js) maps building lots, hulls, wrecks and the landscape into these queries.
- Call `indirect` once per shell. Pass nearby bodies across hex boundaries to `blastField(origin, targets, rules, exposure)`. Exposure returns a fraction from zero to one. Use `sweep(a,b,0,obstacles,ground)` for shielding. Results are ordered by distance then ID. Apply damage after collecting exposures. Supply a seeded random function returning values in [0, 1). Save generator state, remaining missions, requests, units and tile state.
- Add `gradeCost(rise/run, method, wetness)` to each cross-country movement edge. A return of 99 blocks the move. Use the same check in pathfinding and during execution.
- Call `weatherStep` once per round. It mutates the environment and tiles. Wind indexes the six neighbours. Pass the same tile objects to the neighbour callback and the tile array. Fire and smoke propagate one edge at a time.
- See [the adapter](../operations.js) for per-figure assignments, movement, delayed orders, mission resolution, damage and recovery. It translates an Iron Front mission's `ruleProfile` and optional `fieldOverrides` into serializable state. The actor roster, AI, victory logic and turn scheduler remain in the game.

## Scope

Smoke, wrecks, rubble, hedges, bridge damage and fortification limits operate at hex scale. Individual scenery pieces add visual detail. Stacking positions and per-person firing lines are automatic. Wounded soldiers can receive aid and remain out of action. A bailout records a surviving crew without spawning a new playable squad. Dropped weapons stay with the casualty. Command uses a surviving linked leader as its reference. The preset files alone do not supply new armies or campaigns.

## Scenario equipment

The default effective armour and near, middle and far penetration ratings live in `field/data/armour.js`. These provisional values retain the existing scenario balance. A metric unit can supply `plates` with `front`, `side` and `rear` objects containing nominal `mm` and optional `slope` in degrees. It can also supply a `penetrationTable` of strictly ascending `[metres, rating]` pairs. Tables interpolate linearly and clamp at both ends. These optional fields on runtime unit records are for authored experiments. The bundled scenarios still use effective ratings. Aspect uses the two occupied posts on metric maps. The same kernel feeds forecast and combat.

The command selector uses the highest `commandPriority` on a living unit with a leader and communications, breaking ties by unit ID. This is a single command post per side. A stationary medic or bearer treats one wounded soldier in the tile at recovery, preferring their own squad. Treatment records the medic's unit ID. It does not replace lost strength.

## Veteran orders

Metric Veteran planning stages artillery and anti-tank orders before infantry, armour and scouts. It scores potential positions using visible enemy contacts and friendly destinations. Escorts, overlapping fire and usable flanks improve the score. Fire, isolation, damaged bridges and unescorted armour in close terrain reduce it. Depleted or suppressed units favour a safer gap. Vehicles can use an eight-metre reverse if it increases separation. Standard planning is unchanged. These are deterministic heuristics. Movement feasibility and visibility remain the host engine's responsibility.

The scenario rule `doctrine` can override the six weights in `field/simulation/doctrine.js`. Run `IFC_METRIC=1 IFC_DIFFICULTY=veteran python tests/field_stress.py` to replay all six operations from turn saves. This is a regression check, not evidence of historical accuracy or competitive balance.
