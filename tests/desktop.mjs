import { test } from "node:test";
import assert from "node:assert/strict";
import { displayBudget } from "../field/daylight.js";
import { inspectSquad } from "../field/director.js";

test("Desktop High uses multisampling at 1080p and keeps UHD native", () => {
  assert.deepEqual(displayBudget(1920, 1080, 1, true, false, false), {
    ratio: 1,
    samples: 4,
    shadow: 3072,
  });
  assert.deepEqual(displayBudget(3840, 2160, 2, true, false, false), {
    ratio: 1,
    samples: 0,
    shadow: 3072,
  });
  const scaled = displayBudget(2560, 1440, 2, true, false, false);
  assert.equal(scaled.ratio, 1.5);
  assert.equal(scaled.samples, 0);
  assert.equal(displayBudget(5120, 2880, 1, true, false, false).ratio, 1);
});
test("Handheld, software and Performance budgets bypass multisampling", () => {
  assert.deepEqual(displayBudget(900, 450, 3, true, true, false), {
    ratio: 1.2,
    samples: 0,
    shadow: 1536,
  });
  assert.deepEqual(displayBudget(900, 450, 2, true, false, true), {
    ratio: 1.5,
    samples: 0,
    shadow: 2048,
  });
  for (const handheld of [true, false])
    assert.deepEqual(displayBudget(1920, 1080, 3, false, handheld, false), {
      ratio: 1,
      samples: 0,
      shadow: 1024,
    });
});

test("Inspection boots follow the slope under each foot, independent of previous poses", () => {
  const joint = () => ({position:{},rotation:{}});
  const leg = side => ({
    position:{x:side*.041,y:.3}, rotation:{}, flex:{}, straight:{},
    joints:{top:joint(),calf:joint(),boot:joint(),knee:[0,-.139,.046],ankle:[side*.014,-.261,side*.04]},
  });
  const scale=.24*.69;
  const man = {
    active:true, upperRestY:.3, upper:{position:{},rotation:{set(){}}},
    head:{rotation:{x:0,y:0}}, shoulder:joint(), leftLeg:leg(1), rightLeg:leg(-1),
    group:{matrixWorld:{elements:[scale,0,0,0,0,scale,0,0,0,0,scale,0,1,.4,2,1]}},
  };
  const visual={unitId:11,rig:{soldiers:[man]}};
  const view={dummy:{position:{set(x,y,z){Object.assign(this,{x,y,z});}}}};
  for(const slope of [.18,-.13,0,.18]){
    view.filmGround=p=>.4+slope*(p.z-2)+.07*(p.x-1);
    inspectSquad(view,visual,true,1);
    for(const foot of [man.leftLeg,man.rightLeg]){
      const {boot,ankle}=foot.joints;
      const pitch=boot.rotation.x;
      assert.ok(Math.abs(pitch+Math.atan(slope))<1e-8);
      for(const z of [-.03,.062]){
        const tipZ=boot.position.z-.039*Math.sin(pitch)+z*Math.cos(pitch);
        const tipY=foot.position.y+boot.position.y-.039*Math.cos(pitch)-z*Math.sin(pitch);
        const ground=slope*tipZ+.07*(foot.position.x+ankle[0]);
        assert.ok(Math.abs(tipY-ground)<1e-8);
      }
    }
  }
  inspectSquad(view,visual,false,1);
  assert.ok(man.leftLeg.straight.visible && !man.rightLeg.flex.visible);
});
