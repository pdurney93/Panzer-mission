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
          events.push({...row, unitId:e.unitId, path:[...e.path],post:source?offset(e.post):undefined,moveSeconds:e.moveSeconds});
        break;
      case "strike":
        if (!source && !target) break;
        if (source || e.sourceVisible === true)
          Object.assign(row, {unitId:e.unitId, from:e.from, flight:e.flight});
        if (target) Object.assign(row, {targetId:e.targetId, casualties:e.casualties});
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
