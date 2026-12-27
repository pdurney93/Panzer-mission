// Iron Front adapter. The kernels don't know about rendering or mission IDs.
import { mapGround } from "./landscape.js";
import { rulesFor } from "./simulation/rules.js";
import {
  spacing,
  indirect,
  firingLine,
  footprint,
  capacity,
  admits,
  cost,
  protection,
  flight,
  blast,
  commandLag,
  weatherStep,
} from "./simulation/physics.js";
export { footprint, capacity };
export function newField(theatre, overrides) {
  const rules = rulesFor(theatre, overrides);
  return {
    rules,
    he: rules.he,
    smoke: rules.smoke,
    wind: rules.wind,
    wetness: rules.wetness,
    pending: null,
    revision: 0,
  };
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const posts = [
  [0, 0],
  [-0.58, -0.31],
  [0.58, 0.31],
  [-0.35, 0.54],
  [0.35, -0.54],
  [-0.7, 0.14],
  [0.7, -0.14],
];
const key = (u) => u.q + "," + u.r;
export class Operations {
  constructor(engine, api) {
    this.e = engine;
    this.api = api;
    this.env = engine.state.field;
    // Use exactly the same deck axes and wall clearances as the terrain mesh.
    this.ground = mapGround(
      engine.state.tiles,
      api.world,
      api.axial,
      api.adjacent,
      api.noise,
    ).ground;
    this.rules = this.env.rules;
    this.metres = spacing(this.rules) / Math.sqrt(3) / api.radius;
    for (const t of engine.state.tiles) {
      t.damage ??= 0;
      if (
        t.type === "clear" &&
        !t.road &&
        !t.hedge &&
        t.height > 0.21 &&
        Math.abs(t.q * 37 + t.r * 53 + engine.state.seed) % 11 === 0
      )
        t.hedge = { angle: Math.PI * (0.5 + ((t.q - t.r) % 6) / 3) };
    }
    for (const u of engine.getAliveUnits()) {
      u.parts ??= [];
      u.fatigue ??= 0;
      u.stress ??= 0;
      if (u.cls !== "infantry") delete u.team;
      if (u.cls === "infantry" && !u.team) {
        const roles = this.rules.roles;
        u.team = Array.from({ length: u.maxStrength }, (_, i) => ({
          role: roles[(i + u.id) % u.maxStrength] || "rifle",
          status: i < u.strength ? "fit" : "lost",
        }));
      }
      if (u.team) {
        u.team.forEach((m, i) => {
          if (i >= u.strength && m.status === "fit") m.status = "lost";
        });
        u.line ??= firingLine(u.team);
      }
      u.scatter = this.rules.dispersion * spacing(this.rules);
      if (!u.post || u.post.tile !== key(u)) this.place(u);
      this.refresh(u);
    }
  }
  random() {
    return this.api.random(this.e.state);
  }
  tile(u) {
    return this.e.getTileAt(u.q, u.r);
  }
  units(t) {
    return this.e.getUnitsAt(t.q, t.r);
  }
  limit(t) {
    return protection(t, this.api.base[t.type].maxEntrenchment);
  }
  canEnter(u, t, planning = false) {
    const others = this.units(t).filter(
      (v) => !planning || v.side === u.side || this.e.canSideSeeUnit(u.side, v),
    );
    if (u.amphibious && t.type === "river" && t.damage >= 4)
      t = { ...t, bridge: false };
    return admits(t, u, others, this.rules);
  }
  canReserve(u, t, orders) {
    const occupants = this.e
      .getAliveUnits(u.side)
      .filter((v) => (orders.get(v.id)?.destination ?? key(v)) === t.key);
    if (u.amphibious && t.type === "river" && t.damage >= 4)
      t = { ...t, bridge: false };
    return admits(t, u, occupants, this.rules);
  }
  cost(u, t, base) {
    return cost(base, t, u, this.env, this.rules);
  }
  place(u) {
    const t = this.tile(u),
      other = this.units(t).filter((v) => v !== u && v.post?.tile === t.key);
    const deck = t.bridge && this.ground.crossings.find((b) => b.key === t.key);
    const options = deck
      ? [0, 0.58, -0.58].map((d) => [d * deck.dx, d * deck.dz])
      : [...posts];
    if (t.hedge && t.damage < 3 && u.team)
      options.unshift([
        0.53 * Math.sin(t.hedge.angle),
        0.53 * Math.cos(t.hedge.angle),
      ]);
    const centre = this.api.world(t.q, t.r);
    const vacant = options.filter(([x, z]) =>
      other.every((v) => Math.hypot(x - v.post.x, z - v.post.z) > 0.4),
    );
    const [x, z] =
      vacant.find(
        ([x, z]) =>
          deck ||
          t.damage >= 3 ||
          !this.ground.nearLot(centre.x + x, centre.z + z, u.team ? 0.12 : 0.2),
      ) ??
      vacant[0] ??
      options[0];
    u.post = { x, z, tile: t.key };
  }
  enter(u, t) {
    this.place(u);
    u.fatigue = clamp(u.fatigue + (u.method === "leg" ? 2 : 1), 0, 10);
    if (u.method !== "leg" && t.hedge && t.damage < 3) this.damage(t, 3);
    this.refresh(u);
  }
  refresh(u) {
    const t = this.tile(u);
    u.entrenchment = Math.min(u.entrenchment, this.limit(t));
    const fit = (role) =>
      u.team?.some((m) => m.role === role && m.status === "fit");
    const lost = (role) => u.team?.some((m) => m.role === role) && !fit(role);
    u.comms = !(lost("radio") || lost("runner") || u.parts.includes("crew"));
    u.leader = !lost("leader");
    u.sheltered = !!(
      u.team &&
      ((t.hedge && t.damage < 3) || t.type === "town" || t.wrecks)
    );
    u.power =
      (1 - u.fatigue * 0.025) *
      (lost("gunner") ? 0.75 : 1) *
      (u.parts.includes("crew") ? 0.68 : 1);
    u.cover =
      (t.type === "town" || t.type === "forest" ? 1 - 0.05 * t.damage : 1) *
      (u.method === "leg"
        ? 1 +
          0.08 *
            Math.min(
              2,
              (t.wrecks || 0) +
                (t.hedge && t.damage < 3 ? 1 : 0) +
                (t.damage >= 2 ? 1 : 0),
            )
        : 1);
    if (t.fire) u.cover *= 0.8;
  }
  delay(u) {
    const hq = this.e.getAliveUnits(u.side).find((v) => v.leader && v.comms);
    return commandLag(
      hq ? this.api.distance(u, hq) : Infinity,
      u.suppression + u.stress,
      !u.comms || !u.leader,
      this.rules,
    );
  }
  repair(u) {
    const part = u.parts.shift();
    if (part === "tracks" || !part) u.immobilized = false;
    if (part) this.e.addLog(u.name + " repaired " + part + ".", "info");
    u.stress = Math.max(0, u.stress - 2);
    this.refresh(u);
  }
  recover(u) {
    u.fatigue = Math.max(0, u.fatigue - (u.movedThisTurn ? 1 : 4));
    u.stress = Math.max(0, u.stress - (u.leader ? 2 : 1));
    if (
      !u.movedThisTurn &&
      u.team?.some((m) => m.role === "medic" && m.status === "fit")
    ) {
      const patient = u.team.find((m) => m.status === "wounded");
      if (patient) {
        patient.status = "treated";
        u.stress = Math.max(0, u.stress - 1);
      }
    }
    this.refresh(u);
  }
  damage(t, n) {
    const before = t.damage;
    t.damage = Math.min(4, before + n);
    if (t.bridge && t.damage === 4 && this.units(t).length) t.damage = 3;
    if (t.damage === before) return;
    this.env.revision++;
    if (
      ["forest", "town"].includes(t.type) &&
      this.random() < this.rules.fireChance &&
      this.e.state.weather !== "rain"
    ) {
      t.fire = 3;
      t.smoke = 3;
    }
    for (const u of this.units(t)) this.refresh(u);
    this.e.invalidateVision();
  }
  point(u) {
    const p = this.api.world(u.q, u.r);
    return {
      x: (p.x + (u.post?.x || 0)) * this.metres,
      z: (p.z + (u.post?.z || 0)) * this.metres,
      y: u.method === "leg" ? 1.25 : 1.9,
    };
  }
  trace(a, b) {
    const obstacles = this.e
      .getAliveUnits()
      .filter((v) => v !== a && v !== b)
      .map((v) => ({
        ...this.point(v),
        top: v.method === "leg" ? 1.6 : 2.5,
        radius: v.method === "leg" ? 1.1 : 1.8,
        id: v.id,
      }));
    return flight(this.point(a), this.point(b), obstacles, this.rules);
  }
  strike(a, b, support, events, resolve) {
    const area = support || a.cls === "artillery";
    const path = area ? null : this.trace(a, b);
    const victim = this.e.getUnit(path?.hit) ?? b;
    const t = this.tile(victim),
      post = victim.post,
      start = events.length;
    const result = resolve(victim);
    const ev = events.slice(start).find((e) => e.type === "strike");
    if (!ev) return result;
    Object.assign(ev, {
      post: a.post,
      targetPost: post,
      flight: path?.seconds,
    });
    if (victim !== b && (victim.side === 0 || this.e.canSideSeeUnit(0, victim)))
      this.e.addLog(
        "Intervening unit in line of fire — " + victim.name + ".",
        "combat",
      );
    if (
      area ||
      (a.method !== "leg" && ev.outcome !== "ricochet" && ev.outcome !== "miss")
    )
      this.damage(t, area ? 2 : 1);
    ev.damage = t.damage;
    this.losses(victim, ev, t, events);
    if (area) this.blastAt(t, post, events, victim);
    return result;
  }
  losses(u, ev, t, events) {
    u.stress = clamp(u.stress + ev.casualties, 0, 6);
    if (u.team)
      for (let i = u.strength; i < u.team.length; i++) {
        const m = u.team[i];
        if (m.status !== "fit") continue;
        m.status = this.random() < 0.4 ? "wounded" : "killed";
        m.dropped = key(t);
        (t.drops ??= []).push({ role: m.role, unit: u.id, slot: i });
      }
    if (u.method !== "leg") {
      if (u.strength <= 0) {
        t.wrecks = (t.wrecks || 0) + 1;
        this.env.revision++;
        u.bailed = this.random() < 0.45;
        if (
          u.bailed &&
          (u.side === 0 || this.e.getVisibleHexes(0).has(t.key))
        ) {
          this.e.addLog(u.name + " crew abandons the wreck.", "combat");
          t.survivors = (t.survivors || 0) + 1;
        }
        if (!u.bailed && u.ammo > 0 && this.random() < 0.6) {
          t.fire = 3;
          t.smoke = 3;
          ev.cookoff = true;
          this.blastAt(t, ev.targetPost, events, u);
        }
      } else if (
        ev.immobilized ||
        ev.outcome === "penetration" ||
        ev.casualties >= 2
      ) {
        const remaining = this.rules.parts.filter((p) => !u.parts.includes(p));
        const part = ev.immobilized
          ? "tracks"
          : remaining[Math.floor(this.random() * remaining.length)];
        if (part && !u.parts.includes(part)) {
          u.parts.push(part);
          if (part === "tracks") {
            u.immobilized = true;
            u.movementLeft = 0;
            ev.immobilized = true;
          }
          if (u.side === 0 || this.e.canSideSeeUnit(0, u))
            this.e.addLog(u.name + " — " + part + " damaged.", "combat");
        }
      }
    }
    this.refresh(u);
    if (ev.targetId === u.id && key(u) === t.key)
      ev.targetEntrenchmentAfter = u.entrenchment;
    for (const v of this.units(t)) this.refresh(v);
    this.e.invalidateVision();
  }
  blastAt(t, post, events, except, roundIndex) {
    const centre = post ?? { x: 0, z: 0 };
    for (const u of this.units(t)) {
      if (u === except || u.strength <= 0) continue;
      const d =
        Math.hypot(u.post.x - centre.x, u.post.z - centre.z) * this.metres;
      const effect = blast(
        d,
        u.method === "leg" ? 0 : 1.3,
        u.entrenchment,
        this.rules,
      );
      if (effect <= 0) continue;
      const casualties = Math.min(
        u.strength,
        Math.floor(effect * 3 + this.random()),
      );
      u.strength -= casualties;
      u.suppression = u.strength
        ? Math.min(10, u.suppression + Math.ceil(effect * 5))
        : 0;
      const ev = {
        type: "strike",
        to: t.key,
        targetId: u.id,
        targetPost: u.post,
        casualties,
        targetSuppressionAfter: u.suppression,
        targetEntrenchmentAfter: u.entrenchment,
        support: true,
        sourceVisible: false,
        collateral: true,
        roundIndex,
        outcome: casualties ? "hit" : "suppress",
      };
      if (u.side === 0 || this.e.getVisibleHexes(0).has(t.key)) events.push(ev);
      if (!u.strength) {
        this.e.state.stats[u.side ? "enemiesDestroyed" : "unitsLost"]++;
        if (events.includes(ev))
          events.push({
            type: "destroyed",
            unitId: u.id,
            position: t.key,
            casualties,
          });
      }
      this.losses(u, ev, t, events);
    }
  }
  request(id, destination, kind) {
    const u = this.e.getUnit(id),
      t = this.e.getTile(destination);
    if (this.e.state.status !== "active") return "Battle finished";
    if (this.env.pending || !["he", "smoke"].includes(kind) || !this.env[kind])
      return "Battery unavailable";
    if (
      !u ||
      u.side !== 0 ||
      !u.strength ||
      !u.comms ||
      this.e.state.activeSide !== 0
    )
      return "No observer link";
    if (
      !t ||
      this.api.distance(u, t) > this.e.effectiveSpotting(u) ||
      !this.e.lineClear(u, t)
    )
      return "Observer needs a clear view of the target";
    this.env.pending = {
      kind,
      destination,
      id,
      at: Math.min(9, this.rules.callTime + this.delay(u)),
    };
    this.env[kind]--;
    return null;
  }
  cancel() {
    if (this.env.pending) this.env[this.env.pending.kind]++;
    this.env.pending = null;
  }
  pulse(p, events) {
    const m = this.env.pending;
    if (!m || p < m.at) return;
    const u = this.e.getUnit(m.id),
      t = this.e.getTile(m.destination);
    this.env.pending = null;
    const corrected =
      u.strength &&
      u.comms &&
      this.api.distance(u, t) <= this.e.effectiveSpotting(u) &&
      this.e.lineClear(u, t);
    this.e.addLog(
      "Off-map " +
        m.kind.toUpperCase() +
        " · " +
        t.key +
        (corrected ? "" : " · observer link lost, wider scatter"),
      "combat",
    );
    this.e.state.stats.supportShots++;
    const near = this.api
      .adjacent(t.q, t.r)
      .map((p) => this.tile(p))
      .filter(Boolean);
    for (let n = 0; n < this.rules.rounds; n++) {
      const {
        tile: hit,
        x,
        z,
      } = indirect(t, near, corrected, () => this.random(), this.rules);
      const post = { x: x / this.metres, z: z / this.metres };
      events.push({
        type: "strike",
        sourceVisible: false,
        observerId: u.id,
        offmap: m.kind,
        to: hit.key,
        targetPost: post,
        support: true,
        casualties: 0,
        outcome: "hit",
        roundIndex: n,
      });
      if (m.kind === "smoke") hit.smoke = 4;
      else {
        this.damage(hit, 1);
        events.at(-1).damage = hit.damage;
        this.blastAt(hit, post, events, null, n);
      }
    }
    this.e.invalidateVision();
    this.e.refreshVision(0);
    this.e.evaluateResult(events);
  }
  snapshot() {
    return this.e.state.tiles
      .filter((t) => t.damage || t.fire || t.smoke)
      .map(({ key, damage, smoke, fire }) => ({ key, damage, smoke, fire }));
  }
  advance() {
    for (const t of this.e.state.tiles)
      if (t.fire) {
        this.damage(t, 1);
        for (const u of this.units(t))
          u.suppression = Math.min(10, u.suppression + 2);
      }
    weatherStep(
      this.env,
      this.e.state.tiles,
      (t, d) => this.tile(this.api.adjacent(t.q, t.r)[d]),
      () => this.random(),
      this.e.state.weather === "rain",
      this.rules,
    );
    for (const u of this.e.getAliveUnits()) this.refresh(u);
    this.e.invalidateVision();
  }
}
