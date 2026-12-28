// A shot list is a monotonic edit of the public WEGO event track. All positions
// come from the replay rigs. The camera never queries the live enemy roster.
import { worldMetre } from "./scale.js";
import { secondsAt, stepAt } from "./replayClock.js";
const clamp = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, t) => a + (b - a) * t;

export function planFilm(c) {
  const friendly = (id) => c.baseUnits.get(id)?.side === 0;
  const clock = c.reviewClock;
  const beats = [];
  for (const s of c.steps) {
    const e = s.event;
    if (!e) continue;
    const incoming = s.kind === "strike" && (e.offmap || friendly(e.targetId));
    const id = e.offmap ? e.observerId : incoming ? e.targetId : e.unitId;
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
    const time = secondsAt(clock, s.start);
    if (!beat || time - beat.time > 3.2) {
      beat = { time, options: [] };
      beats.push(beat);
    }
    beat.options.push({ s, id, incoming, weight });
  }
  if (!beats.length) return null;
  let last;
  const shots = [];
  function add(start, end, kind, subject) {
    if (end - start < 0.001) return;
    const at = secondsAt(clock, start);
    shots.push({
      ...subject,
      vehicle: c.baseUnits.get(subject.id).method !== "leg",
      moves: (c.wegoMovesByUnit.get(subject.id) ?? []).map((m) => [
        secondsAt(clock, m.start), secondsAt(clock, m.start + m.duration),
      ]),
      start,
      end,
      kind,
      at,
      length: secondsAt(clock, end) - at,
      index: shots.length,
    });
  }
  // Cut on first visual contact, so a newly spotted vehicle enters on the edit.
  const lead = beats.map((b, i) => {
    const score = (o) => o.weight - (last === o.id ? 12 : 0);
    b.best = b.options.sort((a, b) => score(b) - score(a))[0];
    last = b.best.id;
    const { s, incoming } = b.best;
    const previous = beats[i - 1]?.best.s;
    const at = secondsAt(clock, s.start);
    const leadTime = incoming && s.event.sourceVisible !== false ? 0 : 0.85;
    const hold = previous?.kind === "strike"
      ? secondsAt(clock, previous.start + previous.impact) + 0.45
      : 0;
    // A concurrent move can already be underway when we cut to it.
    // Keep the hit on screen, leaving room for the next shot.
    const latest = s.kind === "move" || s.kind === "retreat"
      ? Math.min(at + 1.5, secondsAt(clock, s.start + s.duration) - 0.5)
      : at;
    return stepAt(clock, Math.max(at - leadTime, Math.min(hold, latest)));
  });
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i],
      best = b.best;
    if (!i) add(0, lead[0], "establish", best);
    const end = lead[i + 1] ?? stepAt(clock,
      secondsAt(clock, best.s.start + best.s.duration) + 0.75);
    const strike = best.s.kind === "strike";
    const kind = strike ? (best.incoming ? "impact" : "gun") : "track";
    add(lead[i], end, kind, best);

    if (i === beats.length - 1) add(end, c.duration, "withdraw", best);
  }
  return { shots, clock, duration: clock.at(-1)[0] };
}

export function sampleFilm(film, seconds) {
  const shot =
    film.shots.find((s) => seconds < s.at + s.length) ?? film.shots.at(-1);
  const t = clamp((seconds - shot.at) / shot.length);
  const time = stepAt(film.clock, seconds);
  return { shot, t, time };
}

// Keep the same stride in tactical view and in articulated close-ups.
export function stride(distance, soldier) {
  const metres = distance / worldMetre;
  return metres * (2 * Math.PI / (2.25 + soldier * 0.045)) + soldier * 2.3;
}

