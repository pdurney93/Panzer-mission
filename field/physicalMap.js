import { periodUnits } from "./theatre.js";
// Adapter from Iron Front's compressed map to the portable metre-space solver.
// Ground height and object height follow the mesh scale. Horizontal positions
// and distances follow scenario area. Neither depends on detail level or zoom.
import { eyePoints, silhouette } from "./simulation/metric.js";
import { houseSizes } from "./landscape.js";
import { footprints as profiles, worldMetre } from "./scale.js";
import { SurfaceIndex, flight, sweep } from "./simulation/physics.js";

export class PhysicalMap {
  constructor(ops) {
    this.ops = ops;
    const { metres, ground } = ops;
    this.height = (x, z) => ground.travel(x / metres, z / metres) / worldMetre;
    this.buildings = new SurfaceIndex(
      ground.lots.map((lot, i) => {
        const [width, height, length] = houseSizes[lot.kind];
        const x = lot.x * metres,
          z = lot.z * metres;
        const tile = this.tile({ x, z }),
          base = lot.y / worldMetre;
        return {
          kind: "building",
          id: "building-" + i,
          x,
          z,
          yaw: lot.rot,
          halfWidth: (width * lot.s * metres) / 2,
          halfLength: (length * lot.s * metres) / 2,
          base: base - 0.45,
          top: base + (height * lot.s) / worldMetre,
          tile,
        };
      }),
    );
  }
  tile(p) {
    const { api, metres } = this.ops;
    return this.ops.tile(api.axial(p.x / metres, p.z / metres));
  }
  post(p, tile) {
    const { api, metres } = this.ops;
    const centre = api.world(tile.q, tile.r);
    return { x: p.x / metres - centre.x, z: p.z / metres - centre.z };
  }
  point(u, post = u.post, lift = u.method === "leg" ? 1.3 : 1.9) {
    const { metres, api } = this.ops;
    const centre = api.world(u.q, u.r);
    const x = (centre.x + (post?.x || 0)) * metres,
      z = (centre.z + (post?.z || 0)) * metres;
    return { x, z, y: this.height(x, z) + lift };
  }
  walls(a, b) {
    return this.buildings.between(a, b).map((w) => {
      const level = w.tile?.damage || 0;
      if (level < 2) return w;
      const fraction = level === 2 ? 0.63 : level === 3 ? 0.19 : 0.09;
      return { ...w, top: w.base + (w.top - w.base) * fraction };
    });
  }
  sight(from, to) {
    const a = this.point(from);
    const b = this.point(to, to.post, to.method === "leg" ? 1.3 : to.method ? 1.9 : 2.1);
    if (!this.ops?.rules?.metricGeometry || !to.method || !from.method)
      return this.clearRay(a,b);
    const body = to.method === "leg" ? null : this.body(to);
    const target = body ? this.point(to,to.post,body.top-body.base-.17) : b;
    return this.observers(from).some(eye => this.clearRay(eye,target) || this.clearRay(eye,b));
  }
  observers(unit) {
    const origin = this.point(unit,unit.post,0);
    const yaw = this.ops.api.yaw(unit);
    if (unit.team && unit.line) {
      const seats=unit.line.flatMap((seat,i) => unit.team[i]?.status === "fit"
        ? [{...seat,height:unit.sheltered || unit.suppression >= 5 ? 1.08 : 1.55}] : []);
      const eyes=eyePoints(origin,yaw,seats);
      for(const eye of eyes) eye.y+=this.height(eye.x,eye.z)-origin.y;
      return eyes;
    }
    if (unit.method === "leg") return [this.point(unit)];
    const deck=profiles[unit.archetype]?.[3] ?? 1.6;
    const seats=[{x:.35,z:.18,height:deck+.54},{x:-.42,z:1.16,height:deck-.28}];
    if (unit.crew?.some(s=>s.role==="driver" && s.status!=="fit")) seats.pop();
    if (unit.parts?.includes("crew") || unit.crew?.some(s=>s.role==="commander" && s.status!=="fit")) seats.shift();
    if (!seats.length) seats.push({x:0,z:0,height:deck+.12});
    return eyePoints(origin,yaw,seats);
  }
  exposure(shooter,target) {
    if (!this.ops.rules.metricGeometry || target.method === "leg") return null;
    const a=this.point(shooter), body=this.body(target);
    return silhouette({x:body.x,z:body.z,y:body.base},body.top-body.base,
      b=>this.clearRay(a,b));
  }
  clearRay(a,b) {
    // Wall heights change during a turn. Only reuse terrain samples, and
    // only for identical endpoints on the same immutable ground mesh.
    if (sweep(a,b,0,this.walls(a,b)).kind !== undefined) return false;
    const key = [a.x,a.y,a.z,b.x,b.y,b.z].join("/");
    const cache = this.terrainSight ??= new Map();
    if (cache.has(key)) return cache.get(key);
    const clear = sweep(a,b,0,[],this.height).kind === undefined;
    if (cache.size >= 32768) cache.clear();
    cache.set(key,clear);
    return clear;
  }
  body(u) {
    const { x, y: base, z } = this.point(u, u.post, 0);
    if (u.method === "leg")
      return {
        x,
        z,
        base,
        top: base + 1.65,
        radius: 1.15,
        id: u.id,
        kind: "unit",
      };
    const [length, width, , deck] = profiles[u.archetype] ?? [
      4.5, 2.1, 4.5, 1.6,
    ];
    // Existing scenarios retain their original footprint. The experimental
    // metric profile expresses vehicle dimensions directly in metres.
    const scale = this.ops.rules.metricGeometry === 1 ? 1 : worldMetre * this.ops.metres;
    return {
      x,
      z,
      base,
      top: base + deck + (u.strength > 0 ? 0.65 : 0.15),
      id: u.id,
      kind: u.strength > 0 ? "unit" : "wreck",
      yaw: this.ops.api.yaw(u),
      halfWidth: (width * scale) / 2,
      halfLength: (length * scale) / 2,
    };
  }
  trace(shooter, target, preview = false) {
    const { e, rules } = this.ops;
    const a = this.point(shooter),
      b = this.exposure(shooter,target)?.aim ?? this.point(target);
    const objects = this.walls(a, b);
    for (const u of e.state.units) {
      if (u.id === shooter.id || u.id === target.id) continue;
      if (
        u.strength <= 0 &&
        (u.method === "leg" || !u.post || !this.ops.tile(u)?.wrecks)
      )
        continue;
      if (
        preview &&
        u.side !== shooter.side &&
        !e.canSideSeeUnit(shooter.side, u) &&
        !(
          u.strength <= 0 &&
          e.getVisibleHexes(shooter.side).has(this.ops.tile(u).key)
        )
      )
        continue;
      objects.push(this.body(u));
    }
    const muzzleSpeed =
      shooter.muzzleSpeed ??
      rules.speeds?.[shooter.archetype] ??
      periodUnits[shooter.archetype]?.velocity ?? rules.velocity;
    return flight(a, b, objects, { ...rules, muzzleSpeed }, this.height);
  }
  transmission(a, b, except) {
    const objects = this.walls(a, b);
    for (const u of this.ops.e.state.units)
      if (
        u !== except &&
        u.strength <= 0 &&
        u.method !== "leg" &&
        u.post &&
        this.ops.tile(u)?.wrecks
      )
        objects.push(this.body(u));
    const { kind } = sweep(a, b, 0, objects, this.height);
    return kind === "building"
      ? 0.18
      : kind === "ground"
        ? 0.25
        : kind === "wreck"
          ? 0.42
          : 1;
  }
}
