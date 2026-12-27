import { timeAt } from "./simulation/motion.js";
// Damage is derived only from public replay events and rendered scenery.
// Never mutate the map, the visibility solver or the simulation's random state.
import { worldMetre } from "./scale.js";
import { secondsAt } from "./replayClock.js";
import { houseSizes } from "./landscape.js";

const clamp = v => Math.min(1,Math.max(0,v));
export function visibleDrive(clip, units, event, id) {
  if (units.get(id)?.side===0) return true;
  if (event.sourceVisible===false) return false;
  return event.observed===true || (!clip.wego && clip.visibleUnitIds.includes(id));
}

function blastStrength(e, unit) {
  if(e.collateral || e.offmap==="smoke")return 0;
  if (e.outcome==="ricochet") return .22;
  if (e.support) return 1.45;
  if (e.sourceVisible===false) return 1;
  return unit?.cls==="artillery" ? 1.45 :
    unit?.cls==="infantry" ? .14 : unit?.cls==="recon" ? .58 : 1;
}

export function impactPoint(point, approach, outcome, seed) {
  const p=point.clone();
  if(outcome==="blocked")return p;
  if(outcome==="miss") {
    if(approach) {
      p.addScaledVector(approach,.286);
      p.x+=.061*approach.z;
      p.z-=.061*approach.x;
    } else {
      p.x+=.29*Math.cos(seed*2.4);
      p.z+=.29*Math.sin(seed*2.4);
    }
  } else if(approach) p.addScaledVector(approach,.087);
  return p;
}