// Solve each leg in the soldier's sagittal plane. The projected lengths come
// from the original joints so the soles stay on the ground as the hips drop.
function stepLeg(leg, hip, reach, lift, pitch) {
  const { top, calf, boot, knee, ankle } = leg.joints;
  leg.straight.visible = false;
  leg.flex.visible = true;
  leg.rotation.x = 0;
  const a = Math.hypot(knee[1], knee[2]);
  const b = Math.hypot(ankle[1] - knee[1], ankle[2] - knee[2]);
  const down = hip - 0.039 - lift;
  const distance = Math.max(Math.abs(a-b)+1e-6, Math.min(a + b, Math.hypot(down, reach)));
  const direction = Math.atan2(reach, down);
  const femur =
    direction +
    Math.acos(
      Math.max(-1, Math.min(1, (distance * distance + a * a - b * b) / (2 * a * distance))),
    );
  const tibia =
    direction -
    Math.acos(
      Math.max(-1, Math.min(1, (distance * distance + b * b - a * a) / (2 * b * distance))),
    );
  top.position.y = hip - leg.position.y;
  top.rotation.x = Math.atan2(knee[2], -knee[1]) - femur;
  calf.position.y = top.position.y - a * Math.cos(femur);
  calf.position.z = a * Math.sin(femur);
  calf.rotation.x = Math.atan2(ankle[2] - knee[2], knee[1] - ankle[1]) - tibia;
  boot.position.y = calf.position.y - b * Math.cos(tibia);
  boot.position.z = calf.position.z + b * Math.sin(tibia);
  boot.rotation.x = pitch;
}

// Measure both ends of the sole relative to the unposed figure. Sampling
// the last animated boot would feed the previous frame into a backward seek.
function plantLeg(view,man,leg,hip,reach,lift=0,pitch=0){
  const world=man.group.matrixWorld.elements;
  if (Math.abs(world[5])<1e-6) return stepLeg(leg,hip,reach,lift,pitch);
  const x=leg.position.x+leg.joints.ankle[0];
  const point=view.dummy.position;
  function surface(z){
    point.set(world[12]+world[0]*x+world[8]*z,
      world[13]+world[1]*x+world[9]*z,
      world[14]+world[2]*x+world[10]*z);
    return (view.filmGround(point)-point.y)/world[5];
  }
  const heel=surface(reach-.03), toe=surface(reach+.062);
  // Limit ankle flex across a sharp step and relax the foot on the upswing.
  const slope=Math.max(-.48,Math.min(.48,(toe-heel)/.092));
  const support=1-clamp(lift/.075);
  const ground=Math.max(-.061,Math.min(.054,heel+.03*slope));
  const sole=.039*(Math.hypot(1,slope)-1);
  stepLeg(leg,hip,reach,lift+support*(ground+sole),pitch-support*Math.atan(slope));
}

// V inspection shares the film joint solver. Bind values are absolute so
// repeated draws at one clock value cannot lower the hips a second time.
export function inspectSquad(view,visual,enabled,time) {
  if(!enabled && !visual.posedForInspection)return;
  visual.posedForInspection=enabled;
  visual.rig.soldiers.forEach((man,i)=>{
    if(!man.active)return;
    const {upper,head,shoulder}=man;
    const phase=i*2.39+visual.unitId*.67;
    const breath=Math.sin(time*2.1+phase);
    const stance=[.036,.129,.013,.061,.021,.095,.017,.067,.022,.12][i];
    const drop=enabled ? stance+.002*breath : 0;
    const hip=man.upperRestY-drop;
    upper.position.y=hip;
    upper.rotation.set(.055+.018*(i%4)+drop*1.31,
      (i%2 ? .04 : -.09)+(enabled ? .29*Math.sin(phase)+.025*breath:0),
      enabled ? .052*Math.cos(phase):0);
    if(enabled){
      head.rotation.x-=drop*1.18+.06;
      head.rotation.y+=.21*Math.cos(phase);
      shoulder.rotation.x=[.32,-.21,.15,.44,-.08,.19,.33,-.13,.15,-.2][i]+.015*breath;
    }
    for(const leg of [man.leftLeg,man.rightLeg]){
      if(enabled){
        const sign=leg.joints.ankle[2]>0?1:-1;
        const reach=sign>0 ? .05+drop*.48 : -.04-drop*.76;
        plantLeg(view,man,leg,hip,reach);
      }else{
        leg.straight.visible=true;
        leg.flex.visible=false;
      }
    }
  });
}

