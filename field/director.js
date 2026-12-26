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
  const lead = beats.map((b) =>
    Math.max(
      0,
      b.time -
        (b.options.some(
          (o) =>
            o.s.kind === "strike" &&
            o.s.event.sourceVisible !== false &&
            o.s.start === b.time,
        )
          ? 0
          : 0.32),
    ),
  );
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const score = (o) => o.weight - (last === o.id ? 12 : 0);
    const best = b.options.sort((a, b) => score(b) - score(a))[0];
    if (!i) add(0, lead[0], 2.4, "establish", best);
    const end = lead[i + 1] ?? Math.min(c.duration, b.time + 1.82);
    const strike = best.s.kind === "strike";
    // Keep the impact and its immediate response in the same cut. Accelerate
    // empty intervals after the action without dropping any simulation time.
    const active = Math.min(end, b.time + (strike ? 1.55 : 1.05));
    const duration =
      (strike ? 3.1 : 2.25) + Math.min(0.55, (end - active) * 0.32);
    const kind = strike ? (best.incoming ? "impact" : "gun") : "track";
    add(lead[i], end, duration, kind, { ...best, active });
    last = best.id;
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

export function frameFilm(view, c, frame) {
  const { shot, t, time } = frame;
  const { s, id, index, kind } = shot;
  const pos = c.currentPositions.get(id);
  const target = pos.clone(),
    camera = view.camera;
  const infantry = c.baseUnits.get(id).cls === "infantry";
  const axis = s.path.at(-1).clone().sub(s.path[0]);
  const heading = axis.lengthSq() > 0.001 ? Math.atan2(axis.x, axis.z) : 0.48;
  const side = index % 2 ? 1 : -1;
  const drift = t - 0.5;
  let radius, height, angle;
  target.y += infantry ? 0.39 : 0.45;
  switch (kind) {
    case "establish":
      radius = 10.4 - t * 3;
      height = 5.6 - t * 2.1;
      angle = 2.38 + 0.24 * t;
      break;
    case "withdraw":
      radius = 6 + 6 * t;
      height = 2.6 + 7 * t;
      angle = 2.9 - 0.33 * t;
      break;
    case "track":
      radius = infantry ? 2.65 : 3.12;
      height = 0.45 + 0.18 * t;
      angle = heading + side * (1.08 + 0.46 * drift);
      break;
    case "gun":
      radius = 3.35 - 0.45 * t;
      height = 0.83 - 0.37 * t;
      angle = heading + side * (2.29 + 0.24 * drift);
      target.x += Math.sin(heading) * 0.37;
      target.z += Math.cos(heading) * 0.37;
      break;
    default: {
      const close = axis.lengthSq() > 0.1 && axis.lengthSq() < 9;
      const crossing = c.wegoMovesByUnit
        .get(id)
        ?.some((m) => Math.abs(m.start - s.start) < 0.5);
      radius = (close ? 4.05 : 3.48) - 0.44 * t;
      height = (index % 3 === 1 ? 0.54 : 1.22) + 0.2 * t;
      angle = heading + side * (1.18 + 0.27 * drift);
      if (close && !crossing) target.addScaledVector(axis, -0.32);
      // On loss of visual contact cut to the friendly survivor or wreck.
      const ranges = c.wegoObservedIntervals.get(s.event.unitId);
      const contact =
        shot.incoming &&
        s.event.sourceVisible !== false &&
        ranges?.find(([from, to]) => from <= s.start && to >= s.start);
      if (contact && time > contact[1]) {
        target.copy(pos);
        target.y += 0.45;
        angle += 1.22;
        radius = 3.15 + 0.35 * t;
        height = 0.62;
      }
      break;
    }
  }
  // A timed, damped impulse gives the camera weight. No incremental easing
  // or random offsets, so seeking to a frame gives exactly the same pose.
  if (s.kind === "strike" && (kind === "impact" || kind === "gun")) {
    const age = time - s.start - (shot.incoming ? s.impact : s.muzzleAt);
    if (age >= 0) {
      const a = Math.exp(-6 * age) * (shot.incoming ? 0.064 : 0.028);
      target.x += a * Math.sin(age * 47);
      target.y += a * Math.cos(age * 33);
    }
  }
  radius *= Math.max(1, Math.min(1.9, 1.35 / camera.aspect));
  const eye = camera.position.copy(target);
  eye.x += Math.sin(angle) * radius;
  eye.z += Math.cos(angle) * radius;
  eye.y = Math.max(eye.y + height, view.groundHeight(eye.x, eye.z) + 0.42);
  view.controls.target.copy(target);
  camera.lookAt(target);
}
