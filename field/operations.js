import { directFireMetres } from "./data/engagement.js";
import { checkBreech, firingDelay } from "./simulation/service.js";
// Iron Front adapter. The kernels don't know about rendering or mission IDs.
import { profiles, vehicleTonnes } from "./scale.js";
import { canCross, sweptHull, reserveLeg, pivotHits, bridgeRails, routeHits } from "./simulation/motion.js";
import { apShare } from "./data/ammunition.js";
import { prepareRack } from "./simulation/ammunition.js";
import { stations } from "./data/crew.js";
import { commandPost, aidTarget, crewHit, crewState } from "./simulation/personnel.js";
import { PhysicalMap } from "./physicalMap.js";
import { mapGround } from "./landscape.js";
import { rulesFor } from "./simulation/rules.js";
import {
  spacing, shellHole, inShellCover,
  indirect,
  firingLine,
  footprint,
  capacity,
  admits,
  cost,
  protection,
  blastField,
  gradeCost,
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
    this.map = new PhysicalMap(this);
    this.rails=new Map(this.ground.crossings.map(c=>[c.key,bridgeRails(
      c.x*this.metres,c.z*this.metres,c.rot,c.half*this.metres,engine.getTile(c.key)?.clearWidth
    )]));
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
      if(this.rules.metricGeometry)prepareRack(u,(this.rules.apShare ?? apShare)[u.archetype]);
      if (this.rules.metricGeometry && u.method!=="leg" && !u.crew) {
        const roles=(this.rules.crewStations ?? stations)[u.archetype];
        if (roles?.length) u.crew=roles.map(role=>({role,status:"fit"}));
      }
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
      const reach=(this.rules.directFireMetres ?? directFireMetres)[u.archetype];
      if(this.rules.metricGeometry && this.rules.longRange && Number.isFinite(reach) && reach>0) {
        u.directMetres=reach;
        u.sightSectors=u.cls==="recon" ? 15 : 11;
      } else {
        delete u.directMetres;
        delete u.sightSectors;
      }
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
  // A short local order uses the actual post and keeps the hull facing.
  shiftPost(u, metres, planning=false) {
    if (!this.rules.metricGeometry || !u?.post || ![-8,8].includes(metres) ||
        u.strength<=0 || u.immobilized || this.tile(u)?.bridge) return null;
    const yaw=this.api.yaw(u), a=this.map.point(u,u.post,0);
    const post={tile:key(u), x:u.post.x+Math.sin(yaw)*metres/this.metres,
      z:u.post.z+Math.cos(yaw)*metres/this.metres};
    const b=this.map.point(u,post,0);
    if (Math.hypot(post.x,post.z)*this.metres>27 || Math.abs(b.y-a.y)>2.5) return null;
    const [length,width]=u.method==="leg" ? [2,4] : profiles[u.archetype] ?? [4.5,2.1];
    const obstacles=this.map.buildings.between(a,b,5).filter(w=>!(w.tile?.damage>=3));
    for (const v of this.e.state.units) {
      if (v.id===u.id || !v.post || (v.strength<=0 && (v.method==="leg" || !this.tile(v)?.wrecks))) continue;
      if (planning && v.side!==u.side && !this.e.canSideSeeUnit(u.side,v)) continue;
      const body=this.map.body(v);
      obstacles.push(body.radius ? {...body,halfWidth:body.radius,halfLength:body.radius} : body);
    }
    return obstacles.some(w=>sweptHull(a,b,width,length,w)) ? null : post;
  }
  supports(u, t) {
    if (!t.bridge || !this.rules.metricGeometry || u.method === "leg") return true;
    if (u.amphibious && t.damage >= 4) return true;
    return canCross(t, {
      width: profiles[u.archetype]?.[1] ?? 2.1,
      tonnes: u.tonnes ?? vehicleTonnes[u.archetype] ?? 12,
    });
  }
  canPivot(u,facing) {
    if (!this.rules.metricGeometry || u.method==="leg") return true;
    const body=this.map.body(u), yaw=this.api.yaw({...u,facing});
    if (this.tile(u)?.bridge) return false;
    const near=this.map.buildings.between(body,body,Math.hypot(body.halfWidth,body.halfLength));
    if (near.some(w=>!(w.tile?.damage>=3) && pivotHits(body,yaw,w))) return false;
    return !this.e.state.units.some(v=>v.id!==u.id && v.method!=="leg" && v.post &&
      (v.strength>0 || this.tile(v)?.wrecks) && this.api.distance(u,v)<=1 &&
      pivotHits(body,yaw,this.map.body(v)));
  }
  // Resolve the actual arrival post at execution, after higher-priority
  // movers have claimed their places. Traverse the same polyline as playback.
  travelDistance(u,to) {
    const from=this.tile(u), arriving={...u,q:to.q,r:to.r};
    this.place(arriving);
    const curve=this.ground.routes.get(from.key+"/"+to.key);
    const path=curve?.length>2 ? curve : [this.api.world(from.q,from.r),this.api.world(to.q,to.r)];
    let length=0, prev;
    for(const [i,p] of path.entries()) {
      const post=i===0 ? u.post : i===path.length-1 ? arriving.post : null;
      const x=p.x+(post?.x??0),z=p.z+(post?.z??0);
      const y=path.length>2 || (i===0?from:to).bridge ? this.ground.travel(p.x,p.z) : (i===0?from:to).height;
      if (prev) length+=Math.hypot(x-prev.x,y-prev.y,z-prev.z);
      prev={x,y,z};
    }
    return length*this.metres;
  }
  clearRoute(u, from, to, executing = false, window = null) {
    if (!this.rules.metricGeometry || u.method === "leg" || !from || from === to) return true;
    const [length,width] = profiles[u.archetype] ?? [4.5,2.1];
    const route = this.ground.routes.get(from.key + "/" + to.key);
    const points = route?.length > 2 ? [...route] :
      [this.api.world(from.q,from.r),this.api.world(to.q,to.r)];
    const start = points[0], end = points.at(-1);
    if (from.key === u.post?.tile)
      points[0] = {x:start.x+u.post.x, z:start.z+u.post.z};
    if (executing) {
      const next = {...u,q:to.q,r:to.r};
      this.place(next);
      points[points.length-1] = {x:end.x+next.post.x,z:end.z+next.post.z};
    }
    const traffic = [];
    for (const v of this.e.state.units) {
      if (v.id === u.id || v.method === "leg" || !v.post) continue;
      if (v.strength > 0 ? !executing : !this.tile(v)?.wrecks) continue;
      traffic.push(this.map.body(v));
    }
    const metres = points.map((p,i) => {
      const terrain=points.length>2 || (i===0?from:to).bridge;
      const original=route?.length>2 ? route[i] : i===0 ? start : end;
      const y=terrain ? this.ground.travel(original.x,original.z) : (i===0?from:to).height;
      return {x:p.x*this.metres,z:p.z*this.metres,y:y*this.metres};
    });
    for (const t of [from,to]) {
      if (!t.bridge || t.damage>=4) continue;
      const rails=this.rails.get(t.key);
      if (!route || !rails || rails.some(rail=>routeHits(metres,width,length,rail))) return false;
    }
    for (let i=1;i<metres.length;i++) {
      const a=metres[i-1], b=metres[i];
      const walls=this.map.buildings.between(a,b,Math.hypot(length,width)/2);
      if (walls.some(w => !(w.tile?.damage >= 3) && sweptHull(a,b,width,length,w)) ||
          traffic.some(v => sweptHull(a,b,width,length,v))) return false;
    }
    return !window || reserveLeg(window.book,u.id,metres,width,length,window.start,window.end,window.ramp);
  }
  reserveShift(u,post,window) {
    if (u.method==="leg") return true;
    const [length,width] = profiles[u.archetype] ?? [4.5,2.1];
    return reserveLeg(window.book,u.id,[this.map.point(u),this.map.point(u,post)],width,length,window.start,window.end,window.ramp);
  }
  canEnter(u, t, planning = false) {
    if (!this.supports(u,t)) return false;
    const others = this.units(t).filter(
      (v) => !planning || v.side === u.side || this.e.canSideSeeUnit(u.side, v),
    );
    if (u.amphibious && t.type === "river" && t.damage >= 4)
      t = { ...t, bridge: false };
    return admits(t, u, others, this.rules);
  }
  canReserve(u, t, orders) {
    if (!this.supports(u,t)) return false;
    const occupants = this.e
      .getAliveUnits(u.side)
      .filter((v) => (orders.get(v.id)?.destination ?? key(v)) === t.key);
    if (u.amphibious && t.type === "river" && t.damage >= 4)
      t = { ...t, bridge: false };
    return admits(t, u, occupants, this.rules);
  }
  cost(u, t, base, from = this.tile(u)) {
    const travel = cost(base, t, u, this.env, this.rules);
    if (travel < 20 && (!this.supports(u,t) || !this.clearRoute(u,from,t))) return 99;
    if (
      travel >= 20 ||
      !from ||
      from.bridge ||
      t.bridge ||
      t.type === "river" ||
      from.type === "river" ||
      (t.road && from.road) ||
      this.api.distance(from, t) !== 1
    )
      return travel;
    const a = this.map.point(from, null, 0),
      b = this.map.point(t, null, 0);
    const grade = (b.y - a.y) / Math.hypot(b.x - a.x, b.z - a.z);
    return Math.min(99, travel + gradeCost(grade, u.method, this.env.wetness));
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
    if (u.team && !deck && t.type === "clear")
      for (const h of t.shellHoles ?? [])
        if (Math.hypot(h.x,h.z)<=24) options.unshift([h.x/this.metres,h.z/this.metres]);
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
  enter(u, t, local) {
    if (local) u.post=local;
    else this.place(u);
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
    const staff=crewState(u.crew);
    u.comms = staff.link && !(lost("radio") || lost("runner") || u.parts.includes("crew"));
    u.leader = staff.commander && !lost("leader");
    const crater = u.method === "leg" && inShellCover(t,u.post,this.metres);
    u.sheltered = !!(
      u.team &&
      (crater || (t.hedge && t.damage < 3) || t.type === "town" || t.wrecks)
    );
    u.power =
      staff.power * (1 - u.fatigue * 0.025) *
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
    if (crater) u.cover *= 1.12;
    if (t.fire) u.cover *= 0.8;
  }
  delay(u) {
    const group=this.e.getAliveUnits(u.side);
    const hq = this.rules.metricGeometry ? commandPost(group) : group.find(v=>v.leader && v.comms);
    return commandLag(
      hq ? this.api.distance(u, hq) : Infinity,
      u.suppression + u.stress,
      !u.comms || !u.leader,
      this.rules,
    );
  }
  stoppage(u) {
    return firingDelay(u,this.e.state.round,this.e.wegoSecond??0);
  }
  afterFiring(u) {
    if(!this.rules.metricGeometry || this.e.wegoSecond==null)return;
    const delay=checkBreech(u,this.e.state.seed,this.e.state.round,this.e.wegoSecond,this.rules.stoppageRate);
    if(delay && u.side===0)this.e.addLog(u.name+" · clearing weapon stoppage ("+delay+"s).","info");
  }
  repair(u) {
    delete u.service;
    const part = u.parts.shift();
    if (part === "tracks" || !part) u.immobilized = false;
    if (part) this.e.addLog(u.name + " repaired " + part + ".", "info");
    u.stress = Math.max(0, u.stress - 2);
    this.refresh(u);
  }
  recover(u) {
    u.fatigue = Math.max(0, u.fatigue - (u.movedThisTurn ? 1 : 4));
    u.stress = Math.max(0, u.stress - (u.leader ? 2 : 1));
    const patient=aidTarget(u,this.rules.metricGeometry ? this.e.state.units : [u],key(u));
    if(patient) {
      patient.member.status="treated";
      patient.member.treatedBy=u.id;
      u.stress=Math.max(0,u.stress-1);
      if(u.side===0 && patient.unit!==u)
        this.e.addLog(u.name+" treats a casualty from "+patient.unit.name+".","info");
    }
    this.refresh(u);
  }
  impact(t,post,n,event) {
    if (this.rules.metricGeometry && shellHole(t,post,this.metres)) {
      if(event)event.excavated=true;
      this.env.revision++;
      for (const u of this.units(t)) this.refresh(u);
    }
    this.damage(t,n);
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
  trace(a, b, preview = false) {
    return this.map.trace(a, b, preview);
  }
  preview(a, b, forecast) {
    if (!forecast || a.cls === "artillery" || !forecast.canAttack)
      return forecast;
    const path = this.trace(a, b, true);
    if (path.unreachable)
      return {
        ...forecast,
        canAttack: false,
        reason: "Beyond ballistic range",
      };
    const text =
      path.kind === "unit"
        ? this.e.getUnit(path.hit).side === a.side
          ? "Friendly unit in line of fire"
          : "Another unit intercepts this shot"
        : path.kind
          ? "Shot intercepted by " + path.kind
          : Math.round(path.distance) +
            " m · " +
            path.seconds.toFixed(2) +
            " s flight";
    if (path.kind)
      Object.assign(forecast, {
        expectedDefenderLosses: 0,
        defenderRange: [0, 0],
        hitChance: 0,
        penetrationChance: undefined,
      });
    forecast.modifiers.unshift(text);
    return forecast;
  }
  strike(a, b, support, events, resolve, opportunity = false) {
    const area = support || a.cls === "artillery";
    const path = area ? null : this.trace(a, b);
    const visible = a.side === 0 || this.e.canSideSeeUnit(0, a);
    if (path?.unreachable) {
      if (visible)
        this.e.addLog(a.name + " cannot reach the target.", "combat");
      return {
        casualties: 0,
        suppression: 0,
        retreated: false,
        destroyed: false,
        outcome: "miss",
      };
    }
    const travel = path
      ? { flight: path.seconds, rise: path.rise, impactY: path.point.y }
      : null;
    if (path?.kind && path.kind !== "unit") {
      const tile =
        this.map.buildings.byId.get(path.hit)?.tile ??
        this.map.tile(path.point) ??
        this.tile(b);
      const post = this.map.post(path.point, tile);
      if (path.kind === "building" && a.method !== "leg") this.damage(tile, 1);
      const publicHit = visible || this.e.getVisibleHexes(0).has(tile.key);
      if (publicHit) {
        events.push({
          type: "strike",
          unitId: a.id,
          from: key(a),
          to: tile.key,
          post: a.post,
          targetPost: post,
          sourceVisible: visible,
          ammoAfter: a.ammo,
          casualties: 0,
          support: false,
          opportunity,
          outcome: "blocked",
          obstacle: path.kind,
          damage: tile.damage,
          ...travel,
        });
        this.e.addLog(
          (visible ? a.name + " — " : "") +
            "Shot stopped by " +
            path.kind +
            ".",
          "combat",
        );
      }
      return {
        casualties: 0,
        suppression: 0,
        retreated: false,
        destroyed: false,
        outcome: "blocked",
      };
    }
    const victim = path?.kind === "unit" ? this.e.getUnit(path.hit) : b;
    const t = this.tile(victim),
      post = victim.post,
      start = events.length;
    const result = resolve(victim);
    const ev = events.slice(start).find((e) => e.type === "strike");
    if (!ev) return result;
    Object.assign(ev, { post: a.post, targetPost: post }, travel);
    if (victim !== b) {
      ev.contactPost = this.map.post(path.point, t);
      if (victim.side === 0 || this.e.canSideSeeUnit(0, victim))
        this.e.addLog(
          "Intervening unit in line of fire — " + victim.name + ".",
          "combat",
        );
    }
    if (area) this.impact(t,post,2,ev);
    else if (a.method !== "leg" && ev.outcome !== "ricochet" && ev.outcome !== "miss")
      this.damage(t,1);
    ev.damage = t.damage;
    this.losses(victim, ev, t, events);
    if (area) this.blastAt(t, post, events, victim);
    return victim === b
      ? result
      : {
          casualties: 0,
          suppression: 0,
          retreated: false,
          destroyed: false,
          outcome: "intercepted",
        };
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
        const remaining = this.rules.parts.filter((p) => !u.parts.includes(p) &&
          (p!=="crew" || !u.crew || crewState(u.crew).count>1));
        const part = ev.immobilized
          ? "tracks"
          : remaining[Math.floor(this.random() * remaining.length)];
        if (part && !u.parts.includes(part)) {
          if (part==="crew" && u.crew) {
            const casualty=crewHit(u.crew,ev.facingZone,this.e.state.round);
            if (casualty && u.side===0)
              this.e.addLog(u.name+" — "+casualty.role+" wounded.", "combat");
          } else u.parts.push(part);
          if (part === "tracks") {
            u.immobilized = true;
            u.movementLeft = 0;
            ev.immobilized = true;
          }
          if ((part!=="crew" || !u.crew) && (u.side === 0 || this.e.canSideSeeUnit(0, u)))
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
    const origin = this.map.point(t, post, 0.5);
    const bodies = this.e
      .getAliveUnits()
      .filter((u) => u !== except)
      .map((u) => ({
        ...this.map.point(u, u.post, 0.9),
        id: u.id,
        cover: u.entrenchment,
        armour: u.method === "leg" ? 0 : 1.3,
      }));
    const hits = blastField(origin, bodies, this.rules, (a, b) =>
      this.map.transmission(a, b, except),
    );
    for (const { id, effect } of hits) {
      const u = this.e.getUnit(id);
      if (u.strength <= 0) continue;
      const victimTile = this.tile(u);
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
        to: victimTile.key,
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
      if (u.side === 0 || this.e.getVisibleHexes(0).has(victimTile.key))
        events.push(ev);
      if (!u.strength) {
        this.e.state.stats[u.side ? "enemiesDestroyed" : "unitsLost"]++;
        if (events.includes(ev))
          events.push({
            type: "destroyed",
            unitId: u.id,
            position: victimTile.key,
            casualties,
          });
      }
      this.losses(u, ev, victimTile, events);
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
    if (this.env.pending && !this.env.pending.ranging) this.env[this.env.pending.kind]++;
    this.env.pending = null;
  }
  pulse(p, events) {
    const m = this.env.pending;
    if (!m || p < m.at) return;
    const u = this.e.getUnit(m.id),
      t = this.e.getTile(m.destination);
    this.env.pending = null;
    // An HE mission spends its first shell on ranging. Fire for effect
    // follows one pulse later, so the observer can lose the link or sight.
    const ranging = this.rules.metricGeometry && m.kind==="he" &&
      !m.ranging && this.rules.rounds>1 && p<11;
    const corrected = !!(
      u?.strength &&
      u.comms &&
      this.api.distance(u, t) <= this.e.effectiveSpotting(u) &&
      this.e.lineClear(u, t) && (!m.ranging || m.ranging.observed));
    this.e.addLog(
      "Off-map " +
        m.kind.toUpperCase() +
        " · " +
        t.key +
        (ranging ? " · spotting round" :
          m.ranging && corrected ? " · adjusted fire" :
          corrected ? "" : " · uncorrected fire, wider scatter"),
      "combat",
    );
    if (!m.ranging) this.e.state.stats.supportShots++;
    const near = this.api
      .adjacent(t.q, t.r)
      .map((p) => this.tile(p))
      .filter(Boolean);
    for (let n = m.ranging ? 1 : 0; n < (ranging ? 1 : this.rules.rounds); n++) {
      const {
        tile: hit,
        x,
        z,
      } = indirect(t, near, corrected && !ranging, () => this.random(), this.rules);
      const post = { x: x / this.metres, z: z / this.metres };
      events.push({
        type: "strike",
        sourceVisible: false,
        observerId: m.id,
        ...(ranging ? {spottingRound:true} : m.ranging ? {adjusted:corrected} : {}),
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
        this.impact(hit,post,1,events.at(-1));
        events.at(-1).damage = hit.damage;
        this.blastAt(hit, post, events, null, n);
        if (ranging && this.e.state.status==="active") {
          const observed=corrected && u.strength>0 && u.comms &&
            this.api.distance(u,hit)<=this.e.effectiveSpotting(u) && this.e.lineClear(u,hit);
          this.env.pending={...m,at:p+1,ranging:{observed,impact:hit.key}};
        }
      }
    }
    this.e.invalidateVision();
    this.e.refreshVision(0);
    this.e.evaluateResult(events);
  }
  snapshot() {
    return this.e.state.tiles
      .filter((t) => t.damage || t.fire || t.smoke || t.shellHoles?.length)
      .map(({ key, damage, smoke, fire, shellHoles }) => ({
        key, damage, smoke, fire,
        ...(shellHoles ? {shellHoles:shellHoles.map(h=>({...h}))} : {}),
      }));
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
