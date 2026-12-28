import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mapGround } from '../field/landscape.js';
import { reviewClock } from '../field/replayClock.js';
import { PhysicalMap } from '../field/physicalMap.js';
import { bridge, hullFitsBridge, deckHeight, eventsAt, hexCentre, lineOfSight, turnRecord, vehicleFits } from '../field/simulation/metric.js';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/metric-crossing.json',import.meta.url)));

test('hex coordinates use 4000 square metre spacing in all six directions', () => {
  const a=hexCentre(0,0);
  for (const [q,r] of [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]]) {
    const b=hexCentre(q,r);
    assert.ok(Math.abs(Math.hypot(b.x-a.x,b.z-a.z)-67.96177)<.0001);
  }
});
test('deck, water below and vehicle clearance remain separate', () => {
  const b=bridge({...fixture.bridge,yaw:Math.PI/2});
  assert.equal(deckHeight(b,10,0),3);
  assert.equal(deckHeight(b,0,3),null);
  assert.equal(vehicleFits(b,fixture.vehicles[1].width),true);
  assert.equal(vehicleFits(b,3.51,.4),false);
  assert.equal(b.undersideY,2);
});
test('damaged wall changes visibility based on its remaining height', () => {
  const a={x:0,y:1.8,z:0},b={x:20,y:1.8,z:0};
  const wall={id:'wall',kind:'building',x:10,z:0,halfWidth:1,halfLength:4,base:0,top:3};
  assert.equal(lineOfSight(a,b,[wall],()=>0).hit,'wall');
  assert.equal(lineOfSight(a,b,[{...wall,top:1}],()=>0).hit,undefined);
});
test('concurrent events retain their independent timestamps and seek consistently', () => {
  const input=structuredClone(fixture.events);
  const record=turnRecord(input);
  input[0].at=50;
  assert.deepEqual(eventsAt(record,6.34).map(e=>e.id),['move','shot']);
  assert.deepEqual(eventsAt(record,60).map(e=>e.id),['move','shot','impact']);
  assert.deepEqual(eventsAt(record,6.34).map(e=>e.id),['move','shot']);
  assert.throws(()=>turnRecord([{id:'bad',at:61}]));
  assert.throws(()=>turnRecord([{id:'x',at:0},{id:'x',at:1}]));
  assert.throws(()=>turnRecord([{id:'bad',at:2,end:1}]));
  assert.throws(()=>turnRecord([],Infinity));
});

test('rotated hulls and invalid dimensions cannot pass through rails',()=>{
  const b=bridge(fixture.bridge);
  const hull=fixture.vehicles[1];
  assert.ok(hullFitsBridge(b,hull));
  assert.equal(hullFitsBridge(b,{...hull,yaw:.3}),false);
  assert.equal(hullFitsBridge(b,hull,.4),false);
  assert.equal(vehicleFits(b,-1),false);
  assert.throws(()=>bridge({...b,x:Infinity}));
});

test('metric ground blends between tiles and leaves water beneath the deck',()=>{
  const d=hexCentre(1,0).x*.06;
  const tiles=[-1,0,1,2].map(q=>({q,r:0,key:q+',0',road:true,
    type:q===0?'river':'clear',height:q===0?.16:.3,bridge:q===0}));
  const {ground}=mapGround(tiles,q=>({x:q*d,z:0}),x=>({q:Math.round(x/d),r:0}),
    q=>[{q:q-1,r:0},{q:q+1,r:0}],()=>.5);
  assert.ok(ground.height(d*1.5,0)>.24);
  assert.ok(ground.height(0,0)<0);
  assert.ok(ground.travel(0,0)>.28);
  for(let i=-100;i<=100;i++) assert.ok(ground.travel(i*d/100,0)>.11);
});

test('terrain blocks sight even without an obstacle ID and walls update on damage',()=>{
  const m=Object.create(PhysicalMap.prototype);
  const tile={damage:0};
  const wall={id:'test',kind:'building',x:5,z:0,halfWidth:1,halfLength:1,base:0,top:4,tile};
  m.point=p=>p;
  m.buildings={between:()=>[wall]};
  m.height=(x,z)=>z>0 && x===5 ? 3 : 0;
  const visible=z=>m.sight({x:0,y:2,z},{x:10,y:2,z});
  assert.equal(visible(0),false);
  tile.damage=3;
  assert.equal(visible(0),true);
  assert.equal(visible(2),false);
  tile.damage=0;
  assert.equal(visible(0),false);
});

test('physical replay clock preserves a minute and protects nested snapshots',()=>{
  assert.deepEqual(reviewClock({physical:true,duration:60}),[[0,0],[60,60]]);
  const record=turnRecord([{id:'a',at:0,path:[{x:1}]}]);
  assert.ok(Object.isFrozen(record.events[0].path[0]));
  assert.throws(()=>{record.events[0].path[0].x=2});
});

