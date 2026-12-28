// Each slot has one figure for the life of the squad. A loss pins the
// figure at the impact site, independently of subsequent squad orders.
import { secondsAt } from "./replayClock.js";

export const formation = [
  [-.14,.05,-.04], [.36,.43,.13], [-.50,-.46,-.20],
  [.81,-.36,.18], [-.78,.49,-.24], [.10,-.89,.04],
  [.85,.76,.23], [-.90,-.96,-.28], [.23,-.39,-.05], [-.22,.94,.10],
];

const ease = x => {
  const u=Math.max(0,Math.min(1,x));
  return u*u*(3-2*u);
};
const mix=(a,b,t)=>a+(b-a)*t;

// Clones share the high detail geometry and materials, never joint poses.
export function figure(group, x, z, yaw) {
  const [leftLeg,rightLeg,upper]=group.children;
  const [,head,shoulder]=upper.children;
  const [rightArm,leftArm,rifle]=shoulder.children[0].children;
  for(const leg of [leftLeg,rightLeg]){
    [leg.straight,leg.flex]=leg.children;
    const [top,calf,boot]=leg.flex.children;
    leg.joints={top,calf,boot,...leg.userData.bind};
  }
  group.position.set(x,0,z);
  group.rotation.y=yaw;
  return {group,leftLeg,rightLeg,upper,head,shoulder,rightArm,leftArm,rifle,
    upperRestY:.3,rifleRestZ:.175,muzzle:rifle.children[1],x,z,baseYaw:yaw};
}

function standing(man,i,time) {
  const {group,head,leftArm,rightArm,rifle}=man;
  group.position.set(man.x,0,man.z);
  group.rotation.set(0,man.baseYaw,0);
  man.upper.rotation.z=0;
  man.shoulder.rotation.set(0,0,0);
  const glance=Math.sin(time*.87+i*3.31);
  head.rotation.set(.04*Math.cos(time*1.34+i),.14*glance,.029*glance);
  rightArm.rotation.set(0,0,0);
  leftArm.rotation.set(0,0,0);
  rifle.position.x=.042;
  rifle.position.y=.198;
  rifle.rotation.y=rifle.rotation.z=0;
}

// Fold at the hips and knees, release the rifle, then settle on a shoulder.
// Evaluate in absolute seconds so a seek does not depend on the frame rate.
function collapse(man, i, hit, age, view, scale, inverse, orient) {
  const {group,upper,head,rightArm,leftArm,rifle}=man;
  man.shoulder.rotation.set(0,0,0);
  const seed=i*7+hit.id*13;
  const side=seed%2 ? 1 : -1;
  const forward=seed%3===0;
  const t=Math.max(0,age-.031*(seed%5))/(.7+.065*(seed%6));
  const buckle=ease(t/.56), drop=ease((t-.11)/.72), settle=ease((t-.61)/.48);
  const release=ease((t-.21)/.51);
  const yaw=hit.yaw+man.baseYaw;
  const sin=Math.sin(hit.yaw), cos=Math.cos(hit.yaw);
  const p=group.position;
  p.x=hit.x+scale*(cos*man.x+sin*man.z-.095*drop*Math.sin(yaw));
  p.z=hit.z+scale*(cos*man.z-sin*man.x-.095*drop*Math.cos(yaw));
  const floor=view.filmGround(p);
  p.y=floor+.012*scale*(1-drop);
  // Match the long axis of the resting figure to the local ground slope.
  const ahead=.25*scale;
  const slope=(view.filmGround({x:p.x+ahead*Math.sin(yaw),z:p.z+ahead*Math.cos(yaw)})-
    view.filmGround({x:p.x-ahead*Math.sin(yaw),z:p.z-ahead*Math.cos(yaw)}))/(2*ahead);
  p.applyMatrix4(inverse);
  group.rotation.set(-Math.atan(slope)*drop,yaw+side*(.21+.153*(seed%4))*drop,0,"YXZ");
  group.quaternion.premultiply(orient);
  const hip=.3-.128*buckle-.091*drop+(.009+.004*(seed%4))*settle;
  upper.position.y=hip;
  const pitch=forward ? 1.24 : -2.08;
  upper.rotation.set(.07+.21*buckle+pitch*drop-.056*settle,
    -.05+side*(.24+.22*(seed%3))*drop,side*(.41*drop-.16*settle));
  head.rotation.set(.28*buckle-.36*settle,side*(forward ? 1.13 : .69)*drop,-side*.14*drop);
  rightArm.rotation.set((1.34+.17*side)*release,-.93*release,(.41+.15*side)*release);
  leftArm.rotation.set((1.47-.19*side)*release,.82*release,(-.47+.22*side)*release);
  // Move the released rifle from shoulder space to the ground beside the hip.
  const q=rifle.position;
  q.set(side*.206,.032-hip,.025).applyQuaternion(upper.quaternion.clone().invert());
  q.set(mix(.042,q.x,release),mix(.198,q.y,release),mix(.175,q.z,release));
  rifle.rotation.set(0,.32*side,side*1.36);
  rifle.quaternion.premultiply(upper.quaternion.clone().invert());
  rifle.quaternion.slerp(orient.clone().identity(),1-release);
  for(const leg of [man.leftLeg,man.rightLeg]) {
    const sign=leg===man.leftLeg ? 1 : -1;
    const spread=sign*side;
    const {top,calf,boot,knee,ankle}=leg.joints;
    leg.straight.visible=false;
    leg.flex.visible=true;
    leg.rotation.set(0,sign*(.15+.11*spread)*drop,0);
    // During the buckle keep the heel near its original footing.
    const a=Math.hypot(knee[1],knee[2]), b=Math.hypot(ankle[1]-knee[1],ankle[2]-knee[2]);
    const bend=Math.acos(Math.min(1,(hip-.039)/(a+b)));
    // Straighten through vertical before extending the lower leg.
    const folded=Math.acos(Math.min(1,(hip-.039-b)/a));
    const thigh=forward ? mix(bend,-1.28+.085*spread,drop)
      : t<.45 ? mix(bend,folded,ease(t/.45)) : mix(folded,1.71+.15*spread,ease((t-.45)/.55));
    // Plant the boot while the knee buckles, then slide the heel out.
    const ankleAngle=Math.acos(Math.min(1,Math.max(-1,(hip-.039-a*Math.cos(thigh))/b)));
    const shin=t<.45 || forward ? -ankleAngle : ankleAngle;
    top.position.y=hip-leg.position.y;
    top.rotation.x=Math.atan2(knee[2],-knee[1])-thigh;
    calf.position.set(0,top.position.y-a*Math.cos(thigh),a*Math.sin(thigh));
    calf.rotation.x=Math.atan2(ankle[2]-knee[2],knee[1]-ankle[1])-shin;
    boot.position.set(0,calf.position.y-b*Math.cos(shin),calf.position.z+b*Math.sin(shin));
    boot.rotation.x=(forward ? 1.21 : -1.29)*drop;
  }
}

