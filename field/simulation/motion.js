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
export function sweptHull(a, b, width, length, obstacle) {
  const dx=b.x-a.x, dz=b.z-a.z;
  const axes = yaw => [[Math.cos(yaw),-Math.sin(yaw)], [Math.sin(yaw),Math.cos(yaw)]];
  const hull=axes(Math.atan2(dx,dz)), wall=axes(obstacle.yaw || 0);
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
