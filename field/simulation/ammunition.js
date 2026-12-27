// One point represents a fire mission or engagement, not a single cartridge.
// Keep total ammunition authoritative for legacy saves, campaigns and supply.
export function loadout(unit, total=unit.ammo) {
  if (!unit.magazine) return null;
  const {capacityAP,ap,he}=unit.magazine;
  const capacityHE=unit.maxAmmo-capacityAP;
  let a=ap, b=he;
  // Fill missing types evenly, giving the scarcer proportion priority.
  if(a+b>total) {
    a=Math.round(total*capacityAP/unit.maxAmmo);
    b=total-a;
  }
  while(a+b<total && a+b<unit.maxAmmo) {
    if (a<capacityAP && (b>=capacityHE || a*capacityHE<=b*capacityAP)) a++;
    else b++;
  }
  return {ap:a,he:b,capacityAP};
}

export function prepareRack(unit, ratio) {
  if (!Number.isFinite(ratio) || !(unit.maxAmmo>0)) return;
  const capacityAP=Math.max(0,Math.min(unit.maxAmmo,Math.round(unit.maxAmmo*ratio)));
  if(unit.magazine?.capacityAP!==capacityAP)
    unit.magazine={capacityAP,ap:0,he:0};
  unit.magazine=loadout(unit);
}

export function chooseRound(rack, hardTarget, preference) {
  if(!rack || !(rack.ap+rack.he))return null;
  if(preference==="AP" && rack.ap>0)return "AP";
  if(preference==="HE" && rack.he>0)return "HE";
  if(hardTarget) return rack.ap ? "AP" : "HE";
  return rack.he ? "HE" : "AP";
}

export function expend(unit,hardTarget) {
  const rack=loadout(unit);
  const round=chooseRound(rack,hardTarget,unit.preferredRound);
  if(round) {
    if(round==="AP")rack.ap--;
    else rack.he--;
    unit.magazine=rack;
  }
  unit.ammo=Math.max(0,unit.ammo-1);
  return round;
}
