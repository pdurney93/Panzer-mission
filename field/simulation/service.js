// Post-discharge stoppages. The round that caused one has already left the
// barrel. Use a separate deterministic draw so reliability checks cannot
// change penetration, casualties or the next weather sample.
export function firingDelay(unit,round,second=0) {
  return Math.max(0,(unit.service?.ready ?? 0) - ((round-1)*60+second));
}

export function checkBreech(unit,seed,round,second,baseRate=.012) {
  if (!unit.magazine || !Number.isFinite(second) || !(baseRate>0))return 0;
  const time=(round-1)*60+second;
  const previous=unit.service;
  const count=(previous?.count ?? 0)+1;
  const rapid=previous && time-previous.last<15 ? 1 : 0;
  const loader=unit.crew?.some(s=>s.role==="loader" && s.status!=="fit");
  const worn=Math.max(0,count-3);
  const chance=Math.min(1,baseRate*(1+.18*worn+rapid+.09*(unit.fatigue??0)));
  let bits=(seed^Math.imul(unit.id+1,0x9e3779b1)^Math.imul(count,0x85ebca6b)^time)>>>0;
  bits=Math.imul(bits^(bits>>>16),0x7feb352d);
  bits=Math.imul(bits^(bits>>>15),0x846ca68b);
  const draw=((bits^(bits>>>16))>>>0)/4294967296;
  const delay=draw<chance ? 10+5*rapid+(loader?10:0) : 0;
  unit.service={last:time,count,ready:time+delay};
  return delay;
}
