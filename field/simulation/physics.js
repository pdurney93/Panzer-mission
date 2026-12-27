// Portable deterministic kernels. All distances here are metres, time is seconds.
// The caller owns the grid, clock, terrain samples, random stream and event log.
export const spacing = (rules) => Math.sqrt((2 * rules.area) / Math.sqrt(3));
export const footprint = (u) => u.slots ?? (u.method === "leg" ? 1 : 2);
export function capacity(tile, rules) {
  if (tile.bridge && tile.damage >= 4) return 0;
  const slots = Math.floor((tile.area ?? rules.area) / rules.slotArea);
  const room = tile.bridge ? Math.min(2, slots) : slots;
  return Math.max(
    0,
    room -
      (tile.wrecks || 0) -
      (tile.type === "town" && tile.damage >= 3 ? 1 : 0),
  );
}
export function admits(tile, unit, occupants, rules) {
  let space = capacity(tile, rules);
  for (const other of occupants) {
    if (unit.id === other.id || other.strength <= 0) continue;
    if (unit.side !== other.side) return false;
    space -= footprint(other);
  }
  return space >= footprint(unit);
}
// A shell hole is soft cover near the point of impact. Multiple hits in a
// lane also disrupt transport. Store offsets in metres independently of zoom.
export function shellHole(tile, post, metres) {
  if (tile.bridge || tile.type === "river") return false;
  const holes = tile.shellHoles ??= [];
  const x = post.x * metres, z = post.z * metres;
  if (holes.some(h => Math.hypot(x-h.x,z-h.z)<1)) return false;
  if (holes.length >= 32) return false;
  holes.push({x,z});
  return true;
}
export function inShellCover(tile, post, metres) {
  return !!post && !!tile.shellHoles?.some(h =>
    Math.hypot(h.x-post.x*metres,h.z-post.z*metres) <= 4);
}
export function cost(base, tile, unit, environment, rules) {
  const foot = unit.method === "leg",
    rubble = tile.damage >= 3;
  if (tile.type === "river" && (!tile.bridge || tile.damage >= 4))
    return unit.amphibious ? 3 : 99;
  if (base >= 20 || (tile.fire && foot && tile.fire >= 3)) return 99;
  let n = base + (tile.wrecks || 0) + (tile.fire ? 1 : 0);
  const holes = tile.shellHoles?.length ?? 0;
  if (!foot && holes >= 2)
    n += 1 + Number(holes >= 4 && (environment.wetness >= 2 || unit.method === "wheel"));
  if (tile.type === "forest") n += rubble ? (foot ? 0 : 1) : rules.forestCost;
  if (tile.bridge && tile.damage >= 2) n += 2;
  else if (tile.type === "town" && tile.damage >= 2) n += foot ? 1 : 2;
  else if (tile.road && tile.damage >= 2) n++;
  if (!tile.road && !tile.bridge && !foot && environment.wetness >= 2) n++;
  if (tile.hedge && !rubble) n += foot ? 1 : 2;
  return n;
}
export function protection(tile, base) {
  const loss =
    tile.type === "town" || tile.type === "forest" ? tile.damage || 0 : 0;
  return Math.max(
    0,
    Number(tile.type === "clear" && !!tile.shellHoles?.length) +
    Math.max(base > 0 ? 1 : 0, base - loss) +
      (tile.hedge && tile.damage < 3 ? 1 : 0) -
      (tile.fire ? 2 : 0),
  );
}
export {
  flight,
  sweep,
  SurfaceIndex,
  trajectoryPoint,
  footprintInterval,
} from "./contact.js";

