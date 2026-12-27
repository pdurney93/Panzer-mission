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