function followSquad(view, c, id, time) {
  const unit = view.unitVisuals.get(id);
  if (!unit?.root.visible || unit.wreckApplied) return;
  const move = c.unitMoveInfo.get(id);
  const pace = move?.speedEnv ?? 0;
  let since = Infinity;
  for (const e of c.effects) {
    if (e.time > time) break;
    if (e.kind === "explosion" && e.targetId === id) since = secondsAt(c.reviewClock,time) - secondsAt(c.reviewClock,e.time);
  }
  const ease = (x) => {
    const t = clamp(x);
    return t * t * (3 - 2 * t);
  };
  unit.rig.soldiers.forEach((man, i) => {
    if(!man.active)return;
    // A near miss brings the squad down at different instants. Relax back
    // into the existing pose without changing a unit's path or suppression.
    const age = since - [0.062, 0.109, 0.147, 0.085][i%4];
    const duck =
      ease(age / 0.155) *
      (1 - ease((age - 1.1 - i * 0.12) / 1.34)) *
      (1 - pace);
    const cycle = stride(move?.distance ?? 0, i);
    const sway = Math.sin(2.8 * time + i * 1.5);
    const stance=[.016,.077,.024,.054,.002][i%5];
    const ready=stance*(1-pace)*(1-duck);
    const hip =
      man.upper.position.y - ready -
      0.012 -
      (i%4) * 0.004 -
      (0.032 + 0.012 * Math.cos(cycle * 2)) * pace -
      Math.max([.148,.103,.124,.16][i%4],.102+stance) * duck;
    man.upper.position.y = hip;
    man.upper.rotation.x +=
      0.046 + ready*1.6 + 0.021 * sway + 0.145 * pace + [0.36, 0.445, 0.38, 0.31][i%4] * duck;
    man.head.rotation.x-=ready*1.5;
    const aim=c.unitStrikePose.get(id)?.aimT ?? 0;
    man.shoulder.rotation.x=(1-aim)*(.18*pace+[.15,.23,.05,.29][i%4]*(1-pace));
    man.upper.rotation.y += 0.084 * sway + (i % 2 ? 0.23 : -0.26) * duck;
    for (const [leg, sign] of [
      [man.leftLeg, 1],
      [man.rightLeg, -1],
    ]) {
      const swing = Math.max(0, Math.sin(cycle) * sign) * pace;
      const reach = mix(
        leg.joints.ankle[2] * (1 + 0.92 * duck),
        sign * Math.cos(cycle) * 0.126,
        pace,
      );
      plantLeg(
        view,man,leg,
        hip,
        reach,
        0.082 * swing,
        swing * (0.32 + 0.51 * sign * Math.cos(cycle)),
      );
    }
  });
  unit.root.updateMatrixWorld(true);
}

