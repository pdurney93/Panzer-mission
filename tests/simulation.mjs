// Run directly in Node 22+ without the game, browser, textures or network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rulesFor, theatres } from "../field/simulation/rules.js";
import {
  spacing,
  admits,
  capacity,
  cost,
  protection,
  flight,
  blast,
  commandLag,
  weatherStep,
  firingLine,
  penetration,
  aimFactor,
} from "../field/simulation/physics.js";

const ground = { type: "clear", damage: 0 },
  foot = { id: 0, side: 0, strength: 6, method: "leg" };
const tank = { ...foot, id: 1, method: "track" };
const base = rulesFor();
test("4000 m² stacking scales with footprint, area, bridges and wrecks", () => {
  assert.equal(capacity(ground, base), 4);
  assert.ok(admits(ground, tank, [foot, { ...foot, id: 3 }], base));
  assert.ok(
    !admits({ ...ground, wrecks: 1 }, tank, [foot, { ...foot, id: 3 }], base),
  );
  assert.ok(!admits(ground, tank, [{ ...foot, side: 1 }], base));
  assert.equal(capacity({ ...ground, area: 8000 }, base), 8);
  assert.equal(capacity({ bridge: true, damage: 4 }, base), 0);
  assert.equal(capacity({ bridge: true }, base), 2);
  assert.ok(Math.abs(spacing(base) - 67.96) < 0.02);
});
for (const theatre of Object.keys(theatres))
  test(theatre + " runs the common rules", () => {
    const rules = rulesFor(theatre);
    const road = { type: "town", damage: 0, road: true };
    const rubble = { ...road, damage: 3 };
    assert.ok(protection(road, 4) > protection(rubble, 4));
    assert.ok(
      cost(1, rubble, tank, rules, rules) > cost(1, road, tank, rules, rules),
    );
    assert.ok(commandLag(8, 6, true, rules) > commandLag(1, 0, false, rules));
    const d = spacing(rules) * 3;
    const from = { x: 0, y: 1.3, z: 0 },
      to = { x: d, y: 1.3, z: 0 };
    const wall = { x: d / 2, z: 0, radius: 2, top: 8, id: "wall" };
    const friendly = { ...wall, id: "friend", x: d / 3 };
    assert.equal(flight(from, to, [wall, friendly], rules).hit, "friend");
    assert.equal(
      flight(from, to, [{ ...wall, top: 0.6 }], rules).hit,
      undefined,
    );
    assert.equal(flight(from, to, [], rules).seconds, d / rules.velocity);
    assert.ok(blast(4, 0, 0, rules) > blast(6, 1, 3, rules));
    const tiles = [
      { type: "town", fire: 3, smoke: 3 },
      { type: "forest", damage: 0 },
    ];
    weatherStep(
      rules,
      tiles,
      () => tiles[1],
      () => 0,
      false,
      rules,
    );
    assert.equal(tiles[1].smoke, 2);
    assert.equal(tiles[1].fire, 2);
    weatherStep(
      rules,
      tiles,
      () => tiles[1],
      () => 0,
      true,
      rules,
    );
    assert.equal(tiles[1].fire, 0);
  });
test("Pacific jungle, beaches and amphibious crossing", () => {
  const pacific = rulesFor("pacific");
  const river = { type: "river", damage: 0 };
  assert.equal(cost(99, river, tank, pacific, pacific), 99);
  assert.equal(
    cost(99, river, { ...tank, amphibious: true }, pacific, pacific),
    3,
  );
  const forest = { type: "forest", damage: 0 };
  assert.ok(
    cost(2, forest, tank, pacific, pacific) > cost(2, forest, tank, base, base),
  );
  assert.ok(
    cost(1, ground, tank, pacific, pacific) > cost(1, ground, tank, base, base),
  );
});
test("Era overrides are independent, including the command chain and weapons", () => {
  const civilWar = rulesFor("civilWar"),
    korea = rulesFor("korea");
  assert.ok(civilWar.velocity < korea.velocity);
  assert.ok(
    civilWar.roles.includes("runner") && !civilWar.roles.includes("radio"),
  );
  assert.equal(civilWar.smoke, 0);
  assert.ok(
    aimFactor(300, civilWar.dispersion, 1) <
      aimFactor(300, korea.dispersion, 1),
  );
  assert.ok(penetration(100, 50) > penetration(100, 150));
  assert.ok(rulesFor("eastern").wetness > base.wetness);
  assert.equal(rulesFor("pacific", { area: 6000 }).area, 6000);
  assert.throws(() => rulesFor("missing"));
  const places = firingLine(
    base.roles
      .map((role) => ({ role }))
      .concat(Array(5).fill({ role: "rifle" })),
  );
  assert.equal(new Set(places.map((p) => [p.x, p.z].join())).size, 10);
  assert.ok(places[1].z > places[2].z);
});
test("Observed and unobserved salvo scatter uses the host random stream", async () => {
  const { indirect } = await import("../field/simulation/physics.js");
  const neighbour = { type: "forest" };
  const random = () => 0.48;
  assert.equal(indirect(ground, [neighbour], true, random, base).tile, ground);
  assert.equal(
    indirect(ground, [neighbour], false, random, base).tile,
    neighbour,
  );
  assert.deepEqual(
    indirect(ground, [], false, random, base),
    indirect(ground, [], false, random, base),
  );
});
