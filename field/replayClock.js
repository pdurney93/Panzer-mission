// A single monotone clock for the entire review, independent of the edit.
// Each knot is [seconds on screen, recorded animation step time]. The game
// resolves simultaneous actions in short pulses. Preserve their ordering,
// including overlapping moves, without turning a hex into a half-second dash.
import { worldMetre } from "./scale.js";

export function reviewClock(c) {
  if (c.physical) return [[0,0],[c.duration,c.duration]];
  const windows = [];
  const edges = new Set([0, c.duration]);
  function allow(start, duration, seconds) {
    const end = Math.min(c.duration, start + duration);
    if (end <= start || duration <= 0) return;
    edges.add(start);
    edges.add(end);
    windows.push({ start, end, scale: seconds / duration });
  }
  for (const s of c.steps) {
    if (s.kind === "move" || s.kind === "retreat" || s.kind === "moveGroup") {
      for (const path of s.groupPaths ?? [s]) {
        const unit = c.baseUnits.get(path.unitId ?? s.event.unitId);
        // Metres per second at 1x. Walking/running soldiers, tracked armour
        // and wheeled scouts share one clock when they cross together.
        const speed = unit?.method === "leg" ? 3.5 : unit?.cls === "recon" ? 9 : 6.5;
        allow(s.start, s.duration, path.total / worldMetre / speed);
      }
    } else if (s.kind === "strike") {
      allow(s.start, s.muzzleAt, 1.4);
      allow(s.start + s.muzzleAt, s.duration - s.muzzleAt, 1.25);
    } else if (s.kind === "rotate") {
      allow(s.start, s.duration, 2.5);
    } else if (s.kind !== "establish" && s.kind !== "outro") {
      allow(s.start, s.duration, s.duration);
    }
  }
  const times = Array.from(edges).sort((a, b) => a - b);
  const knots = [[0, 0]];
  let elapsed = 0;
  for (let i = 1; i < times.length; i++) {
    const a = times[i - 1], b = times[i];
    // The slowest simultaneous participant sets the limit for this interval.
    let scale = 0;
    for (const w of windows)
      if (w.start <= a && w.end >= b) scale = Math.max(scale, w.scale);
    const dt = b - a;
    // Shorten long pauses only when no recorded action is in progress.
    elapsed += scale ? dt * Math.max(1, scale) : Math.min(dt, 2.4);
    if (elapsed > knots.at(-1)[0]) knots.push([elapsed, b]);
  }
  return knots;
}

function interpolate(knots, value, axis) {
  let lo = 0, hi = knots.length - 1;
  if (value <= knots[lo][axis]) return knots[lo][1-axis];
  if (value >= knots[hi][axis]) return knots[hi][1-axis];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (knots[mid][axis] <= value) lo = mid;
    else hi = mid;
  }
  const a = knots[lo], b = knots[hi];
  const t = (value - a[axis]) / (b[axis] - a[axis]);
  return a[1-axis] + t * (b[1-axis] - a[1-axis]);
}

export const stepAt = (knots, seconds) => interpolate(knots, seconds, 0);
export const secondsAt = (knots, step) => interpolate(knots, step, 1);
