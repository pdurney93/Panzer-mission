import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bridge, deckHeight, eventsAt, hexCentre, lineOfSight, turnRecord, vehicleFits } from '../field/simulation/metric.js';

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