// The camera follows a public event. It never moves either combatant or
// promotes a previously unobserved shooter to the subject of a reverse shot.
export function frameFilm(view, c, frame) {
  const { shot, time } = frame;
  // Ease camera motion only. Action and cut times follow the recording.
  const t = frame.t * frame.t * (3 - 2 * frame.t);
  const { s, id, index, kind } = shot;
  const camera = view.camera,
    unit = c.modelScale;
  const axis = s.path.at(-1).clone().sub(s.path[0]);
  const heading =
    axis.lengthSq() > 0.001
      ? Math.atan2(axis.x, axis.z)
      : (c.unitYaws.get(id) ?? 0);
  const side = index % 2 ? 1 : -1;
  const drift = t - 0.5;
  const strike = kind === "gun" || kind === "impact";
  const shooter = s.event.unitId,
    victim = s.event.targetId;
  const visible = (who) =>
    c.currentPositions.has(who) && view.unitVisuals.get(who)?.root.visible;
  const flight = Math.max(0, s.impact - s.muzzleAt);
  const hitTime = s.start + s.impact;
  const reverse = hitTime - Math.min(0.09, flight * 0.24);
  let subject = id;
  const firing =
    strike &&
    time < reverse &&
    s.event.sourceVisible !== false &&
    visible(shooter);
  if (firing) subject = shooter;
  else if (strike && time >= reverse && visible(victim)) subject = victim;
  const infantry = c.baseUnits.get(subject)?.cls === "infantry";
  const point = s.event.offmap ? s.path.at(-1) : c.currentPositions.get(subject);
  const target = point.clone();
  const heavy = !!view.unitVisuals.get(subject)?.rig.detail;
  const centre = infantry ? 0.35 : heavy ? 0.375 : 0.32;
  let radius,
    height,
    angle,
    lead = 0,
    zoom,
    roll = 0;
  const seconds = shot.at + frame.t * shot.length;
  target.y += centre * unit;
  switch (kind) {
    case "establish":
      // Pick up the threatened unit from the side. Keep the horizon in
      // frame instead of flying down from the planning map.
      radius = 1.52 - 0.18 * t;
      height = (0.62 - 0.18 * t) * unit;
      angle = heading + side * (1.39 - 0.17 * t);
      lead = -0.43;
      zoom = 2.07;
      break;
    case "withdraw":
      radius = 0.93 + t * 0.74;
      height = (0.44 + 0.57 * t * t) * unit;
      angle = heading + side * (1.88 + 0.19 * t);
      lead = -0.32;
      zoom = 2.25;
      break;
    case "track":
      // A tracking vehicle a little ahead of the hull, or a reporter
      // walking alongside a section. Camera heights are relative to soil.
      radius = (infantry ? 2.48 : 3.7) * unit;
      height = (infantry ? 0.34 : 0.275 + 0.11 * t) * unit;
      angle =
        heading + side * (infantry ? 1.08 + 0.32 * drift : 1.11 + 0.29 * drift);
      zoom = infantry ? 1.73 : 2.08;
      lead = infantry ? 0.08 : 0.22;
      if (s.kind==="move" && view.unitVisuals.get(subject)?.rig.tracks) {
        // Let the vehicle pull past us. The rear three-quarter angle
        // keeps both contact patches and the newly cut ruts in frame.
        const start = secondsAt(c.reviewClock, s.start);
        const finish = secondsAt(c.reviewClock, s.start+s.duration);
        const f = clamp(((seconds-start)/(finish-start)-.14)/.81);
        const pan = f*f*(3-2*f);
        angle = heading+side*(1.08+1.59*pan);
        height = (.39+.96*pan)*unit;
        radius = (3.78+.87*pan)*unit;
        lead = .19-1.15*pan;
        zoom = 2.05-.26*pan;
      }
      break;
    default:
      if (firing) {
        radius = (heavy ? 3.75 : 3.1) * unit;
        angle = heading + side * (1.19 + 0.096 * drift);
        height = (0.38 - 0.08 * drift) * unit;
        lead = heavy ? 0.42 : 0.35;
        zoom = heavy ? 2.05 : 1.8;
        target.y += 0.069 * unit;
      } else {
        radius = (heavy ? 4.23 : 3.7) * unit;
        height = (0.47 - 0.09 * t) * unit;
        angle = heading + side * (2.09 - 0.135 * drift);
        lead = -0.29;
        zoom = 1.95;
        target.y += 0.12 * unit;
      }
  }
  if (infantry) {
    followSquad(view, c, subject, time);
    if (strike && !firing) {
      const age=seconds-secondsAt(c.reviewClock,hitTime);
      const comeBack=clamp((age-1.15)/2.7);
      const hold=1-comeBack*comeBack*(3-2*comeBack);
      // Hold the impact site through the fall, then catch the withdrawing men.
      if(age>0 && s.event.casualties>0) {
        const site=s.path.at(-1);
        target.x=mix(target.x,site.x,hold*.81);
        target.z=mix(target.z,site.z,hold*.81);
      }
      angle=heading + side*(1.12+.32*t);
      height=(1.08+.24*t)*unit;
      target.y-=.24*unit;
      lead=-.09;
      radius=3.42*unit;
      zoom=1.72;
    }
    if (kind === "withdraw") {
      angle = heading + side * (0.73 + 0.39 * t);
      height = (0.32 + 0.44 * t) * unit;
    }
  }
  if (strike && !firing && c.baseUnits.get(subject)?.cls === "antiTank") {
    angle = heading + side * 2.56;
    zoom = 1.54;
    height = 0.28 * unit;
  }
  // Very small lens and shoulder movement from absolute playback time.
  const shake = seconds * 3.17;
  const walk = kind === "track" && infantry ? 0.0042 : 0.0016;
  target.y += walk * (Math.sin(shake) + 0.38 * Math.sin(shake * 2.62));
  target.x += 0.0026 * Math.sin(shake * 0.74);
  target.z += 0.0017 * Math.cos(shake * 0.93);
  roll = 0.0028 * Math.sin(shake * 1.13);
  if (strike) {
    const age = time - (firing ? s.start + s.muzzleAt : hitTime);
    if (age >= 0) {
      const a = Math.exp(-10 * age) * (firing ? 0.008 : 0.015);
      target.x += a * Math.sin(age * 89);
      target.y += a * Math.cos(age * 71);
      roll += a * 1.16 * Math.cos(age * 54);
    }
  }
  target.x += Math.sin(heading) * lead * unit;
  target.z += Math.cos(heading) * lead * unit;
  if(c.lens) {
    const glass=c.lens==="binocular";
    angle=heading+side*2.68;
    radius=glass?2.4:1.02;
    height=worldMetre*1.64;
    zoom=glass?4.5:1.22;
    roll=0;
    target.copy(point);
    target.y+=worldMetre*(infantry?.98:1.38);
  }
  radius *= Math.max(1, Math.min(2.6, 1.84 / camera.aspect));
  const eye = camera.position.copy(target);
  eye.x += Math.sin(angle) * radius;
  eye.z += Math.cos(angle) * radius;
  eye.y = Math.max(point.y + height, view.filmGround(eye) + 0.039);
  // Make the smallest rise needed to see over a bank or a crest.
  const probe = target.clone();
  for (let i = 2; i < 12; i++) {
    const f = i / 12;
    probe.lerpVectors(target, eye, f);
    eye.y += Math.max(0, (view.filmGround(probe) + 0.018 - probe.y) / f);
  }
  view.controls.target.copy(target);
  camera.lookAt(target);
  camera.rotateZ(roll);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  c.focusDistance = Math.max(
    0.12,
    eye.distanceTo(point) - unit * (infantry ? 0.16 : 0.25),
  );
  c.filmClock = seconds;
}