export function blast(distance, armour, cover, rules) {
  return (
    Math.max(0, 1 - distance / rules.blastRadius) /
    ((1 + armour) * (1 + cover * 0.22))
  );
}
export function commandLag(distance, stress, communicationsLost, rules) {
  return (
    rules.delay +
    Number(distance > rules.radioRange) +
    Number(stress >= 4) +
    (communicationsLost ? 2 : 0)
  );
}
export function weatherStep(
  environment,
  tiles,
  neighbour,
  random,
  rain,
  rules,
) {
  environment.wetness = Math.max(
    0,
    Math.min(3, environment.wetness + (rain ? 2 : -1)),
  );
  if (random() < 0.3) environment.wind = (environment.wind + 1) % 6;
  const clouds = new Map(),
    fires = new Map();
  const put = (map, key, n) => map.set(key, Math.max(map.get(key) || 0, n));
  for (const tile of tiles) {
    const down = neighbour(tile, environment.wind);
    if (tile.smoke > 1) {
      put(clouds, tile, tile.smoke - 1);
      if (down) put(clouds, down, tile.smoke - 1);
    }
    if (!tile.fire) continue;
    put(clouds, tile, 2);
    put(fires, tile, Math.max(0, tile.fire - (rain ? 2 : 1)));
    if (
      !rain &&
      down &&
      ["town", "forest"].includes(down.type) &&
      down.damage < 4 &&
      random() < rules.fireChance
    )
      put(fires, down, 2);
  }
  for (const t of tiles) {
    t.smoke = clouds.get(t) || 0;
    t.fire = fires.get(t) || 0;
  }
}

// Use the same curve for preview and resolution. Ratings can be nominal
// penetration/thickness or any consistent pair in the host game's data.
export function penetration(rating, resistance) {
  if (rating <= 0 || resistance <= 0) return 0;
  return Math.min(0.96, Math.max(0.03, 0.5 + (rating / resistance - 1) * 1.4));
}
export function aimFactor(distance, dispersion, radius) {
  const sigma = distance * dispersion;
  return sigma > 0 ? 1 - Math.exp(-(radius * radius) / (2 * sigma * sigma)) : 1;
}

// Per-person places behind a short firing line. Distances are in metres.
// Stagger the rear rank. Keep the medic behind the forward firing positions.
export function firingLine(team) {
  const rank = {
    gunner: 0,
    assistant: 1,
    leader: 2,
    radio: 7,
    runner: 7,
    medic: 9,
  };
  const order = team
    .map((m, i) => i)
    .sort(
      (a, b) => (rank[team[a].role] ?? 5) - (rank[team[b].role] ?? 5) || a - b,
    );
  const places = [];
  order.forEach((index, n) => {
    const row = Math.floor(n / 5);
    places[index] = {
      x: ([0, 1, -1, 2, -2][n % 5] + (row % 2) * 0.42) * 0.88,
      z: 1.88 - row * 1.65,
    };
  });
  return places;
}

// One shell per call. The scenario supplies a deterministic random stream
// and the neighbour topology, including any map edge clipping.
export function indirect(target, neighbours, observed, random, rules) {
  const scatter = observed ? rules.adjustedScatter : rules.blindScatter;
  const tile =
    neighbours.length && random() < scatter
      ? neighbours[Math.floor(random() * neighbours.length)]
      : target;
  const width = spacing(rules) * 0.31;
  return { tile, x: (random() - 0.5) * width, z: (random() - 0.5) * width };
}

// Reuse a single seeded event per victim, irrespective of hex boundaries.
// Resolve exposure for everyone before applying damage or secondary blasts.
export function blastField(origin, targets, rules, exposure = () => 1) {
  const hits = [];
  for (const target of targets) {
    const d = Math.hypot(
      target.x - origin.x,
      target.y - origin.y,
      target.z - origin.z,
    );
    const raw = blast(d, target.armour ?? 0, target.cover ?? 0, rules);
    if (raw <= 0) continue;
    const effect = raw * Math.max(0, Math.min(1, exposure(origin, target)));
    if (effect > 0) hits.push({ id: target.id, effect, distance: d });
  }
  return hits.sort(
    (a, b) =>
      a.distance - b.distance || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

// Signed grade is rise over horizontal run. Roads and bridges already
// represent engineered grades. Wet cross-country climbs cost more for wheels.
export function gradeCost(grade, method, wetness) {
  const wheel = method === "wheel",
    foot = method === "leg",
    mud = wetness >= 2;
  const limit = foot ? 0.75 : wheel ? (mud ? 0.19 : 0.32) : mud ? 0.33 : 0.5;
  if (Math.abs(grade) > limit) return 99;
  const resistance = grade >= 0 ? grade : -grade * 0.62;
  return Math.floor(
    resistance /
      (foot ? 0.18 : wheel ? (mud ? 0.065 : 0.1) : mud ? 0.095 : 0.14),
  );
}
