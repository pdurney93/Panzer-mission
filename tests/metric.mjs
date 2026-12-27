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