// Apply the low sun and cooler ambient light only while the director renders.
// The other camera and the planning table retain their own light and fog.
export function filmLight(view) {
  const { sun, hemi, scene, sky } = view;
  const clear = view.weather === "clear";
  const old = [
    sun.position.clone(),
    sun.color.clone(),
    sun.intensity,
    hemi.color.clone(),
    hemi.intensity,
    scene.fog.color.clone(),
    scene.fog.far,
    sky.material.color.clone(),
  ];
  sun.position.copy(sun.target.position);
  sun.position.x -= 32;
  sun.position.y += clear ? 15 : 27;
  sun.position.z -= 24;
  sun.color.setHex(clear ? 0xffdba9 : 0xe7e9f1);
  sun.intensity *= clear ? 1.62 : 1.21;
  hemi.color.setHex(0xb8d4f4);
  hemi.intensity *= 0.81;
  scene.fog.color.setHex(clear ? 0xb3c0c9 : 0x8c9da9);
  const day = clear && view.daylight && view.qualityTier==="high";
  if(day) {
    hemi.intensity *= 1.32;
    sun.intensity *= .82;
    scene.fog.color.setHex(0x95aabb);
  }
  // Keep the weather gradient relative to the camera. A short absolute
  // cutoff flattened entire stands of trees into the horizon colour.
  const hazeDepth = clear ? (day ? 73 : 46) : view.weather === "rain" ? 29 : 35;
  scene.fog.far = scene.fog.near + hazeDepth;
  sky.material.color.setScalar(clear ? 1.11 : 0.76);
  return () => {
    sun.position.copy(old[0]);
    sun.color.copy(old[1]);
    sun.intensity = old[2];
    hemi.color.copy(old[3]);
    hemi.intensity = old[4];
    scene.fog.color.copy(old[5]);
    scene.fog.far = old[6];
    sky.material.color.copy(old[7]);
  };
}