export function squadRoster(view) {
  const history=new Map();
  const inverse=view.dummy.matrix.clone(), orient=view.dummy.quaternion.clone();
  function lose(list, id, from, to, centre, yaw, at, clock) {
    if(!list.has(id))list.set(id,[]);
    for(let i=from-1;i>=to;i--)
      list.get(id)[i]={id,x:centre.x,z:centre.z,yaw,at,clock};
  }
  function strike(event,point,delay) {
    const u=view.unitVisuals.get(event.targetId);
    if(!u?.rig.soldiers.length || !event.casualties || !u.root.visible)return;
    const left=Math.max(0,u.lastStrength-event.casualties);
    lose(history,u.unitId,u.lastStrength,left,point,u.body.rotation.y,view.elapsed+delay,"live");
    u.lastStrength=left;
  }
  function live(unit,visual) {
    const n=unit.strength, before=visual.lastStrength;
    if(n<before && (unit.side===0 || visual.root.visible))
      lose(history,unit.id,before,n,visual.root.position,visual.body.rotation.y,view.elapsed,"live");
    visual.lastStrength=n;
  }
  function record(clip,steps,cinema=null) {
    const log=new Map();
    const count=new Map(clip.initialUnits.filter(u=>u.cls==="infantry").map(u=>[u.id,u.strength]));
    const impacts=steps.filter(s=>s.kind==="strike" || s.kind==="destroyed")
      .sort((a,b)=>a.start+a.impact-b.start-b.impact);
    for(const step of impacts) {
      const e=step.event, id=e.targetId??e.unitId;
      const n=count.get(id);
      if(!n)continue;
      const left=step.kind==="destroyed" ? 0 : Math.max(0,n-(e.casualties??0));
      if(left===n)continue;
      const at=step.start+step.impact;
      const u=view.unitVisuals.get(id);
      if(!u)continue;
      // Sample the pre-impact pose once. A squad may already be moving or
      // turning when the round lands. Never use the final retreat hex.
      if(cinema)view.applyCinemaPosesAndRigs(Math.max(0,at-.00001));
      const point=cinema ? u.root.position : step.path.at(-1);
      lose(log,id,n,left,point,u.body.rotation.y,at,clip.id);
      count.set(id,left);
    }
    if(cinema)cinema.fallen=log;
    if(clip.wego || clip.kind!=="turn-review")for(const [id,losses] of log) {
      const visual=view.unitVisuals.get(id);
      // Old archived engagements must never overwrite later losses.
      if(!clip.wego && visual.lastStrength<=count.get(id))continue;
      visual.lastStrength=count.get(id);
      if(!history.has(id))history.set(id,[]);
      losses.forEach((hit,i)=>history.get(id)[i]={...hit,clock:"settled"});
    }
  }
  function pose(visual,unit,time,c=null) {
    const rig=visual.rig, id=unit.id;
    if(!rig.soldiers.length)return;
    const current=c?.fallen?.get(id), prior=history.get(id);
    const initial=c?.baseUnits.get(id)?.strength??unit.strength;
    const scale=visual.root.scale.x*visual.body.scale.x;
    const seconds=c ? secondsAt(c.reviewClock,time) : time;
    rig.suspension.updateWorldMatrix(true,false);
    inverse.copy(rig.suspension.matrixWorld).invert();
    rig.suspension.getWorldQuaternion(orient).invert();
    rig.soldiers.forEach((man,i)=>{
      const hit=i>=initial ? prior?.[i] : current?.[i];
      const active=i<unit.strength || (!c && hit?.clock==="live" && time<hit.at);
      man.active=active;
      man.group.visible=active || !!hit;
      if(active) {
        standing(man,i,seconds);
        const seat=unit.line?.[i];
        if(seat && (unit.entrenchment>=3 || unit.sheltered) &&
          !(c?.unitMoveInfo.get(id)?.speedEnv>0) && (c || !view.animations.some(m=>m.unitId===id))) {
          // Apply cover positions in figure coordinates, preserving the joints.
          const metre=.06/(.24*visual.body.scale.x);
          man.group.position.x=seat.x*metre;
          man.group.position.z=seat.z*metre;
        }
        if(c || view.inspecting) {
          const pos=man.group.position.clone().applyMatrix4(rig.suspension.matrixWorld);
          man.group.position.y=(view.filmGround(pos)-pos.y)/scale+.012;
        }
      } else if(hit) {
        const age=c && hit===current?.[i] ? seconds-secondsAt(c.reviewClock,hit.at)
          : !c && hit.clock==="live" ? time-hit.at : Infinity;
        collapse(man,i,hit,age,view,scale,inverse,orient);
        // A fallen casualty remains at the recorded impact. Only the wounded
        // breathe or shift an arm. Never animate a dead or missing soldier.
        const state = c && i >= initial ? c.baseUnits.get(id)?.team?.[i]?.status
          : c ? c.clip.finalUnits?.find(u=>u.id===id)?.team?.[i]?.status
          : unit.team?.[i]?.status;
        if (state === "wounded" || state === "treated") {
          const amount = ease((age-1.25)/0.5)*(state === "treated" ? 0.4 : 1);
          const breath = Math.sin(seconds*2.2+i*1.37);
          man.upper.position.y += amount*(0.003+0.002*breath);
          man.head.rotation.x -= amount*(0.09+0.04*breath);
          man.leftArm.rotation.z += amount*(0.25+0.09*breath);
        }
      }
    });
    rig.muzzles=rig.soldiers.filter(m=>m.active).map(m=>m.muzzle);
    visual.root.updateMatrixWorld(true);
  }
  // One transparent batch per nearby squad. Place the occlusion under the
  // actual boots, including on graded ground, never under a lifted foot.
  const point=view.dummy.position.clone(), local=point.clone();
  function contact(visual) {
    const {root,rig,footShade}=visual;
    root.updateMatrixWorld(true);
    inverse.copy(root.matrixWorld).invert();
    const object=view.dummy;
    let count=0;
    function stamp(width,depth,clearance) {
      const ground=view.filmGround(point);
      if(point.y-ground>clearance)return;
      point.y=ground+.00065;
      local.copy(point).applyMatrix4(inverse);
      object.position.copy(local);
      object.scale.set(width,1,depth);
      const dx=view.filmGround({x:point.x+.008,z:point.z})-ground;
      const dz=view.filmGround({x:point.x,z:point.z+.008})-ground;
      object.rotation.set(-Math.atan(dz/.008),0,Math.atan(dx/.008));
      object.updateMatrix();
      footShade.setMatrixAt(count++,object.matrix);
    }
    for(const man of rig.soldiers){
      if(!man.group.visible)continue;
      point.setFromMatrixPosition(man.group.matrixWorld);
      stamp(.175,.156,.04);
      if(!man.active)continue;
      for(const leg of [man.leftLeg,man.rightLeg]){
        const {ankle,boot}=leg.joints;
        if(leg.flex.visible)
          point.set(ankle[0],-.039,.014).applyMatrix4(boot.matrixWorld);
        else point.set(ankle[0],-.3,ankle[2]+.014).applyMatrix4(leg.matrixWorld);
        stamp(.055,.071,.009);
      }
    }
    footShade.count=count;
    footShade.instanceMatrix.needsUpdate=true;
  }
  function save() {
    return [...history.values()].flatMap(list=>list.flatMap(({id,x,z,yaw},slot)=>[{id,slot,x,z,yaw}]));
  }
  function restore(entries) {
    if(!Array.isArray(entries))return;
    for(const h of entries) {
      const u=view.unitVisuals.get(h?.id);
      if(!u || !Number.isInteger(h.slot) || h.slot<u.lastStrength ||
         h.slot>=u.rig.soldiers.length || ![h.x,h.z,h.yaw].every(Number.isFinite))continue;
      lose(history,h.id,h.slot+1,h.slot,h,h.yaw,0,"settled");
    }
  }
  return {live,strike,record,pose,contact,save,restore};
}