export function destruction(view, Vector, Color, axial) {
  const sites=[], records=new Map(), live=[], affected=new Set();
  const axis=new Vector(), rotation=view.dummy.quaternion.clone(), color=new Color();
  let revision=0, previous="", state=new Map(), destroyedBridges="";
  const stages=new Map();
  function register(items,kind) {
    for(const site of items) {
      if(site.y < -.1)continue;
      const {q,r}=axial(site.x,site.z);
      site.tileKey=q+","+r;
      site.destructible=kind;
      sites.push(site);
    }
  }
  register(view.landscape.lots,"house");

  // Distance from the actual rotated wall, rather than the plot centre.
  function clearance(site, dx,dz) {
    const sn=Math.sin(site.rot), cs=Math.cos(site.rot);
    const [w,,d]=site.destructible==="house" ? houseSizes[site.kind] : [1.18,0,.03];
    return Math.hypot(Math.max(0,Math.abs(dx*cs-dz*sn)-w*site.s*.5),
      Math.max(0,Math.abs(dx*sn+dz*cs)-d*site.s*.5));
  }
  function blast(out, point, at, strength) {
    if(strength<=0)return;
    for(const site of sites) {
      const dx=site.x-point.x, dz=site.z-point.z;
      const kind=site.destructible;
      const d=kind==="house"||kind==="fence" ? clearance(site,dx,dz) : Math.hypot(dx,dz);
      const reach=strength*(kind==="tree" ? .62 : kind==="house" ? .79 : .87);
      if(d>reach)continue;
      out.push({site,at,angle:Math.atan2(dx,dz),blast:true,
        power:strength*(1-.64*d/reach)});
      affected.add(site);
    }
  }
  function sweep(out,path,id,start,duration) {
    const drive=view.unitVisuals.get(id)?.rig.tracks;
    if(!drive || !path.total)return;
    const half=(drive.offset+drive.width/2)*worldMetre;
    const points=path.path??path.points;
    let length=0;
    for(let i=1;i<points.length;i++) {
      const a=points[i-1], b=points[i], dx=b.x-a.x, dz=b.z-a.z;
      const span=Math.hypot(dx,dz), d=a.distanceTo(b);
      if(span<.0001)continue;
      const angle=Math.atan2(dx,dz);
      for(const site of sites) {
        const kind=site.destructible;
        if(kind==="house") continue;
        const x=site.x-a.x,z=site.z-a.z;
        let t=clamp((x*dx+z*dz)/(span*span));
        if(kind==="fence") {
          // Intersect the path with the fence plane, then test its endpoints.
          const sn=Math.sin(site.rot), cs=Math.cos(site.rot);
          const dot=dx*sn+dz*cs;
          if(Math.abs(dot)>.00001)t=clamp((x*sn+z*cs)/dot);
          if(clearance(site,x-t*dx,z-t*dz)>half)continue;
        } else if(Math.hypot(x-dx*t,z-dz*t)>half+(kind==="tree" ? .021 : .074)*site.s)continue;
        const along=Math.max(0,length+t*d-.15);
        out.push({site,at:start+timeAt(along/path.total,duration,path.ramp),angle,power:1,blast:false});
        affected.add(site);
      }
      length+=d;
    }
  }
  function record(clip,steps,marks) {
    const log=[];
    let seed=0;
    const units=new Map(clip.initialUnits.map(u=>[u.id,u]));
    for(const s of steps) {
      if(["move","retreat","moveGroup"].includes(s.kind)) {
        for(const path of s.groupPaths??[s]) {
          const id=path.unitId??s.event.unitId;
          if(!visibleDrive(clip,units,s.event,id))continue;
          sweep(log,path,id,s.start,s.duration);
        }
      } else if(s.kind==="strike") {
        const e=s.event, target=s.path.at(-1);
        const approach=e.sourceVisible===false ? null :
          s.path[0].clone().sub(target).setY(0).normalize();
        const centre=impactPoint(target,approach,e.outcome,++seed);
        const strength=blastStrength(e,units.get(e.unitId));
        const at=s.start+s.impact;
        blast(log,centre,at,strength);
        if(strength>.25 || e.excavated) {
          const mark={at,x:centre.x,z:centre.z,blast:strength,seed};
          if(e.excavated && e.targetPost) {
            const tile=view.engineRef.getTile(e.to);
            if(tile) {
              const p=view.engineRef.ops.api.world(tile.q,tile.r);
              mark.excavation={x:p.x+e.targetPost.x,z:p.z+e.targetPost.z};
              Object.assign(mark,mark.excavation,{blast:1.45});
            }
          }
          marks.push(mark);
        }
      }
    }
    // Keep just the contacts once the larger replay is released.
    records.set(clip.id,{wego:clip.wego, round:clip.round, log:log.sort((a,b)=>a.at-b.at)});
    revision++;
  }
  function move(animation,progress) {
    if(!animation.contacts) {
      animation.contacts=[];
      sweep(animation.contacts,animation,animation.unitId,0,1);
    }
    for(const event of animation.contacts) {
      if(event.sent||event.at>progress)continue;
      event.sent=true;
      live.push({...event,at:view.elapsed});
      revision++;
    }
  }
  function liveHit(p, event, unit) {
    const strength=blastStrength(event,unit);
    blast(live,p,view.elapsed,strength);
    if(strength>.25)view.ruts.crater(p,strength);
    revision++;
  }
  function update() {
    const c=view.cinema, clip=c?.clip, now=view.elapsed;
    const time=clip ? secondsAt(c.reviewClock,now) : now;
    const field=view.engineRef?.state.field;
    const key=[revision,field?.revision,clip?.id,time].join("/");
    if(key===previous)return;
    previous=key;
    const next=new Map();
    function apply(event,age) {
      const {site,blast,power}=event;
      const kind=site.destructible, prior=next.get(site);
      if(kind==="house") {
        const amount=Math.min(2,(prior?.damage??0)+power);
        next.set(site,{...event,damage:amount,stage:amount>=.91 ? 2 : amount>=.32 ? 1 : 0,age});
      } else if(!prior || (blast && power>.8 && !prior.broken)) {
        const broken=kind==="tree"&&blast&&power>.8;
        const fall=clamp(age/(kind==="tree" ? (blast ? .87 : 1.22) : .39));
        const angle=(kind==="shrub" ? 1.5 : kind==="fence" ? 1.52 : 1.43)*
          (fall*fall*(1.6-.6*fall));
        next.set(site,{...event,broken,fall,tilt:angle,age});
      }
    }
    for(const [id,record] of records) {
      const {log}=record;
      if(id===clip?.id) {
        for(const event of log) {
          if(event.at>now)break;
          apply(event,time-secondsAt(c.reviewClock,event.at));
        }
      } else if(record.wego && (!clip||record.round<clip.round))
        for(const event of log)apply(event,Infinity);
    }
    if(!clip)for(const event of live)apply(event,Math.max(0,now-event.at));
    stages.clear();
    if(clip?.initialTerrain) {
      for(const t of clip.initialTerrain) stages.set(t.key,t.damage);
      for(const step of c.steps) if(step.event?.damage && step.start+step.impact<=now)
        stages.set(step.event.to,step.event.damage);
    }
    const level=key=>clip ? stages.get(key) : view.engineRef.getTile(key)?.damage;
    const closed=view.landscape.crossings.filter(b=>level(b.key)>=4).map(b=>b.key).join("/");
    if(closed!==destroyedBridges) {view.cutawayKey=null;destroyedBridges=closed;}
    if(field && (!clip || clip.initialTerrain)) {
      for(const site of sites) {
        const damage=level(site.tileKey);
        if(!damage)continue;
        if(site.destructible==="house") next.set(site,{stage:damage>=3?2:1});
        else if(!next.has(site) && damage>=3 &&
          (site.destructible!=="tree" || Math.sin(site.x*817+site.z*433)>0)) {
          affected.add(site);
          apply({site,blast:true,power:1,angle:site.rot},Infinity);
        }
      }
    }
    let changed=next.size!==state.size || view.lastDamageRevision!==field?.revision;
    view.lastDamageRevision=field?.revision;
    for(const [site,hit] of next) {
      const old=state.get(site);
      if(!old || old.stage!==hit.stage || old.fall!==hit.fall || old.broken!==hit.broken ||
         old.angle!==hit.angle)changed=true;
    }
    if(changed)view.cutawayKey=null;
    state=next;
  }
  function pose(batch,site,j,hidden) {
    if(batch.userData.bridge) return (view.cinema ? stages.get(site.key) : view.engineRef.getTile(site.key)?.damage)>=4;
    const kind=site.destructible;
    if(!kind)return hidden;
    const hit=state.get(site);
    if(kind==="house") {
      return hidden || batch.userData.damageStage!==-1 && (hit?.stage??0)!==(batch.userData.damageStage??0);
    }
    if(!affected.has(site))return hidden;
    // Always start at the planted transform, even after a backward seek
    // or when the tree moves between nearby and distant instance batches.
    const o=view.dummy;
    o.position.set(site.x,site.y,site.z);
    o.rotation.set(0,site.rot,0);
    o.scale.set(site.w??site.s,site.h??site.s,site.d??site.s);
    color.set(site.c??0xffffff);
    if(hit) {
      axis.set(Math.cos(hit.angle),0,-Math.sin(hit.angle));
      rotation.setFromAxisAngle(axis,hit.tilt);
      o.quaternion.premultiply(rotation);
      if(kind==="shrub")o.scale.y*=1-.83*hit.fall;
      if(hit.blast)color.multiplyScalar(1-.74*hit.fall);
      if(hit.broken && batch.userData.leaves)hidden=true;
      if(hit.broken)o.scale.y*=1-.43*hit.fall;
    }
    o.updateMatrix();
    batch.setMatrixAt(j,o.matrix);
    batch.setColorAt(j,color);
    batch.instanceColor.needsUpdate=batch.instanceMatrix.needsUpdate=true;
    return hit ? (hit.broken && batch.userData.leaves) : hidden;
  }
  return {register,move,record,liveHit,update,pose,get state(){return state;},sites};
}