import { metricProfile } from '../field/profile.js';
import { playerRecord } from '../field/simulation/review.js';

test('Fresh profiles use metric, classic saves stay accessible and overrides win', () => {
  const slots = new Map(), storage = { getItem:k=>slots.get(k) };
  assert.equal(metricProfile('',storage),true);
  slots.set('iron-front.campaign.v1','{}');
  assert.equal(metricProfile('',storage),false);
  slots.set('iron-front.geometry.v1','1');
  assert.equal(metricProfile('',storage),true);
  assert.equal(metricProfile('?metricGeometry=0',storage),false);
  assert.equal(metricProfile('?metricGeometry=1',storage),true);
});

test('Player export excludes enemy snapshots, diagnostic fields and unobserved movement', () => {
  const units = [{id:2,side:0,q:1,r:2,secret:'private'}, {id:99,side:1,q:19,r:20}];
  const clip = {kind:'turn-review',initialUnits:units,finalUnits:units,events:[
    {type:'move',unitId:99,path:['hidden','hidden']},
    {type:'strike',unitId:99,sourceVisible:false,targetId:2,from:'hidden',observerId:99,to:'1,2',ammoAfter:30},
    {type:'move',unitId:2,path:['1,2','1,3'],post:{secret:'private'}}
  ]};
  const record = playerRecord(clip);
  assert.doesNotMatch(JSON.stringify(record),/99|hidden|private|ammoAfter/);
  assert.equal(record.events.length,2);
  record.events[1].path.pop();
  assert.equal(clip.events[2].path.length,2);
});

import { motion, distanceAt, timeAt, sweptHull, canCross } from '../field/simulation/motion.js';
test('Acceleration and braking are reversible and respect the speed limit', () => {
  for (const d of [1, 67.962, 120]) {
    const {duration,ramp}=motion(d,6.5,1.8);
    let last=0;
    for(let i=0;i<=1000;i++){
      const t=duration*i/1000, f=distanceAt(t,duration,ramp);
      assert.ok(f>=last && (f-last)*d*1000/duration<=6.500001);
      assert.ok(Math.abs(timeAt(f,duration,ramp)-t)<1e-6);
      last=f;
    }
  }
});
test('A swept hull catches thin and rotated walls outside the centre line', () => {
  const a={x:0,z:0}, b={x:0,z:68};
  const wall={x:2,z:21.2,halfWidth:.05,halfLength:1,yaw:Math.PI/3};
  assert.equal(sweptHull(a,b,3,6,wall),true);
  assert.equal(sweptHull(b,a,3,6,{...wall,x:3}),false);
  assert.equal(sweptHull(a,b,3,6,{...wall,x:0,z:70}),true);
});
test('Damaged bridges restrict heavy vehicles and lateral clearance', () => {
  const tank={width:3.5,tonnes:44};
  assert.equal(canCross({},tank),true);
  assert.equal(canCross({damage:2},tank),false);
  assert.equal(canCross({damage:2},{width:2,tonnes:9}),true);
  assert.equal(canCross({}, {...tank,offset:.4}),false);
});

import { eyePoints, silhouette } from '../field/simulation/metric.js';
test('Crew eyes rotate with the vehicle and a crest hides the lower hull',()=>{
  const p={x:5,z:3,y:0};
  const [eye]=eyePoints(p,Math.PI/2,[{x:1,z:2,height:2.25}]);
  assert.ok(Math.abs(eye.x-7)<1e-8 && Math.abs(eye.z-2)<1e-8);
  const target=silhouette(p,2,a=>a.y>1.4);
  assert.equal(target.hullDown,true);
  assert.equal(target.fraction,1/3);
  assert.equal(target.aim.y,1.8);
  assert.equal(silhouette(p,2,()=>false).aim,null);
});

import { reserveLeg, pivotHits } from '../field/simulation/motion.js';
test("corridors reject simultaneous crossings atomically and reopen on departure",()=>{
  const book=[];
  assert.ok(reserveLeg(book,1,[{x:0,z:-8},{x:0,z:8}],3,6,3,10));
  const path=[{x:-12,z:-8},{x:-12,z:0},{x:12,z:0}];
  assert.equal(reserveLeg(book,2,path,3,6,8,14),false);
  assert.equal(book.length,1);
  assert.ok(reserveLeg(book,2,path,3,6,10,16));
});
test("pivot sweeps corners beyond the initial and final hulls",()=>{
  const hull={x:0,z:0,yaw:0,halfWidth:1,halfLength:4};
  const post={x:2.7,z:2.7,halfWidth:.05,halfLength:.05,yaw:.3};
  assert.equal(pivotHits(hull,0,post),false);
  assert.ok(pivotHits(hull,Math.PI/2,post));
  assert.equal(pivotHits(hull,-Math.PI/2,post),false);
});

