// The host's turn-review events have already been filtered for the player.
// Never serialize the diagnostic clip, even when troops were spotted.
export function playerRecord(clip) {
  if (!clip || clip.kind !== "turn-review") throw TypeError("Expected a turn review");
  const own = new Set(clip.initialUnits.filter(u => u.side === 0).map(u => u.id));
  const offset = p => p && Number.isFinite(p.x) && Number.isFinite(p.z) ? {x:p.x,z:p.z} : undefined;
  const roster = units => units.filter(u => own.has(u.id)).map(
    ({id, q, r, strength, facing, archetype, post}) => ({id, q, r, strength, facing, archetype,post:offset(post)}));
  const events = [];
  for (const e of clip.events) {
    const source = own.has(e.unitId), target = own.has(e.targetId);
    const row = {type:e.type, simTime:e.simTime, pulse:e.pulse};
    switch (e.type) {
      case "rotate":
        if (source) events.push({...row, unitId:e.unitId, position:e.position, facing:e.facing});
        break;
      case "move":
      case "retreat":
        if (source || (e.type === 'move' && e.observed === true))
          events.push({...row, ...(source?{unitId:e.unitId,post:offset(e.post)}:{}),
            path:[...e.path],moveSeconds:e.moveSeconds, ramp:e.ramp});
        break;
      case "strike":
        const support = own.has(e.observerId) && ["smoke","he"].includes(e.offmap);
        if (!source && !target && !support) break;
        if (support) {
          row.offmap=e.offmap;
          row.targetPost=offset(e.targetPost);
          if(e.spottingRound)row.spottingRound=true;
          if(typeof e.adjusted==="boolean")row.adjusted=e.adjusted;
        }
        if(source && ["AP","HE"].includes(e.munition))row.munition=e.munition;
        if((target || support) && e.excavated)row.excavated=true;
        if (source || e.sourceVisible === true)
          Object.assign(row, { ...(source ? {unitId:e.unitId,post:offset(e.post)} : {}),
            from:e.from, flight:e.flight});
        if (target) Object.assign(row, {targetId:e.targetId, targetPost:offset(e.targetPost), casualties:e.casualties});
        events.push({...row, to:e.to});
        break;
      case "capture":
        if (source) events.push({...row, unitId:e.unitId, position:e.position});
        break;
    }
  }
  return {version:1, side:0, round:clip.round, weather:clip.weather,
    initialUnits:roster(clip.initialUnits), finalUnits:roster(clip.finalUnits), events};
}
