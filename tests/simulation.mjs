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

import {
  SurfaceIndex,
  footprintInterval,
  sweep,
  blastField,
  gradeCost,
} from "../field/simulation/physics.js";

test("First contact respects width, tangents, rotated faces and stable ties", () => {
  const a = { x: 0, y: 2, z: 0 },
    b = { x: 10, y: 2, z: 0 };
  const narrow = { x: 5, z: 0, radius: 0.4, top: 4, id: 11 };
  const wide = { x: 6, z: 0, radius: 2, top: 4, id: 6 };
  for (const order of [
    [narrow, wide],
    [wide, narrow],
  ]) {
    const path = flight(a, b, order, base);
    assert.equal(path.hit, 6);
    assert.equal(path.point.x, 4);
  }
  assert.deepEqual(footprintInterval(a, b, { ...wide, z: 2 }), [0.6, 0.6]);
  const box = {
    x: 5,
    z: 0,
    halfWidth: 1,
    halfLength: 3,
    yaw: Math.PI / 2,
    top: 3,
    id: "W",
  };
  const index = new SurfaceIndex([box, { ...box, z: 10 }]);
  assert.equal(index.between(a, b).length, 1);
  assert.ok(Math.abs(sweep(a, b, 0, index.between(a, b)).point.x - 2) < 1e-8);
  assert.equal(
    sweep(a, b, 0, [
      { ...box, id: "b" },
      { ...box, id: "a" },
    ]).hit,
    "a",
  );
  assert.equal(sweep(a, b, 0, [{ ...box, base: 2.1 }]).hit, undefined);
  assert.deepEqual(new SurfaceIndex([]).between(a, b), []);
});

test("Trajectory crosses roofs within the footprint and stops at a crest", () => {
  const a = { x: 0, y: 1, z: 0 },
    b = { x: 100, y: 1, z: 0 };
  const roof = { x: 75, z: 0, radius: 20, id: "roof", top: 3 };
  const path = sweep(a, b, 12, [roof]);
  assert.equal(path.hit, "roof");
  assert.ok(path.point.x > 75 && path.point.x < 95);
  assert.ok(Math.abs(path.point.y - 3) < 1e-9);
  const crest = sweep(a, b, 0, [roof], (x) => (x < 30 ? 0 : 1.1));
  assert.equal(crest.kind, "ground");
  assert.ok(Math.abs(crest.point.x - 30) < 0.001);
  assert.equal(
    sweep(a, b, 12, [], (x) => (x >= 30 && x < 35 ? 2 : 0)).kind,
    undefined,
  );
});

test("Low arc preserves initial speed and flags unreachable shots", () => {
  const start = { x: 0, y: 4, z: 0 },
    end = { x: 300, y: 14, z: 0 };
  const shot = flight(start, end, [], { ...base, muzzleSpeed: 130 });
  const vy = 10 / shot.seconds + (base.gravity * shot.seconds) / 2;
  assert.ok(Math.abs(Math.hypot(300 / shot.seconds, vy) - 130) < 1e-8);
  assert.ok(shot.rise > 0);
  assert.equal(
    flight(start, end, [], { ...base, muzzleSpeed: 10 }).unreachable,
    true,
  );
  assert.throws(() => flight(start, end, [], { ...base, muzzleSpeed: 0 }));
});

test("Blast propagates by distance and exposure, with a stable victim order", () => {
  const centre = { x: 0, y: 0.5, z: 0 };
  const near = { x: 10, y: 0.5, z: 0, id: 2 };
  const inputs = [{ ...near, id: 6, z: 40 }, near, { ...near, id: 1 }];
  const exposed = (_, b) => (b.id === 2 ? 0.2 : 1);
  const hits = blastField(centre, inputs, base, exposed);
  assert.deepEqual(hits, blastField(centre, inputs.reverse(), base, exposed));
  assert.deepEqual(
    hits.map((h) => h.id),
    [1, 2],
  );
  assert.ok(Math.abs(hits[1].effect / hits[0].effect - 0.2) < 1e-8);
  assert.ok(gradeCost(0.2, "wheel", 3) > gradeCost(0.2, "track", 3));
  assert.ok(gradeCost(0.12, "wheel", 0) > gradeCost(-0.12, "wheel", 0));
});

