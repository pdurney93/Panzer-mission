// The simulation never reads the camera, WebGL scene or quality settings.
import { houseSizes, mapGround } from "./landscape.js";
import { worldMetre } from "./scale.js";

export function sightMap(tiles, world, axial, neighbours, noise) {
  const { points, ground } = mapGround(tiles, world, axial, neighbours, noise);
  const centres = new Map(points.map(({ x, z, t }) => [
    t.key, { x, z, y: ground.travel(x, z) },
  ]));
  const walls = ground.lots.map(({ x, y, z, rot, s, kind }) => {
    const [width, height, depth] = houseSizes[kind];
    const c = Math.cos(rot), b = Math.sin(rot);
    return {
      x, y, z, top: y + s * height,
      axes: [[c, -b, s * width / 2], [b, c, s * depth / 2]],
    };
  });
  // Cache only static geometry. Changes to weather, suppression and fog
  // are evaluated separately every time a crew tries to acquire a target.
  const cache = new Map();
  return function clear(from, to) {
    const a = centres.get(from.q + "," + from.r);
    const b = centres.get(to.q + "," + to.r);
    if (!a || !b) return false;
    const h = (unit) => unit.method === "leg" ? 1.45 : 2.1;
    const key = [from.q, from.r, h(from), to.q, to.r, h(to)].join("/");
    if (cache.has(key)) return cache.get(key);
    const start = a.y + worldMetre * h(from);
    const dy = b.y + worldMetre * h(to) - start;
    const dx = b.x - a.x, dz = b.z - a.z;
    const blocked = walls.some((wall) => {
      // Clip the sight segment against the actual oriented wall footprint.
      let enter = 0, exit = 1;
      for (const [u, v, radius] of wall.axes) {
        const origin = (a.x - wall.x) * u + (a.z - wall.z) * v;
        const speed = dx * u + dz * v;
        if (Math.abs(speed) < 1e-9) {
          if (Math.abs(origin) > radius) return false;
          continue;
        }
        const t0 = (-radius - origin) / speed, t1 = (radius - origin) / speed;
        enter = Math.max(enter, Math.min(t0, t1));
        exit = Math.min(exit, Math.max(t0, t1));
        if (enter > exit) return false;
      }
      return start + Math.min(dy * enter, dy * exit) < wall.top;
    });
    let visible = !blocked;
    const steps = Math.ceil(Math.hypot(dx, dz) / (2 * worldMetre));
    for (let i = 1; visible && i < steps; i++) {
      const t = i / steps;
      visible = ground.travel(a.x + t * dx, a.z + t * dz) < start + t * dy;
    }
    cache.set(key, visible);
    return visible;
  };
}

// One pulse of radio delay. Reports never track an unobserved move.
// Keep opposing observations private. Only friendly knowledge enters review.
export function sampleSight(engine, pulse) {
  const reports = [new Map(), new Map()];
  const units = engine.getAliveUnits();
  const crews = [];
  for (const observer of units) {
    const seen = [], radio = [];
    for (const target of units) {
      if (observer.side === target.side) continue;
      if (engine.spots(observer, target)) {
        reports[observer.side].set(target.id, target.q + "," + target.r);
        seen.push(target.id);
      } else if (engine.hasReport(observer, target)) radio.push(target.id);
    }
    if (observer.side === 0) crews.push({ id: observer.id, seen, radio });
  }
  return { reports, snapshot: { pulse, crews } };
}

export function reviewSight(clip, time, pulseDuration) {
  if (!clip.observations || time < 0) return "";
  const index = Math.min(clip.observations.length - 1, Math.floor(time / pulseDuration));
  const record = clip.observations[index];
  if (!record) return "";
  const direct = record.crews.filter((unit) => unit.seen.length).length;
  const remote = record.crews.filter((unit) => unit.radio.length).length;
  return " · " + direct + " units spotting · " + remote + " receiving reports";
}
