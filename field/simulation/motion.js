// A symmetric trapezoidal velocity profile with a triangular short-hop limit.
// Time, distance, speed and acceleration are SI. No integration or frame state.
export function motion(distance, speed, acceleration) {
  if (![distance,speed,acceleration].every(Number.isFinite) ||
      distance < 0 || speed <= 0 || acceleration <= 0) throw RangeError("Invalid movement");
  const peak = Math.min(speed, Math.sqrt(distance * acceleration));
  const ramp = peak / acceleration;
  return {duration: peak ? distance / peak + ramp : 0, ramp};
}
export function distanceAt(t, duration, ramp) {
  t = Math.min(duration, Math.max(0,t));
  if (!duration) return 1;
  if (!ramp) return t / duration;
  const tail = Math.min(t,duration-t);
  const d = (tail < ramp ? tail*tail/(2*ramp) : tail-ramp/2)/(duration-ramp);
  return t > duration/2 ? 1-d : d;
}
export function timeAt(fraction, duration, ramp) {
  const f = Math.max(0, Math.min(1,fraction));
  const d = Math.min(f,1-f)*(duration-(ramp || 0));
  const t = !ramp ? d : d < ramp/2 ? Math.sqrt(2*ramp*d) : d+ramp/2;
  return f > .5 ? duration-t : t;
}

// Continuous separating-axis test against a stationary oriented rectangular
// obstacle. The moving hull follows the segment tangent. Re-test at each bend.
export function sweptHull(a, b, width, length, obstacle, yaw) {
  const dx=b.x-a.x, dz=b.z-a.z;
  const axes = yaw => [[Math.cos(yaw),-Math.sin(yaw)], [Math.sin(yaw),Math.cos(yaw)]];
  const hull=axes(yaw ?? Math.atan2(dx,dz)), wall=axes(obstacle.yaw || 0);
  const projection = (x,z,frame,w,l) =>
    w*Math.abs(x*frame[0][0]+z*frame[0][1]) + l*Math.abs(x*frame[1][0]+z*frame[1][1]);
  let enter=0, exit=1;
  for (const [x,z] of [...hull,...wall]) {
    const extent = projection(x,z,hull,width/2,length/2) +
      projection(x,z,wall,obstacle.halfWidth,obstacle.halfLength);
    const origin = (a.x-obstacle.x)*x+(a.z-obstacle.z)*z;
    const velocity = dx*x+dz*z;
    if (Math.abs(velocity)<1e-10) {
      if (Math.abs(origin)>extent) return false;
    } else {
      const lo=(-extent-origin)/velocity, hi=(extent-origin)/velocity;
      enter=Math.max(enter,Math.min(lo,hi));
      exit=Math.min(exit,Math.max(lo,hi));
      if (exit<enter) return false;
    }
  }
  return true;
}

export function canCross(deck, vehicle) {
  const capacity = (deck.limitTonnes ?? 55) * [1, .9, .7, .4, 0][deck.damage ?? 0];
  return vehicle.width + 2*Math.abs(vehicle.offset ?? 0) <= (deck.clearWidth ?? 4.26)
    && vehicle.tonnes > 0 && vehicle.tonnes <= capacity;
}

// Reserve the whole swept rectangle for an overlapping leg. This deliberately
// queues close followers when either driver's exact arrival time is uncertain.
export function corridor(a,b,width,length) {
  const dx=b.x-a.x, dz=b.z-a.z;
  return {x:(a.x+b.x)/2,z:(a.z+b.z)/2,yaw:Math.atan2(dx,dz),
    halfWidth:width/2,halfLength:(length+Math.hypot(dx,dz))/2};
}
export function reserveLeg(book,id,points,width,length,start,end) {
  if (!(start<end) || points.length<2) throw RangeError("Invalid leg");
  const pending=[];
  for (let i=1;i<points.length;i++) {
    const a=points[i-1], b=points[i];
    if (book.some(r=>r.id!==id && start<r.end && end>r.start &&
        sweptHull(a,b,width,length,r))) return false;
    pending.push({...corridor(a,b,width,length),start,end,id});
  }
  book.push(...pending);
  return true;
}

// Bound rotation between angular samples by the maximum corner arc length
// from the nearest sample. This also catches thin fences between samples.
export function pivotHits(body,yaw,obstacle) {
  const delta=Math.atan2(Math.sin(yaw-body.yaw),Math.cos(yaw-body.yaw));
  const steps=Math.max(1,Math.ceil(Math.abs(delta)*18/Math.PI));
  const radius=Math.hypot(body.halfLength,body.halfWidth);
  const pad=radius*Math.abs(delta)/(2*steps);
  for (let i=0;i<=steps;i++) {
    const turn={...body,yaw:body.yaw+delta*i/steps,
      halfWidth:body.halfWidth+pad,halfLength:body.halfLength+pad};
    if (sweptHull(obstacle,obstacle,2*obstacle.halfWidth,2*obstacle.halfLength,turn,obstacle.yaw??0)) return true;
  }
  return false;
}

// Physical guard rails. Centres, spans and clear opening are in metres.
// Test the curved approaches as well as the nominal width at deck centre.
export function bridgeRails(x,z,yaw,halfLength,opening=4.26) {
  const halfWidth=.06, offset=opening/2+halfWidth;
  return [-1,1].map(sign=>({
    x:x+sign*Math.cos(yaw)*offset,z:z-sign*Math.sin(yaw)*offset,
    yaw,halfWidth,halfLength,
  }));
}

export function routeHits(points,width,length,obstacle) {
  let previous;
  for(let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i];
    if(Math.hypot(b.x-a.x,b.z-a.z)<1e-7)continue;
    const yaw=Math.atan2(b.x-a.x,b.z-a.z);
    if(sweptHull(a,b,width,length,obstacle,yaw))return true;
    if(previous!==undefined && Math.abs(yaw-previous)>1e-7 &&
      pivotHits({...a,yaw:previous,halfLength:length/2,halfWidth:width/2},yaw,obstacle))return true;
    previous=yaw;
  }
  return false;
}
