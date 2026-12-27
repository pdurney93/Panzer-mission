// Orders use only the planning side's contacts and friendly dispositions.
// The host supplies distances, terrain and feasible firing solutions.
export const combinedArms = Object.freeze({
  spacing:2, support:1.3, flank:1.8, risk:1.6, rally:3, spreadFire:1.1,
});

export function planSequence(units) {
  const rank=u=>u.cls==="artillery"?0:u.cls==="antiTank"?1:
    u.cls==="infantry"?2:u.cls==="tank"?3:4;
  return [...units].sort((a,b)=>rank(a)-rank(b)||a.id-b.id);
}

export function formation(units, orders, tileFor) {
  const commitments=new Map(), friendly=[];
  const byId=new Map(orders.map(o=>[o.unitId,o]));
  for(const u of units) {
    const order=byId.get(u.id);
    if(order?.targetId!=null)
      commitments.set(order.targetId,(commitments.get(order.targetId)||0)+1);
    if(u.strength<=0 || u.withdrawal)continue;
    const pos=order?.destination ? tileFor(order.destination) : u;
    if(pos)friendly.push({id:u.id,cls:u.cls,pos,available:u.ammo>0 && u.suppression<6});
  }
  return {commitments,friendly};
}

export function engagementPriority(id, group, rules=combinedArms) {
  const assigned=group.commitments.get(id)??0;
  // A second section can exploit covering fire, a third risks wasting it.
  return assigned===1 ? .45*rules.support : -Math.max(0,assigned-1)*rules.spreadFire;
}

export function needsRally(unit) {
  return unit.strength<=unit.maxStrength*.4 || unit.suppression>=6 ||
    (unit.fatigue>=7 && unit.stress>=3);
}

export function positionValue(unit,tile,contacts,group,distance,canFlank,rules=combinedArms) {
  const escort=unit.cls==="tank" ? "infantry" : unit.cls==="infantry" ? "tank" : null;
  let nearby=0, supported=false, protectedByEscort=false;
  for(const ally of group.friendly) {
    if(ally.id===unit.id || !ally.available)continue;
    const d=distance(tile,ally.pos);
    if(d===0)nearby++;
    if(d<=rules.spacing) {
      supported=true;
      if(ally.cls===escort)protectedByEscort=true;
    }
  }
  let incoming=0, nearest=Infinity, current=Infinity, crossfire=false;
  for(const target of contacts) {
    const d=distance(tile,target);
    nearest=Math.min(nearest,d);
    current=Math.min(current,distance(unit,target));
    if(d<=target.range)incoming++;
    if(group.commitments.has(target.id) && d<=unit.range && canFlank(target))crossfire=true;
  }
  let value=protectedByEscort ? rules.support : 0;
  if(nearest<=3 && !supported)value-=rules.risk;
  if(unit.cls==="tank" && !protectedByEscort && (tile.type==="town"||tile.type==="forest"))
    value-=rules.risk;
  if(crossfire)value+=rules.flank;
  if(nearby)value-=nearby*.9;
  if(tile.fire)value-=8;
  if(tile.bridge && tile.damage)value-=tile.damage*.8;
  if(unit.method==="leg" && (tile.wrecks||tile.shellHoles?.length||tile.hedge&&tile.damage<3))value+=.8;
  if(needsRally(unit) && Number.isFinite(current)) {
    value+=rules.rally*Math.max(-2,Math.min(2,nearest-current));
    value-=rules.risk*incoming;
    if(tile.smoke)value+=1.6;
  }
  return value;
}
