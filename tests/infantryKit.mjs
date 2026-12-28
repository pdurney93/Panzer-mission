import {test} from "node:test";
import assert from "node:assert/strict";
import {infantryKit,enfield} from "../field/infantryKit.js";
import {EXTRA_SCENARIOS_1944} from "../field/campaigns1944/index.js";

test("Allied infantry equipment follows the battle even when the player commands Germany",()=>{
  const missions={
    airlanding:["wolfheze-landing","arnhem-bridge","oosterbeek-perimeter",
      "driel-linkup","arnhem-ss-counterstroke","oosterbeek-reduction"],
    commonwealth:["carpiquet-airfield","villers-bocage","goodwood-bourguebus","mont-ormel-pocket"],
    us:["omaha-draws","best-corridor","havel-gate","elbe-crossing"],
  };
  for(const {id} of EXTRA_SCENARIOS_1944) {
    assert.equal(infantryKit(id,"axis"),"german");
    assert.ok(Object.values(missions).some(group=>group.includes(id)));
  }
  for(const [kit,ids] of Object.entries(missions))
    for(const id of ids) assert.equal(infantryKit(id,"allies"),kit,id);
});

test("The No. 4 barrel ends at the shared muzzle point",()=>{
  const tubes=[];
  enfield({profile(){},sphere(){},box(){},cyl(...args){tubes.push(args);}});
  const [,,,length,x,y,z,pitch]=tubes.find(t=>t[3]>.24);
  assert.equal(pitch,Math.PI/2);
  assert.equal(x,0);
  assert.equal(y,.012);
  assert.ok(Math.abs(z+length/2-.3)<1e-8);
});
