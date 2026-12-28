import {test} from "node:test";
import assert from "node:assert/strict";
import {EXTRA_SCENARIOS_1944} from "../field/campaigns1944/index.js";
import {periodUnits} from "../field/theatre.js";

const expected={
  "wolfheze-landing":{airborneJeep:1,sixPounder:3},
  "arnhem-bridge":{sixPounder:4},
  "oosterbeek-perimeter":{airborneJeep:1,sixPounder:2,seventeenPounder:1},
  "driel-linkup":{daimler:1,shermanUK:1},
  "arnhem-ss-counterstroke":{sixPounder:4},
  "oosterbeek-reduction":{airborneJeep:1,sixPounder:3,seventeenPounder:1},
  "villers-bocage":{firefly:1,cromwell:3,tiger:3,sexton:1},
  "goodwood-bourguebus":{firefly:1,shermanUK:3,sexton:1},
  "mont-ormel-pocket":{firefly:1,shermanUK:3,sexton:1},
  "carpiquet-airfield":{shermanUK:3},
  "omaha-draws":{},
  "best-corridor":{shermanUK:3,sixPounder:2},
};
import {armour,penetrationBands} from "../field/data/armour.js";
import {canCross} from "../field/simulation/motion.js";
import {rangeRating} from "../field/simulation/armour.js";
import {stations} from "../field/data/crew.js";

for(const {id,playerFaction,mapSpec} of EXTRA_SCENARIOS_1944){
  test("Equipment and faction in "+id,()=>{
    const counts={};
    assert.equal(mapSpec.units.filter(u=>u.side===0).length,12);
    for(const {archetype:key,side} of mapSpec.units){
      if(!periodUnits[key])continue;
      counts[key]=(counts[key]??0)+1;
      assert.equal(side===Number(playerFaction==="axis"),key!=="tiger");
    }
    assert.deepEqual(counts,expected[id]);
  });
}
test("Gun ratings use converted yard ranges and share ammunition performance",()=>{
  assert.deepEqual(penetrationBands.firefly,[162,150,139]);
  assert.deepEqual(penetrationBands.seventeenPounder,penetrationBands.firefly);
  assert.deepEqual(penetrationBands.cromwell,[76,70,65]);
  assert.equal(rangeRating(periodUnits.tiger.penetration,1000),115);
  assert.equal(rangeRating(periodUnits.firefly.penetration,685.8),156);
  assert.equal(armour.airborneJeep,undefined);
  assert.deepEqual(penetrationBands.airborneJeep,[0,0,0]);
  assert.equal(stations.firefly.length,4);
  assert.equal(stations.shermanUK.length,5);
});
test("Tiger exceeds a 55 tonne bridge rating",()=>{
  const {dimensions,tonnes}=periodUnits.tiger;
  const vehicle={width:dimensions[1],tonnes};
  assert.equal(canCross({limitTonnes:55},vehicle),false);
  assert.equal(canCross({limitTonnes:60},vehicle),true);
});
