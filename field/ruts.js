import { timeAt } from "./simulation/motion.js";
// World-space soil disturbance. Only player-visible movement events enter
// the history. The texture is a moving detail window over those paths.
import { visibleDrive } from "./destruction.js";
import { worldMetre } from "./scale.js";

export const rutSampler = `
uniform sampler2D wheelMarks;
uniform vec3 markWindow;
vec3 tracksAt(vec2 p){
  vec2 uv=(p-markWindow.xy)*markWindow.z+.5;
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  return texture2D(wheelMarks,clamp(uv,0.,1.)).rgb*(1.-smoothstep(.43,.5,edge));
}
`;

export function softGround(landscape, x, z) {
  for (const c of landscape.crossings) {
    const u=x-c.x, v=z-c.z;
    if (Math.abs(c.dx*u+c.dz*v)<c.half+.04 &&
        Math.abs(c.dz*u-c.dx*v)<.21) return false;
  }
  return landscape.height(x,z)>.078;
}

export function wheelMarks(view, ctx, texture, Vector, deform) {
  const next = new Vector(), size = ctx.canvas.width;
  texture.flipY = false;
  const uniforms = {wheelMarks:{value:texture}, markWindow:{value:next}};
  const history = new Map();
  let vertices = 0;
  let rev = 0, previous = "", count = 0;
  const random = i => {
    const a = Math.sin(i*857.91+19.47)*7654.99;
    return a-Math.floor(a);
  };

  function markPath(marks, id, points, start, duration, total, ramp) {
    const belt = view.unitVisuals.get(id)?.rig.tracks;
    if (!belt || !total) return;
    const pitch = belt.pitch*worldMetre, width = belt.width*worldMetre;
    let at = 0, travelled = 0;
    for (let j=1; j<points.length; j++) {
      const a = points[j-1], b = points[j];
      const d = a.distanceTo(b), flat = Math.hypot(b.x-a.x,b.z-a.z);
      if (flat<1e-6) continue;
      const sx = (b.x-a.x)/flat, sz = (b.z-a.z)/flat;
      for (; at<travelled+d; at+=pitch) {
        const t = (at-travelled)/d;
        for (const side of [-1,1]) {
          const axle = side*belt.offset*worldMetre;
          const x = a.x+t*(b.x-a.x)+sz*axle, z = a.z+t*(b.z-a.z)-sx*axle;
          if (!softGround(view.landscape,x,z)) continue;
          marks.push({x,z,sx,sz,at:start+timeAt(at/total,duration,ramp),width,pitch,
            seed:id*517+Math.round(at/pitch)*7+side, chevron:belt.chevron});
        }
      }
      travelled+=d;
    }
  }

  function record(clip,steps) {
    if (history.has(clip)) return;
    const units = new Map(clip.initialUnits.map(u=>[u.id,u]));
    const marks = [];
    for (const s of steps) {
      if (!["move","moveGroup","retreat"].includes(s.kind)) continue;
      for (const path of s.groupPaths ?? [s]) {
        const id = path.unitId ?? s.event.unitId;
        if (!visibleDrive(clip,units,s.event,id)) continue;
        markPath(marks,id,path.path,s.start,s.duration,path.total,s.ramp);
      }
    }
    view.damage.record(clip,steps,marks);
    marks.sort((a,b)=>a.at-b.at);
    history.set(clip,marks);
    // Keep recent turns for the map. Never show a future turn on rewind.
    while (history.size>4) history.delete(history.keys().next().value);
    rev++;
  }

  const live = [];
  function crater(point,strength) {
    live.push({x:point.x,z:point.z,blast:strength});
    if (live.length>5000) live.splice(0,live.length-5000);
    rev++;
  }
  function move(animation, progress) {
    view.damage.move(animation,progress);
    if (!animation.soil) {
      animation.soil=[];
      markPath(animation.soil,animation.unitId,animation.points,0,1,animation.total);
      animation.nextPrint=0;
    }
    const a=animation.soil;
    if (a[animation.nextPrint]?.at<=progress) {
      while (a[animation.nextPrint]?.at<=progress) live.push(a[animation.nextPrint++]);
      if (live.length>5000) live.splice(0,live.length-5000);
      rev++;
    }
  }

  // Red is the compacted centre, green the heaved berm, blue the grouser.
  // Paint in tread-local coordinates. Irregular edges are seeded by shoe.
  function draw(m,scale,x,z) {
    const {width:w,pitch:h,sx,sz,seed}=m;
    const px=(m.x-x)*scale+size/2, py=(m.z-z)*scale+size/2;
    if(m.blast) {
      const r=scale*.19*m.blast;
      if(px< -r||py< -r||px>size+r||py>size+r||!softGround(view.landscape,m.x,m.z))return;
      ctx.resetTransform();
      const gradient=ctx.createRadialGradient(px,py,0,px,py,r);
      gradient.addColorStop(0,"#ff00fa");
      gradient.addColorStop(.43,"#c4002b");
      gradient.addColorStop(.61,"#10af00");
      gradient.addColorStop(1,"rgba(0,68,0,0)");
      ctx.fillStyle=gradient;
      ctx.fillRect(px-r,py-r,2*r,2*r);
      return;
    }
    if(px< -12 || py< -12 || px>size+12 || py>size+12)return;
    ctx.setTransform(sz*w*scale,-sx*w*scale,sx*h*scale,sz*h*scale,px,py);
    ctx.fillStyle="#00b000";
    ctx.fillRect(-.57-random(seed)*.17,-.64,1.21+random(seed+2)*.2,1.34);
    ctx.fillStyle="#ee0000";
    ctx.fillRect(-.51,-.62,1.02,1.26);
    ctx.strokeStyle="#ff00ff";
    ctx.lineWidth=.29;
    ctx.beginPath();
    ctx.moveTo(-.46,-.18);
    ctx.lineTo(0,m.chevron ? .32 : -.18);
    ctx.lineTo(.46,-.18);
    ctx.stroke();
    ctx.fillStyle="#00ef00";
    ctx.fillRect((seed%3 ? 1:-1)*(.63+random(seed+5)*.26),-.34,.105,.42);
    count++;
  }
  function update() {
    const c=view.cinema, clip=c?.clip;
    const target=view.controls.target;
    const span = Math.min(64, Math.max(4,2**Math.ceil(Math.log2(view.controls.getDistance()*1.8))));
    const snap=span/8, x=Math.round(target.x/snap)*snap, z=Math.round(target.z/snap)*snap;
    const current = history.get(clip) ?? [];
    let end=0;
    while (end<current.length && current[end].at<=view.elapsed) end++;
    const engine=view.engineRef;
    const key=[rev,x,z,span,clip?.id,end,!!c,c?0:engine?.state.field?.revision].join("/");
    if(key===previous) return;
    previous=key;
    next.set(x,z,1/span);
    ctx.resetTransform();
    ctx.fillStyle="#000";
    ctx.fillRect(0,0,size,size);
    count=0;
    const scale=size/span;
    for(const [past,marks] of history) {
      if(past===clip || (clip && past.round>=clip.round)) continue;
      if(past.wego) for(const mark of marks) draw(mark,scale,x,z);
    }
    const holes = [];
    // During review, only restore holes that existed before the first pulse.
    if(engine?.ops) for(const entry of (c ? clip?.initialTerrain ?? [] : engine.state.tiles)) {
      if(!entry.shellHoles?.length)continue;
      const t=engine.getTile(entry.key), {api,metres}=engine.ops;
      if(!t)continue;
      const centre=api.world(t.q,t.r);
      for(const h of entry.shellHoles) {
        const hole={x:centre.x+h.x/metres,z:centre.z+h.z/metres,blast:1.45};
        holes.push(hole);
        draw(hole,scale,x,z);
      }
    }
    if (!c) for(const mark of live) draw(mark,scale,x,z);
    for(let j=0;j<end;j++) {
      if(current[j].excavation) holes.push(current[j].excavation);
      draw(current[j],scale,x,z);
    }
    vertices=deform(holes);
    texture.needsUpdate=true;
  }
  return {uniforms,record,move,crater,update,get count(){return count;},get displaced(){return vertices;}};
}
