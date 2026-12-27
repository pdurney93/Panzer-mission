// Pure selectors. The adapter supplies live unit eligibility and tile identity.
export function commandPost(units) {
  let chosen=null;
  for(const u of units) {
    if(!u.leader || !u.comms || u.strength<=0)continue;
    const rank=u.commandPriority??0;
    if(!chosen || rank>(chosen.commandPriority??0) ||
      (rank===(chosen.commandPriority??0) && u.id<chosen.id))chosen=u;
  }
  return chosen;
}

export function aidTarget(medic,units,tile) {
  if(medic.movedThisTurn || medic.strength<=0 ||
     !medic.team?.some(s=>s.status==="fit" && ["medic","bearer"].includes(s.role)))return null;
  const patients=[];
  for(const unit of units) {
    if(unit.side!==medic.side || !unit.team) continue;
    for(const [slot,member] of unit.team.entries()) {
      if(member.status!=="wounded")continue;
      if(member.dropped ? member.dropped!==tile : unit.id!==medic.id)continue;
      patients.push({unit,member,slot});
    }
  }
  // Own casualties first, then other friendly sections, including those
  // which withdrew without their wounded. Never silently revive a casualty.
  patients.sort((a,b)=>Number(b.unit.id===medic.id)-Number(a.unit.id===medic.id) ||
    a.unit.id-b.unit.id || a.slot-b.slot);
  return patients[0]??null;
}

// Assign a recorded internal crew hit without consuming additional RNG.
// Front compartment hits prioritise the driver, side hits the fighting bay.
export function crewHit(crew, aspect, round) {
  const order=aspect==="front" ? ["driver","radio"] :
    aspect==="rear" ? ["loader","assistant"] : ["gunner","commander"];
  const active=crew.filter(s=>s.status==="fit");
  const casualty=active.find(s=>s.role===order[0]) ??
    active.find(s=>s.role===order[1]) ?? active[0];
  if(casualty) {
    casualty.status="wounded";
    casualty.round=round;
  }
  return casualty;
}

export function crewState(crew) {
  const absent=role=>crew?.some(s=>s.role===role && s.status!=="fit") ?? false;
  const count=crew?.filter(s=>s.status==="fit").length ?? 0;
  return {
    count,
    commander:!absent("commander"),
    driver:!absent("driver"),
    link:!absent("radio"),
    power:(absent("gunner") ? .7 : 1)*(absent("loader") ? .85 : 1),
  };
}
