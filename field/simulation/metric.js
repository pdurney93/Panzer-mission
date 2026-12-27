// Experimental metre-space geometry. This module does not modify saved games.
import { spacing } from './physics.js';
import { sweep } from './contact.js';

export const METRIC_VERSION = 1;
export function hexCentre(q, r, area = 4000) {
  const d = spacing({area});
  return {x: d * (q + r / 2), z: d * Math.sqrt(3) * r / 2};
}

// Bridge direction points along its deck. The supporting surface is separate
// from the ground below so the same location can contain a river and a deck.
export function bridge({id, x, z, yaw = 0, length, width, deckY, undersideY}) {
  if (!(length > 0 && width > 0 && deckY > undersideY)) throw RangeError('Invalid bridge');
  return {id, x, z, yaw, length, width, deckY, undersideY};
}
export function deckHeight(b, x, z) {
  const dx = x-b.x, dz = z-b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return Math.abs(dx*c-dz*s) <= b.width/2 && Math.abs(dx*s+dz*c) <= b.length/2 ? b.deckY : null;
}
export function vehicleFits(b, vehicleWidth, lateralOffset = 0) {
  return Math.abs(lateralOffset) + vehicleWidth / 2 <= b.width / 2;
}
export function lineOfSight(a, b, obstacles, ground) {
  return sweep(a, b, 0, obstacles, ground);
}

// Immutable timed records permit independent playback of concurrent events.
export function turnRecord(events, duration = 60) {
  if (!Number.isFinite(duration) || !(duration > 0)) throw RangeError('Invalid duration');
  const ids = new Set();
  const result = events.map(e => {
    if (typeof e.id !== 'string' || !e.id || ids.has(e.id)) throw RangeError('Invalid event ID');
    ids.add(e.id);
    if (!Number.isFinite(e.at) || e.at < 0 || e.at > duration) throw RangeError('Invalid event time');
    if (e.end !== undefined && (!Number.isFinite(e.end) || e.end < e.at || e.end > duration)) throw RangeError('Invalid event end');
    return structuredClone(e);
  }).sort((a,b) => a.at-b.at || (String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0));
  return {version: METRIC_VERSION, duration, events: result};
}
export function eventsAt(record, seconds) {
  return record.events.filter(e => e.at <= Math.max(0, Math.min(record.duration, seconds)));
}
