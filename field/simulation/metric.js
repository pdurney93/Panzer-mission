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
  if (![x,z,yaw,length,width,deckY,undersideY].every(Number.isFinite) || !(length > 0 && width > 0 && deckY > undersideY)) throw RangeError('Invalid bridge');
  return {id, x, z, yaw, length, width, deckY, undersideY};
}
export function deckHeight(b, x, z) {
  const dx = x-b.x, dz = z-b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return Math.abs(dx*c-dz*s) <= b.width/2 && Math.abs(dx*s+dz*c) <= b.length/2 ? b.deckY : null;
}
export function vehicleFits(b, vehicleWidth, lateralOffset = 0) {
  return Number.isFinite(vehicleWidth) && vehicleWidth > 0 && Number.isFinite(lateralOffset) && Math.abs(lateralOffset) + vehicleWidth / 2 <= b.width / 2;
}
// Full projected width between the rails, including the overhang in turns.
export function hullFitsBridge(b, {width,length,yaw=b.yaw}, lateralOffset=0) {
  if (![width,length,yaw].every(Number.isFinite) || width<=0 || length<=0) return false;
  const angle = yaw-b.yaw;
  return vehicleFits(b, width*Math.abs(Math.cos(angle))+length*Math.abs(Math.sin(angle)), lateralOffset);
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
  const seen = new WeakSet();
  function freeze(value) {
    if (value && typeof value === "object" && !seen.has(value)) {
      seen.add(value);
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  return freeze({version: METRIC_VERSION, duration, events: result});
}
export function eventsAt(record, seconds) {
  return record.events.filter(e => e.at <= Math.max(0, Math.min(record.duration, seconds)));
}

// World-space eye positions from local (right, forward) seats. The host
// supplies only occupied seats. Positive yaw turns the forward axis toward X.
export function eyePoints(origin, yaw, seats) {
  const s=Math.sin(yaw), c=Math.cos(yaw);
  return seats.map(({x,z,height})=>({
    x:origin.x+x*c+z*s, z:origin.z+z*c-x*s, y:origin.y+height,
  }));
}

export function silhouette(origin, height, clear) {
  const samples=[.27,.6,.9].map(f=>({...origin,y:origin.y+height*f}));
  const visible=samples.map(clear);
  const count=visible.filter(Boolean).length;
  return {fraction:count/3, hullDown:visible[2] && !visible[0],
    aim:visible[1] ? samples[1] : visible[2] ? samples[2] : visible[0] ? samples[0] : null};
}
