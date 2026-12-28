import {test} from "node:test";
import assert from "node:assert/strict";
import {vehicleFinish} from "../field/vehicleFinish.js";

function attribute(array,channels=3) {
  return {
    array,count:array.length/channels,
    getX:i=>array[i*channels],getY:i=>array[i*channels+1],getZ:i=>array[i*channels+2],
    setY(i,value){array[i*channels+1]=value;},
    setXYZ(i,x,y,z){array.splice(i*channels,3,x,y,z);},
  };
}
function panel(size) {
  const attributes={
    position:attribute([0,0,0,size,0,0,0,0,-size]),
    color:attribute([1,.5,.2,1,.5,.2,1,.5,.2]),
    normal:attribute([0,1,0,0,1,0,0,1,0]),
    uv:attribute([80,1,80,0,80,1],2),
  };
  return {geos:[{attributes}],...attributes};
}
test("Armour height follows the mount while paint tags and vertex positions stay local",()=>{
  const turret=panel(1);
  vehicleFinish([[turret,[.2,1.672,.178]]]);
  assert.deepEqual(turret.uv.array,[80,-11.672,80,-11.672,80,-11.672]);
  assert.deepEqual(turret.position.array,[0,0,0,1,0,0,0,0,-1]);
});
test("The underside of an overhang shades a fitting even between distant plate corners",()=>{
  const exposed=panel(.1),covered=panel(.1);
  vehicleFinish([[exposed,[0,0,0]]]);
  vehicleFinish([[covered,[0,0,0]],[panel(2),[-.5,.15,.5]]]);
  assert.ok(covered.color.getX(0)<exposed.color.getX(0));
  assert.ok(covered.color.getX(0)>.3);
  assert.equal(covered.color.getY(0),.5*covered.color.getX(0));
});
