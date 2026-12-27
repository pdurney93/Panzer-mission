// Render short-form sound effects from replay cues at a fixed sample rate.
// This module needs neither Web Audio nor a network to produce PCM samples.
import { secondsAt } from "./replayClock.js";
import { sampleFilm } from "./director.js";

export const rate = 24000;
const tau = 2 * Math.PI;
const fade = (x) => Math.min(1, Math.max(0, x));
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
    const end = Math.round((shot.at + shot.length) * rate);
    let clank = 0,
      belt = 0;
    for (let i = Math.round(shot.at * rate); i < end; i++) {
      const t = i / rate,
        local = t - shot.at;
      let travel = 0;
      for (const [from, to] of shot.moves) {
        if (t >= from && t < to) {
          travel = fade((t - from) * 3) * fade((to - t) * 3);
          break;
        }
      }
      const motion = shot.vehicle ? travel : 0;
      const n = noise();
      wind += (n - wind) * 0.13;
      rumble += (n - rumble) * 0.018;
      phase += (19 + motion * 7 + Math.sin(t * 5) * 0.92 + 0.5 * wind) / rate;
      const ignition = phase % 1;
      const motor =
        Math.sin(phase * tau * 3) * 0.46 +
        Math.sin(phase * tau * 4) * 0.21 +
        wind;
      // Uneven tread contacts and the short resonance of metal plates.
      const close = fade(local * 4) * fade((shot.length - local) * 3);
      belt += (13 + motion * 3.6 + Math.sin(3.13 * t) * 0.65) / rate;
      const link = belt % 1;
      clank += (n - clank) * 0.42;
      const plate =
        (n * 0.064 + clank * 0.14 + Math.sin(phase * 94.7) * 0.054) *
        Math.exp(-13 * link);
      const steps = !shot.vehicle && travel
        ? close * travel *
          (0.23 * rumble + 0.036 * clank) *
          (Math.exp(-8 * ((t * 2.68) % 1)) +
            0.69 * Math.exp(-9 * ((t * 3.17 + 0.25) % 1)))
        : 0;
      pcm[i] =
        steps +
        motion * plate +
        0.22 * rumble +
        0.034 * wind +
        (0.02 + 0.154 * motion) * motor * (1 - 0.74 * ignition) +
        motion * n * 0.043 * Math.exp(-19 * ignition);
    }
  }
  for (const cue of cues) {
    if(cue.kind==="incoming") {
      // Descending shell, timed from the impact so seeking preserves sync.
      const end=Math.min(pcm.length,Math.floor(secondsAt(film.clock,cue.time)*rate));
      const start=Math.max(0,end-rate);
      for(let j=start;j<end;j++) {
        const x=(j-start)/rate;
        pcm[j]+=.09*x*x*(Math.sin(tau*(1280*x-390*x*x))+.45*noise());
      }
      continue;
    }
    if (!["explosion", "fire"].includes(cue.kind)) continue;
    const t = secondsAt(film.clock, cue.time);
    const fire = cue.kind === "fire";
    // Match the close recording to the strike being photographed.
    // Other simultaneous cues stay audible at reduced range and bandwidth.
    const { shot } = sampleFilm(film, t);
    const seen =
      shot.s.kind === "strike" &&
      Math.abs(
        shot.s.start + (fire ? shot.s.muzzleAt : shot.s.impact) - cue.time,
      ) < 0.002;
    const miss = seen && !fire && shot.s.event.outcome === "miss";
    const gain = seen ? (miss ? 0.68 : 1) : 0.34;
    const at = Math.floor(t * rate);
    let low = 0,
      mid = 0;
    const pitch = (fire ? 49 : miss ? 41 : 63) + 3.7 * noise();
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
      const crack =
        seen && !fire && !miss
          ? (Math.sin(3191 * x) +
              Math.sin(5243 * x) +
              0.57 * Math.sin(11277 * x)) *
            0.088 *
            Math.exp(-24 * x)
          : 0;
      const sample =
        gain *
        (seen
          ? detonation + crack
          : 0.69 * detonation + 0.71 * low * Math.exp(-1.8 * x)) *
        fade(j / 13);
      pcm[at + j] += sample;
      if (at + j + 3800 < pcm.length) pcm[at + j + 3800] += sample * 0.18;
      if (at + j + 7124 < pcm.length) pcm[at + j + 7124] += sample * 0.095;
      // Debris returns after the initial pressure pulse. Short grains are
      // seeded by the event so a second viewing has the same timing.
      if (seen && !fire && x > 0.12 && x < 1.7 && noise() > 0.996) {
        const strength = (miss ? 0.055 : 0.115) * Math.exp(-1.74 * x);
        const freq = 0.09 + 0.75 * Math.abs(noise());
        for (let k = 0; k < 420 && at + j + k < pcm.length; k++)
          pcm[at + j + k] +=
            strength * (noise() * 0.6 + Math.sin(k * freq)) * Math.exp(-k / 93);
      }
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