import { commandPost, aidTarget } from "../field/simulation/personnel.js";
test("Command priority and succession survive reordered saves",()=>{
  const line={id:1,strength:6,leader:true,comms:true};
  const staff={...line,id:5,commandPriority:2};
  const relay={...line,id:3};
  assert.equal(commandPost([line,relay,staff]),staff);
  staff.comms=false;
  assert.equal(commandPost([staff,relay,line]),line);
  assert.equal(commandPost([staff]),null);
});
test("Aid reaches stranded friendly wounded but never replaces losses",()=>{
  const medic={id:3,side:0,strength:1,team:[{role:"bearer",status:"fit"}]};
  const casualty={status:"wounded",dropped:"5,6"};
  const squad={id:4,side:0,strength:0,team:[{status:"killed",dropped:"5,6"},casualty]};
  const enemy={...squad,id:1,side:1};
  assert.equal(aidTarget(medic,[enemy,squad],"5,6").unit,squad);
  assert.equal(aidTarget(medic,[squad],"6,5"),null);
  assert.equal(aidTarget({...medic,movedThisTurn:true},[squad],"5,6"),null);
  casualty.status="treated";
  assert.equal(aidTarget(medic,[enemy,squad],"5,6"),null);
  assert.equal(squad.strength,0);
});

import { plateResistance, rangeRating } from "../field/simulation/armour.js";
test("Scenario plate slope, wrapped aspect and metre range table",()=>{
  const plates={front:{mm:40,slope:60},side:{mm:30},rear:{mm:15}};
  assert.ok(Math.abs(plateResistance(plates,360)-80)<1e-8);
  assert.ok(plateResistance(plates,20)>80);
  assert.equal(plateResistance(plates,-90),30);
  assert.equal(plateResistance(plates,180),15);
  assert.equal(rangeRating([[50,80],[150,60],[300,0]],100),70);
  assert.throws(()=>rangeRating([[10,20],[10,10]],20));
  assert.throws(()=>plateResistance({front:{mm:40,slope:90}},0));
});

import {planSequence,formation,positionValue,engagementPriority} from "../field/simulation/doctrine.js";
test("Veteran plans stage covering fire and favour supported flanks",()=>{
  const gun={id:7,cls:"artillery",q:1,strength:8,ammo:2,suppression:0};
  const tank={...gun,id:2,cls:"tank",q:0,range:4,maxStrength:10};
  const section={...gun,id:4,cls:"infantry",q:0};
  assert.deepEqual(planSequence([section,tank,gun]).map(u=>u.id),[7,4,2]);
  const orders=[{unitId:7,targetId:10},{unitId:4,destination:"forward"}];
  const group=formation([gun,tank,section],orders,()=>({q:4}));
  const contacts=[{id:10,q:6,range:4}];
  const distance=(a,b)=>Math.abs(a.q-b.q);
  const score=(q,flank,unit=tank,fire=0)=>positionValue(unit,{q,fire},contacts,group,distance,()=>flank);
  assert.ok(score(3,true)>score(3,false));
  assert.ok(score(3,false)>score(1,false));
  assert.ok(score(3,true, tank,3)<score(3,false));
  const depleted={...tank,strength:2,q:4};
  assert.ok(score(2,false,depleted)>score(5,false,depleted));
  assert.ok(engagementPriority(10,group)>0);
  group.commitments.set(10,3);
  assert.ok(engagementPriority(10,group)<0);
});

