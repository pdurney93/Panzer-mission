// Render short-form sound effects from replay cues at a fixed sample rate.
// This module needs neither Web Audio nor a network to produce PCM samples.
import { sampleFilm } from "./director.js";

export const rate = 24000;
const tau = 2 * Math.PI;
const fade = (x) => Math.min(1, Math.max(0, x));
function filmTime(film, time) {
  let a = 0,
    b = film.duration;
  for (let i = 0; i < 22; i++) {
    const mid = (a + b) / 2;
    if (sampleFilm(film, mid).time < time) a = mid;
    else b = mid;
  }
  return b;
}

export function mixEffects(film, cues) {
  let seed = 71235;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  const pcm = new Float32Array(Math.ceil(film.duration * rate));
  // Low wind, a distant idling engine, and track rattle under moving armour.
  let rumble = 0,
    wind = 0,
    phase = 0;
  for (const shot of film.shots) {
    const moving = shot.vehicle && (shot.kind === "track" || shot.crossing);
    const end = Math.round((shot.at + shot.length) * rate);
    for (let i = Math.round(shot.at * rate); i < end; i++) {
      const t = i / rate,
        local = t - shot.at;
      const motion = moving
        ? fade(local * 3) * fade((shot.length - local) * 2)
        : 0;
      const n = noise();
      wind += (n - wind) * 0.13;
      rumble += (n - rumble) * 0.018;
      phase += (19 + motion * 7 + Math.sin(t * 5) * 0.92 + 0.5 * wind) / rate;
      const ignition = phase % 1;
      const motor =
        Math.sin(phase * tau * 3) * 0.46 +
        Math.sin(phase * tau * 4) * 0.21 +
        wind;
      pcm[i] =
        0.22 * rumble +
        0.034 * wind +
        (0.02 + 0.154 * motion) * motor * (1 - 0.74 * ignition) +
        motion * n * 0.043 * Math.exp(-19 * ignition);
    }
  }
  for (const cue of cues) {
    if (!["explosion", "fire"].includes(cue.kind)) continue;
    const t = filmTime(film, cue.time);
    const fire = cue.kind === "fire";
    const at = Math.floor(t * rate);
    let low = 0,
      mid = 0;
    const pitch = fire ? 53 : 71;
    for (let j = 0; j < rate * 2.6 && j + at < pcm.length; j++) {
      const x = j / rate,
        n = noise();
      low += 0.026 * (n - low);
      mid += 0.19 * (n - mid);
      const punch = Math.sin(
        tau * (pitch * x + 1.75 * (1 - Math.exp(-67 * x))),
      );
      const detonation =
        punch * 0.45 * Math.exp(-14 * x) +
        mid * 1.3 * Math.exp(-10 * x) +
        n * (fire ? 0.63 : 0.42) * Math.exp(-65 * x) +
        low * 1.6 * Math.exp(-2.4 * x);
      const sample = detonation * fade(j / 13);
      pcm[at + j] += sample;
      if (at + j + 3800 < pcm.length) pcm[at + j + 3800] += sample * 0.18;
      if (at + j + 7124 < pcm.length) pcm[at + j + 7124] += sample * 0.095;
    }
  }
  for (let i = 0; i < pcm.length; i++)
    pcm[i] =
      Math.tanh(pcm[i] * 1.5) *
      0.88 *
      fade(i / 2000) *
      fade((pcm.length - i) / 7200);
  return pcm;
}

// Align a source to the film clock after pauses, seeks and speed changes.
export function syncEffects(audio, p, c) {
  if (!c.film || p.recording || !audio.ctx || !audio.master) return;
  const ctx = audio.ctx;
  if (p.paused || audio.muted) {
    stopEffects(p);
    return;
  }
  if (
    p.source &&
    p.rate === p.speed &&
    Math.abs((ctx.currentTime - p.origin) * p.rate - p.elapsed) < 0.14
  )
    return;
  stopEffects(p);
  if (!p.effects) {
    const samples = mixEffects(c.film, c.soundCues);
    p.effects = ctx.createBuffer(1, samples.length, rate);
    p.effects.copyToChannel(samples, 0);
  }
  if (p.elapsed >= p.effects.duration) return;
  const src = ctx.createBufferSource();
  src.buffer = p.effects;
  src.playbackRate.value = p.speed;
  src.connect(audio.master);
  p.rate = p.speed;
  p.origin = ctx.currentTime - p.elapsed / p.speed;
  p.source = src;
  src.start(0, p.elapsed);
}
export function stopEffects(p) {
  if (p?.source) {
    p.source.stop();
    p.source.disconnect();
    p.source = null;
  }
}
