// The road map, wheels and deck meshes all consume these world-space coordinates.
// height is the running surface, not the river tile's nominal height.
const smooth = (n) => {
  const t = Math.min(1, Math.max(0, n));
  return t * t * (3 - 2 * t);
};
const between = (a, b, t) => a + (b - a) * t;
export function landscape(points, nearest, baseHeight, noise, mapScale = 1) {
  const crossings = [],
    roads = [],
    routes = new Map(),
    lots = [];
  const link = (a, b, curve) => {
    routes.set(a.t.key + "/" + b.t.key, curve);
    routes.set(b.t.key + "/" + a.t.key, [...curve].reverse());
  };
  for (const p of points) {
    if (!p.t.bridge) continue;
    const land = p.near.filter((b) => b.land);
    let score = -Infinity,
      rot = 0;
    // Prefer two road exits, then the widest separation. The sign of the
    // axis is irrelevant. Works for bends and north-south river courses.
    for (const a of land)
      for (const b of land) {
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < 0.01) continue;
        const value = d + Number(!!a.t.road) + Number(!!b.t.road);
        if (value > score) {
          rot = Math.atan2(a.x - b.x, a.z - b.z);
          score = value;
        }
      }
    const dx = Math.sin(rot),
      dz = Math.cos(rot);
    const bridge = {
      x: p.x,
      z: p.z,
      rot,
      dx,
      dz,
      y: p.t.height + 0.125,
      key: p.t.key,
      half: 1.12,
      approaches: [],
    };
    crossings.push(bridge);
    for (const b of land) {
      const sign = Math.sign((b.x - p.x) * dx + (b.z - p.z) * dz) || 1;
      const at = (d) => ({ x: p.x + dx * d * sign, z: p.z + dz * d * sign });
      // Keep the longest hull straight until its rear clears the curb.
      const curve = [at(0), at(0.55), at(1.12), at(1.34)];
      const a = curve.at(-1),
        c = at(1.56);
      for (let j = 1; j <= 12; j++) {
        const t = j / 12;
        const coord = (k) =>
          between(between(a[k], c[k], t), between(c[k], b[k], t), t);
        curve.push({ x: coord("x"), z: coord("z") });
      }
      link(p, b, curve);
      if (mapScale > 1.01) bridge.approaches.push(curve);
      if (b.t.road) roads.push(curve);
    }
  }
  for (const p of points)
    if (p.land && p.t.road) {
      for (const b of p.near) {
        if (!b.land || !b.t.road || b.t.key <= p.t.key) continue;
        const curve = [
          { x: p.x, z: p.z },
          { x: b.x, z: b.z },
        ];
        roads.push(curve);
      }
    }
  function height(x, z, p = nearest(x, z)) {
    let y = baseHeight(x, z, p);
    for (const c of crossings) {
      const u = x - c.x,
        v = z - c.z,
        along = Math.abs(c.dx * u + c.dz * v),
        side = Math.abs(c.dz * u - c.dx * v);
      if (side > 0.58 * mapScale || along > 1.88 * mapScale) continue;
      const w =
        (1 - smooth((side - 0.17) / (0.58 * mapScale - 0.17))) *
        (1 - smooth((along - 1.24) / (1.88 * mapScale - 1.24)));
      // Raised earthen seats on both banks, free water below the span.
      y = between(
        y,
        between(-0.025, c.y - 0.004, smooth((along - 0.82) / 0.29)),
        w,
      );
    }
    // Keep curved approaches dry beyond the abutments, without filling
    // the channel under the deck. Fade into the bank at each road edge.
    for (const c of crossings) {
      if (!c.approaches.length) continue;
      const u=x-c.x, v=z-c.z;
      if (u*u+v*v > (2.12*mapScale+0.5)**2 || Math.abs(u*c.dx+v*c.dz)<c.half) continue;
      let distance2 = 0.45**2;
      for (const curve of c.approaches) {
        for (let j=3; j<curve.length; j++) {
          const a=curve[j-1], dx=curve[j].x-a.x, dz=curve[j].z-a.z;
          const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)));
          distance2=Math.min(distance2,(x-a.x-dx*t)**2+(z-a.z-dz*t)**2);
        }
      }
      y=Math.max(y,between(c.y-0.004,y,smooth((Math.sqrt(distance2)-0.14)/0.31)));
    }
    return y;
  }
  function travel(x, z) {
    for (const c of crossings) {
      const u = x - c.x,
        v = z - c.z;
      if (
        Math.abs(u * c.dz - v * c.dx) < 0.14 &&
        Math.abs(u * c.dx + v * c.dz) <= c.half + 0.012
      )
        return c.y;
    }
    return height(x, z);
  }
  function nearRoute(x, z, r) {
    for (const curve of roads) {
      if (Math.abs(x - curve[0].x) > 3 * mapScale + r || Math.abs(z - curve[0].z) > 3 * mapScale + r)
        continue;
      for (let i = 1; i < curve.length; i++) {
        const a = curve[i - 1],
          b = curve[i],
          dx = b.x - a.x,
          dz = b.z - a.z;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1),
          ),
        );
        if ((x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2 < r * r)
          return true;
      }
    }
    return false;
  }
  const nearLot = (x, z, r) =>
    lots.some((l) => (l.x - x) ** 2 + (l.z - z) ** 2 < (r + l.s * 0.335) ** 2);
  // Lots face their local lane. Reserve gaps at road intersections and unit centres.
  for (const p of points)
    if (p.t.type === "town") {
      const other = p.near.find((b) => b !== p && b.t.road);
      const angle = other
        ? Math.atan2(other.x - p.x, other.z - p.z)
        : Math.PI / 6;
      const variant = Math.floor(noise(p.t.q, p.t.r, 411) * 3);
      let count = 0;
      for (const [side, along] of [
        [1, -0.39],
        [-1, 0.29],
        [1, 0.43],
        [-1, -0.52],
        [1, 0],
        [-1, 0],
      ]) {
        if (count === 3) break;
        const x = p.x + Math.cos(angle) * side * 0.75 + Math.sin(angle) * along;
        const z = p.z - Math.sin(angle) * side * 0.75 + Math.cos(angle) * along;
        const y = height(x, z);
        if (nearRoute(x, z, 0.55) || nearLot(x, z, 0.4) || y < 0.208) continue;
        lots.push({
          x,
          y,
          z,
          rot: angle - (side * Math.PI) / 2,
          s: 0.92 + 0.16 * noise(p.t.q, p.t.r, count + 191),
          kind: (variant + count) % 3,
        });
        count++;
      }
    }
  function paint(ctx) {
    ctx.lineCap = ctx.lineJoin = "round";
    // R carries the soil mask, G the contact shadow, B the two compacted ruts.
    for (const [size, r, b] of [
      [0.43, 29, 0],
      [0.35, 102, 0],
      [0.29, 182, 0],
      [0.19, 232, 64],
      [0.16, 255, 240],
      [0.1, 239, 182],
      [0.084, 180, 15],
      [0.05, 123, 0],
    ]) {
      ctx.strokeStyle = "rgb(" + r + ",255," + b + ")";
      ctx.lineWidth = size;
      ctx.beginPath();
      for (const curve of roads) {
        ctx.moveTo(curve[0].x, curve[0].z);
        for (const p of curve.slice(1)) ctx.lineTo(p.x, p.z);
      }
      ctx.stroke();
    }
  }
  return {
    height,
    travel,
    paint,
    nearRoute,
    nearLot,
    crossings,
    roads,
    lots,
    routes,
  };
}