import { shellHole, inShellCover } from "../field/simulation/physics.js";
test("HE pits grant local cover, survive saves and slow vehicles on churned ground", () => {
  const t={...ground}, p={x:0,z:.1};
  for(const type of [{bridge:true},{type:"river"}])
    assert.equal(shellHole(type,p,20),false);
  assert.ok(shellHole(t,p,20));
  assert.equal(shellHole(t,p,20),false);
  assert.ok(inShellCover(JSON.parse(JSON.stringify(t)),p,20));
  assert.ok(!inShellCover(t,{x:0,z:.4},20));
  assert.equal(protection(t,1),2);
  assert.equal(cost(1,t,tank,base,base),1);
  for(let i=1;i<=3;i++) shellHole(t,{x:i/5,z:.1},20);
  assert.equal(cost(1,t,foot,base,base),1);
  assert.equal(cost(1,t,tank,base,base),2);
  assert.equal(cost(1,t,tank,{wetness:2},base),4);
});

import { crewHit, crewState } from "../field/simulation/personnel.js";
import { stations } from "../field/data/crew.js";
test("Crew injuries persist separately from repairable mechanical parts",()=>{
  const crew=stations.sherman.map(role=>({role,status:"fit"}));
  assert.equal(crewHit(crew,"front",3).role,"driver");
  assert.equal(crewHit(crew,"front",3).role,"radio");
  const copy=JSON.parse(JSON.stringify(crew));
  assert.equal(crewState(copy).driver,false);
  assert.equal(crewState(copy).link,false);
  assert.equal(crewState(copy).count,3);
  assert.equal(crewHit(copy,"side",4).role,"gunner");
  assert.ok(crewState(copy).power<1);
  assert.equal(crewState(crew).power,1);
});

import { loadout, prepareRack, expend, chooseRound } from "../field/simulation/ammunition.js";
test("AP and HE selection, fallback, mixed replenishment and carry-over",()=>{
  const u={ammo:6,maxAmmo:6};
  prepareRack(u,.5);
  assert.equal(chooseRound(loadout(u),true),"AP");
  for(let i=0;i<3;i++) assert.equal(expend(u,true),"AP");
  assert.equal(expend(u,true),"HE");
  assert.equal(u.ammo,2);
  const reloaded=structuredClone(u);
  prepareRack(reloaded,.5);
  assert.deepEqual(u,reloaded);
  reloaded.ammo+=2;
  assert.deepEqual(loadout(reloaded),{ap:2,he:2,capacityAP:3});
  assert.equal(expend(reloaded,false),"HE");
  assert.deepEqual(loadout(reloaded),{ap:2,he:1,capacityAP:3});
  const gun={ammo:2,maxAmmo:2};
  prepareRack(gun,0);
  assert.equal(expend(gun,true),"HE");
  assert.equal(expend(gun,false),"HE");
  assert.equal(expend(gun,true),null);
  assert.equal(gun.ammo,0);
});

test("chosen ammunition follows the gun, falls back and resumes after supply",()=>{
  const u={ammo:4,maxAmmo:4,preferredRound:"HE"};
  prepareRack(u,.5);
  assert.equal(expend(u,true),"HE");
  assert.equal(expend(u,true),"HE");
  assert.equal(expend(u,true),"AP");
  u.ammo+=2;
  assert.equal(expend(structuredClone(u),true),"HE");
  u.preferredRound="AP";
  assert.equal(expend(u,false),"AP");
  delete u.preferredRound;
  assert.equal(expend(u,false),"HE");
});

import {checkBreech, firingDelay} from "../field/simulation/service.js";
test("stoppages expire in battle time and do not consume extra ammunition",()=>{
  const tank={id:3,ammo:6,magazine:{},crew:[{role:"loader",status:"wounded"}]};
  assert.equal(checkBreech(tank,8,1,55,1),20);
  assert.equal(firingDelay(tank,2,0),15);
  assert.equal(firingDelay(tank,2,15),0);
  const saved=structuredClone(tank);
  for(let i=0;i<32;i++){
    const a=checkBreech(tank,197+i,3+i,5,.35);
    assert.equal(checkBreech(saved,197+i,3+i,5,.35),a);
    assert.deepEqual(saved,tank);
  }
  assert.equal(tank.ammo,6);
  assert.equal(checkBreech({id:0},8,2,10,1),0);
  assert.equal(checkBreech(tank,8,2,10,0),0);
});
