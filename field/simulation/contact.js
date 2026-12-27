// Coordinates and lengths in metres. The host supplies stable IDs, an optional
// terrain sampler and local obstacle dimensions. No scene graph or clock.
import Flatbush from "./vendor/flatbush.js";
const EPS = 1e-9;

// A packed index for fixed footprints. Rebuild when a map changes. Damage
// changes obstacle heights at query time, keeping the footprints immutable.
export class SurfaceIndex {
  constructor(items) {
    this.items = items.slice();
    this.byId = new Map(items.map((o) => [o.id, o]));
    if (!items.length) return;
    this.tree = new Flatbush(items.length);
    for (const o of items) {
      const c = Math.abs(Math.cos(o.yaw || 0)),
        s = Math.abs(Math.sin(o.yaw || 0));
      const w = o.radius ?? c * o.halfWidth + s * o.halfLength;
      const d = o.radius ?? s * o.halfWidth + c * o.halfLength;
      this.tree.add(o.x - w, o.z - d, o.x + w, o.z + d);
    }
    this.tree.finish();
  }
  between(a, b, pad = 0) {
    if (!this.tree) return [];
    return this.tree
      .search(
        Math.min(a.x, b.x) - pad,
        Math.min(a.z, b.z) - pad,
        Math.max(a.x, b.x) + pad,
        Math.max(a.z, b.z) + pad,
      )
      .sort((i, j) => i - j)
      .map((i) => this.items[i]);
  }
}

// Clip the whole segment, including edge and tangent contacts. Local +Z
// follows the long axis of a vehicle or building.
export function footprintInterval(a, b, o) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    x = a.x - o.x,
    z = a.z - o.z;
  if (o.radius != null) {
    const length2 = dx * dx + dz * dz;
    if (length2 < EPS) return x * x + z * z <= o.radius ** 2 ? [0, 1] : null;
    const dot = x * dx + z * dz;
    const discriminant = length2 * o.radius ** 2 - (x * dz - z * dx) ** 2;
    if (discriminant < -EPS) return null;
    const root = Math.sqrt(Math.max(0, discriminant));
    const enter = Math.max(0, (-dot - root) / length2),
      exit = Math.min(1, (-dot + root) / length2);
    return exit >= enter ? [enter, exit] : null;
  }
  const c = Math.cos(o.yaw || 0),
    s = Math.sin(o.yaw || 0);
  let enter = 0,
    exit = 1;
  for (const [origin, rate, radius] of [
    [x * c - z * s, dx * c - dz * s, o.halfWidth],
    [x * s + z * c, dx * s + dz * c, o.halfLength],
  ]) {
    if (Math.abs(rate) < EPS) {
      if (Math.abs(origin) > radius + EPS) return null;
      continue;
    }
    const l = (-radius - origin) / rate,
      h = (radius - origin) / rate;
    enter = Math.max(enter, Math.min(l, h));
    exit = Math.min(exit, Math.max(l, h));
    if (enter > exit) return null;
  }
  return [enter, exit];
}

// Intersect the vertical slab over the *entire* clipped footprint. A shell
// may enter through the side, rise through a floor, or descend onto a roof.
function firstHeight(y0, dy, sag, lo, hi, base, top) {
  const entry = y0 + dy * lo + sag * lo * (1 - lo);
  if (entry >= base - EPS && entry <= top + EPS) return lo;
  const delta = (entry < base ? base : top) - entry;
  const slope = dy + sag * (1 - 2 * lo);
  if (Math.abs(sag) < EPS) {
    if (Math.abs(slope) < EPS) return null;
    const u = lo + delta / slope;
    return u >= lo && u <= hi + EPS ? Math.min(hi, u) : null;
  }
  const disc = slope * slope - 4 * sag * delta;
  if (disc < -EPS) return null;
  const root = Math.sqrt(Math.max(0, disc));
  // Rationalize the small root to avoid cancellation at grazing angles.
  const q = 0.5 * (slope + (slope < 0 ? -root : root));
  if (!q) return null;
  const roots = [q / sag, delta / q].filter(
    (t) => t >= 0 && t <= hi - lo + EPS,
  );
  return roots.length ? Math.min(hi, lo + Math.min(...roots)) : null;
}

export function trajectoryPoint(a, b, sag, u) {
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    y: a.y + (b.y - a.y) * u + sag * u * (1 - u),
  };
}

// A generic segment sweep also handles sight and blast shielding (sag=0).
export function sweep(a, b, sag, obstacles, ground, step = 1) {
  let first = 1,
    obstacle;
  for (const item of obstacles) {
    const span = footprintInterval(a, b, item);
    if (!span || span[0] > first + EPS) continue;
    const f = firstHeight(
      a.y,
      b.y - a.y,
      sag,
      span[0],
      span[1],
      item.base ?? 0,
      item.top,
    );
    if (f === null) continue;
    if (
      !obstacle ||
      f < first - EPS ||
      (Math.abs(f - first) <= EPS && String(item.id) < String(obstacle.id))
    ) {
      first = f;
      obstacle = item;
    }
  }
  if (ground) {
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    const count = Math.max(
      1,
      Math.ceil((distance * first) / Math.max(0.05, step)),
    );
    const under = (t) => {
      const p = trajectoryPoint(a, b, sag, t);
      return p.y <= ground(p.x, p.z);
    };
    for (let i = 0; i <= count; i++) {
      let hi = (first * i) / count;
      if (!under(hi)) continue;
      let lo = (first * Math.max(0, i - 1)) / count;
      for (let n = 0; n < 14; n++) {
        const mid = (lo + hi) / 2;
        if (under(mid)) hi = mid;
        else lo = mid;
      }
      first = hi;
      obstacle = { kind: "ground" };
      break;
    }
  }
  return {
    fraction: first,
    hit: obstacle?.id,
    kind: obstacle?.kind,
    point: trajectoryPoint(a, b, sag, first),
  };
}

// The original velocity field specifies horizontal speed. Hosts may instead
// supply muzzleSpeed for a gravity-corrected low arc, including elevation.
export function flight(a, b, obstacles, rules, ground) {
  const distance = Math.hypot(b.x - a.x, b.z - a.z),
    dy = b.y - a.y;
  const speed = rules.muzzleSpeed ?? rules.velocity,
    g = rules.gravity ?? 9.81;
  if (!(speed > 0) || !Number.isFinite(speed) || !(g >= 0))
    throw RangeError("Invalid flight parameters");
  let seconds = distance / speed;
  if (rules.muzzleSpeed != null) {
    const k = speed * speed - g * dy;
    const range2 = distance * distance + dy * dy;
    const discriminant = k * k - g * g * range2;
    if (discriminant < 0 || k <= 0) return { unreachable: true };
    seconds = Math.sqrt((2 * range2) / (k + Math.sqrt(discriminant)));
  }
  const result = sweep(
    a,
    b,
    (g * seconds ** 2) / 2,
    obstacles,
    ground,
    rules.terrainStep,
  );
  const elapsed = seconds * result.fraction;
  return {
    ...result,
    seconds: elapsed,
    distance: distance * result.fraction,
    rise: (g * elapsed ** 2) / 8,
  };
}