// Rendering and tactical sight use the same footprints and road elevations.
export const houseSizes = [
  [0.584, 0.274, 0.381, 0.187],
  [0.492, 0.473, 0.37, 0.156],
  [0.583, 0.278, 0.414, 0.236],
];

export function mapGround(tiles, world, axial, neighbours, noise) {
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const points = tiles.map((t) => ({
    ...world(t.q, t.r),
    t,
    land: t.type !== "river",
    near: [],
  }));
  const byKey = new Map(points.map((p) => [p.t.key, p]));
  const lookup = (q, r) => byKey.get(q + "," + r);
  for (const p of points)
    p.near = [
      p,
      ...neighbours(p.t.q, p.t.r)
        .map((a) => lookup(a.q, a.r))
        .filter(Boolean),
    ];
  const origin=world(0,0), next=world(1,0);
  const ratio=Math.hypot(next.x-origin.x,next.z-origin.z)/(Math.sqrt(3)*1.22);
  const mapScale=Math.abs(ratio-1)<1e-6 ? 1 : ratio || 1;
  function nearest(x, z) {
    const a = axial(x, z);
    return lookup(a.q, a.r);
  }
  function baseHeight(x, z, p = nearest(x, z)) {
    if (!p) return 0.24;
    let w = 0,
      y = 0;
    for (const b of p.near) {
      const r2 = (b.x - x) ** 2 + (b.z - z) ** 2;
      const f = ease((2.75 - r2 / (mapScale * mapScale)) * 0.47);
      y += f * (b.land ? b.t.height : -0.06);
      w += f;
    }
    const ripple =
      Math.sin(x * 5 + Math.cos(z * 4)) * Math.sin(z * 3 + x) * 0.021 +
      Math.sin(13 * x + z * 3) * 0.012 +
      0.007 * Math.sin(z * 19 + x * 16);
    return (
      y / (w || 1) + ripple * clamp(2 * (Math.hypot(p.x - x, p.z - z) - 0.49))
    );
  }
  return { points, nearest, ground: landscape(points, nearest, baseHeight, noise, mapScale) };
}
