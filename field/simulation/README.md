# Reusable field simulation

Copy `physics.js` and `rules.js` together into an ES module project. They use standard JavaScript, run under Node and in the browser, and have no dependency on Three.js, Iron Front, Android, storage or a server. See [the executable examples](../../tests/simulation.mjs). Run them from the repository root with Node 22.12 or later.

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

The same two files handle all six profiles. The numbers are gameplay starting points. Historical equipment, manoeuvre, weapons tables and graphics belong to the host game.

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
- Use metres and seconds for `flight`. Supply a muzzle position, aim point, and collision candidates in the same reference frame. The function tests a parabolic path against circular footprints and returns the first hit. It assumes constant horizontal speed. Hosts choose dispersion, penetration ratings and the effect of an impact. Iron Front checks terrain sight separately, uses approximate unit silhouettes and retains its armour tables.
- Call `indirect` once per shell and `blast` once per nearby occupant. Give both sides the same damage rules. Supply a seeded random function returning values in [0, 1). Save the generator state, remaining missions, pending requests, unit state and tile state. Keep all simulation draws out of rendering.
- Call `weatherStep` once per round. It mutates the environment and tiles. Wind indexes the six neighbours. Pass the same tile objects to the neighbour callback and the tile array. Fire and smoke propagate one edge at a time.
- See [the adapter](../operations.js) for per-figure assignments, movement, delayed orders, mission resolution, damage and recovery. It translates an Iron Front mission's `ruleProfile` and optional `fieldOverrides` into serializable state. The actor roster, AI, victory logic and turn scheduler remain in the game.

## Scope

Smoke, wrecks, rubble, hedges, bridge damage and fortification limits operate at hex scale. Individual scenery pieces add visual detail. Stacking positions and per-person firing lines are automatic. Wounded soldiers can receive aid and remain out of action. A bailout records a surviving crew without spawning a new playable squad. Dropped weapons stay with the casualty. Command uses a surviving linked leader as its reference. The preset files alone do not supply new armies or campaigns.