test("Observed contacts cannot be tracked across reports by private IDs",()=>{
  const units=[{id:2,side:0},{id:87654,side:1}];
  const clip={kind:"turn-review",initialUnits:units,finalUnits:units,events:[
    {type:"move",unitId:87654,path:["0,0","1,0"],observed:true,post:{x:99,z:99}},
    {type:"strike",unitId:87654,sourceVisible:true,from:"1,0",targetId:2,to:"0,0"},
    {type:"strike",observerId:2,offmap:"he",to:"1,0"},
    {type:"strike",observerId:87654,offmap:"he",to:"secret"},
  ]};
  const result=playerRecord(clip);
  assert.equal(result.events.length,3);
  assert.equal(result.events[2].offmap,"he");
  assert.doesNotMatch(JSON.stringify(result),/87654|secret|99/);
});

import { bridgeRails, routeHits } from "../field/simulation/motion.js";
test("Bridge rails reject skewed, offset and turning hulls in either direction",()=>{
  for(const yaw of [0,Math.PI/3,-Math.PI/2]){
    const point=(x,z)=>({x:11+Math.cos(yaw)*x+Math.sin(yaw)*z,z:-3+Math.cos(yaw)*z-Math.sin(yaw)*x});
    const rails=bridgeRails(11,-3,yaw,18);
    const hits=path=>rails.some(r=>routeHits(path,3.51,6.87,r));
    const straight=[point(0,-35),point(0,-22),point(0,0),point(0,22),point(0,35)];
    assert.ok(!hits(straight));
    assert.ok(!hits(straight.reverse()));
    assert.ok(hits([point(.5,-35),point(.5,35)]));
    assert.ok(hits([point(0,-10),point(0,17),point(11,25)]));
    assert.ok(hits([point(2,25),point(0,0)]));
  }
});

import {deformGround,soilRelief} from '../field/groundDamage.js';
test('shell holes displace the ground, merge and rewind exactly',()=>{
  const ys=new Float32Array(121).fill(.4), original=ys.slice();
  const position={getX:i=>(i%11-5)*.06,getZ:i=>(Math.floor(i/11)-5)*.06,
    getY:i=>ys[i],setY:(i,y)=>ys[i]=y};
  let normals=0;
  const update=deformGround({attributes:{position},computeVertexNormals(){normals++}},10,10);
  const hit={x:0,z:0};
  assert.ok(update([hit])>0);
  assert.ok(ys[60]<.4 && ys[63]>.4 && ys[65]===original[65]);
  assert.ok(Math.abs(ys[60]-.4-soilRelief(0))<1e-6);
  const initial=ys.slice();
  update([hit]);assert.equal(normals,1);
  update([hit,hit]);assert.deepEqual(ys,initial);
  update([hit,{x:.12,z:.06}]);assert.ok(ys[73]<initial[73]);
  update([]);assert.deepEqual(ys,original);
  update([hit]);assert.deepEqual(ys,initial);
});

test("accelerating vehicles share a crossing only at separate times",()=>{
  const north=[{x:0,z:-30},{x:0,z:30}];
  const east=[{x:-30,z:0},{x:30,z:0}];
  const book=[];
  assert.ok(reserveLeg(book,1,north,3,6,0,12,2));
  assert.equal(reserveLeg(book,2,east,3,6,0,12,2),false);
  assert.equal(reserveLeg(book,2,east,3,6,1.4,13.4,2),false);
  assert.equal(book.length,1);
  assert.ok(reserveLeg(book,2,east,3,6,2,14,2));
  assert.equal(reserveLeg(book,3,north.toReversed(),3,6,0,12,2),false);
  const route=[{x:-30,z:-30},{x:-30,z:0},{x:30,z:0}];
  const other=[];
  assert.ok(reserveLeg(other,1,north,3,6,0,12,2));
  assert.ok(reserveLeg(other,2,route,3,6,0,18,2));
  assert.throws(()=>reserveLeg([],3,east,3,6,0,12,7),RangeError);
});

test("map identifies friendly ammunition and ranging without revealing enemy details",()=>{
  const units=[{id:1,side:0},{id:99,side:1}];
  const record=playerRecord({kind:"turn-review",initialUnits:units,finalUnits:units,events:[
    {type:"strike",unitId:1,targetId:99,munition:"AP",to:"1,2",targetPost:{x:97,z:99}},
    {type:"strike",observerId:1,offmap:"he",spottingRound:true,excavated:true,to:"0,1",targetPost:{x:1,z:2,secret:"hidden"}},
    {type:"strike",unitId:99,targetId:1,sourceVisible:false,munition:"HE",to:"1,3",from:"secret"},
  ]});
  assert.equal(record.events[0].munition,"AP");
  assert.equal(record.events[1].spottingRound,true);
  assert.deepEqual(record.events[1].targetPost,{x:1,z:2});
  assert.doesNotMatch(JSON.stringify(record),/97|99|hidden|secret|"HE"/);
});
