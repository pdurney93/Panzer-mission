// A shot list is a monotonic edit of the public WEGO event track. All positions
// come from the replay rigs. The camera never queries the live enemy roster.
const clamp = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;

export function planFilm(c) {
  const friendly = (id) => c.baseUnits.get(id)?.side === 0;
  const beats = [];
  for (const s of c.steps) {
    const e = s.event;
    if (!e) continue;
    const incoming = s.kind === "strike" && friendly(e.targetId);
    const id = incoming ? e.targetId : e.unitId;
    if (!friendly(id) || !c.basePositions.has(id)) continue;
    const unit = c.baseUnits.get(id);
    const armour = unit.cls === "tank" || unit.cls === "antiTank";
    let weight;
    switch (s.kind) {
      case "strike":
        weight = 80 + Math.min(10, e.casualties || 0) * 4 + (armour ? 2 : 0);
        break;
      case "retreat":
        weight = 55;
        break;
      case "move":
        weight = armour ? 35 : unit.cls === "infantry" ? 29 : 23;
        break;
      case "capture":
        weight = 50;
        break;
      case "rotate":
        weight = 15;
        break;
      default:
        continue;
    }
    let beat = beats.at(-1);
    if (!beat || s.start - beat.time > 1.15) {
      beat = { time: s.start, options: [] };
      beats.push(beat);
    }
    beat.options.push({ s, id, incoming, weight });
  }
  if (!beats.length) return null;
  let last,
    clock = 0;
  const shots = [];
  function add(start, end, duration, kind, subject) {
    if (end - start < 0.001) return;
    shots.push({
      ...subject,
      vehicle: c.baseUnits.get(subject.id).method !== "leg",
      crossing:
        c.wegoMovesByUnit
          .get(subject.id)
          ?.some((m) => m.start >= start && m.start < end) ?? false,
      start,
      end,
      kind,
      at: clock,
      length: duration,
      index: shots.length,
    });
    clock += duration;
  }
  // Cut on first visual contact, so a newly spotted vehicle enters on the edit.
  const lead = beats.map((b, i) => {
    const score = (o) => o.weight - (last === o.id ? 12 : 0);
    b.best = b.options.sort((a, b) => score(b) - score(a))[0];
    last = b.best.id;
    const { s, incoming } = b.best;
    const previous = beats[i - 1]?.best.s;
    const start =
      s.start - (incoming && s.event.sourceVisible !== false ? 0 : 0.32);
    // Allow the previous round to land before following a retreat.
    const hold =
      previous?.kind === "strike" ? previous.start + previous.impact + 0.18 : 0;
    return Math.max(0, start, Math.min(hold, s.start));
  });
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i],
      best = b.best;
    if (!i) add(0, lead[0], 2.4, "establish", best);
    const end = lead[i + 1] ?? Math.min(c.duration, best.s.start + 1.82);
    const strike = best.s.kind === "strike";
    // Keep the impact and its immediate response in the same cut. Accelerate
    // empty intervals after the action without dropping any simulation time.
    const active = Math.min(end, best.s.start + (strike ? 1.12 : 1.05));
    const duration =
      (strike ? 3.1 : 2.25) + Math.min(0.55, (end - active) * 0.32);
    const kind = strike ? (best.incoming ? "impact" : "gun") : "track";
    add(lead[i], end, duration, kind, { ...best, active });

    if (i === beats.length - 1) add(end, c.duration, 2.8, "withdraw", best);
  }
  return { shots, duration: clock };
}

export function sampleFilm(film, seconds) {
  const shot =
    film.shots.find((s) => seconds < s.at + s.length) ?? film.shots.at(-1);
  const t = clamp((seconds - shot.at) / shot.length);
  const k = shot.active < shot.end ? 0.86 : 1;
  const time =
    t <= k
      ? mix(shot.start, shot.active ?? shot.end, t / k)
      : mix(shot.active, shot.end, (t - k) / (1 - k));
  return { shot, t, time };
}

// Retain strategic positions and distances. Compose a gun and a reverse angle
// along the actual shot axis instead of pulling the opponents together.
export function frameFilm(view, c, frame) {
  const { shot, t, time } = frame;
  const { s, id, index, kind } = shot;
  const camera = view.camera,
    unit = c.modelScale;
  const axis = s.path.at(-1).clone().sub(s.path[0]);
  const heading = axis.lengthSq() > 0.001 ? Math.atan2(axis.x, axis.z) : 0.48;
  const side = index % 2 ? 1 : -1;
  const drift = t - 0.5;
  let subject = id,
    radius,
    height,
    angle,
    lead = 0;
  const strike = kind === "gun" || kind === "impact";
  const impact = time >= s.start + s.impact - 0.08;
  const shooter = s.event.unitId,
    victim = s.event.targetId;
  const visible = (who) => view.unitVisuals.get(who)?.root.visible;
  if (strike) {
    if (!impact && s.event.sourceVisible !== false && visible(shooter))
      subject = shooter;
    else if (impact && visible(victim)) subject = victim;
  }
  const target = c.currentPositions.get(subject).clone();
  const infantry = c.baseUnits.get(subject).cls === "infantry";
  target.y += (infantry ? 0.39 : 0.47) * unit;
  switch (kind) {
    case "establish":
      radius = 4.45 - t * 2.35;
      height = 2.65 - t * 1.6;
      angle = heading + (shot.incoming ? 0 : Math.PI) + 0.36 - 0.16 * t;
      break;
    case "withdraw":
      radius = 1.45 + 4 * t;
      height = 0.76 + 2.75 * t;
      angle = 2.9 - 0.4 * t;
      break;
    case "track":
      radius = (infantry ? 1.89 + 0.24 * t : 3.18) * unit;
      height = (infantry ? 0.35 + 0.13 * t : 0.56 + 0.21 * t) * unit;
      angle = heading + side * (1.08 + 0.46 * drift);
      break;
    default: {
      const firing = subject === shooter && s.event.sourceVisible !== false;
      const near = axis.lengthSq() < 0.01;
      if (firing) {
        // Offset to one side so the horizon and distant target stay visible.
        radius = (4.45 - 0.39 * t) * unit;
        height = (1.3 - 0.18 * t) * unit;
        angle = heading + Math.PI - side * (0.31 + 0.09 * drift);
        lead = 0.63;
        target.y += 0.24 * unit;
      } else {
        radius = (3.62 - 0.62 * t) * unit;
        height = (index % 3 === 1 ? 0.74 : 1.18) * unit;
        angle = heading + side * (near ? 1.5 : 0.88 + 0.32 * drift);
        lead = near ? 0 : -0.59;
      }
      const age = time - s.start - (firing ? s.muzzleAt : s.impact);
      if (age >= 0) {
        const a = Math.exp(-6 * age) * (firing ? 0.029 : 0.059) * unit;
        target.x += a * Math.sin(age * 47);
        target.y += a * Math.cos(age * 33);
      }
    }
  }
  const subjectPosition = target.clone();
  target.x += Math.sin(heading) * lead * unit;
  target.z += Math.cos(heading) * lead * unit;
  radius *= Math.max(1, Math.min(1.9, 1.35 / camera.aspect));
  const eye = camera.position.copy(target);
  eye.x += Math.sin(angle) * radius;
  eye.z += Math.cos(angle) * radius;
  eye.y = Math.max(eye.y + height, view.filmGround(eye) + 0.42 * unit);
  view.controls.target.copy(target);
  camera.lookAt(target);
  c.focusDistance = eye.distanceTo(subjectPosition);
}
