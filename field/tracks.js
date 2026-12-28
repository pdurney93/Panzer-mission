// Coordinates within the suspension, in metres. Width, centreline offset,
// nominal pitch, height over the return rollers and shoe construction.
import { metre, worldMetre } from "./scale.js";

const patterns = {
  tiger:   [.725, 1.494, .13, 1.02, "bar"],
  cromwell:[.394, 1.207, .127, .926, "bar"],
  sexton:  [.421, 1.101, .1524, 1.082, "chevron"],
  sherman:  [.421, 1.068, .1524, 1.092, "chevron"],
  panzer4:  [.398, 1.215, .120,  1.079, "bar"],
  pershing: [.586, 1.378, .153,  1.259, "chevron"],
  panther:  [.660, 1.287, .153,  1.132, "bar"],
  wespe:    [.300, .933,  .092,   .902, "bar"],
};
const tau = 2 * Math.PI;

// Trace the common external tangents of the loaded road wheels and end
// wheels. Supporting points progress from the bottom towards the nose.
// Arc length, rather than angular travel, indexes the hinge centres.
export function trackLoop(wheels, top, slack) {
  const points = [];
  const rear = wheels.at(-2), front = wheels.at(-1);
  const supports = wheels.concat([
    [top - .1, rear[1] + .48, .1], [top - .1, front[1] - .48, .1],
  ]);
  let length = 0;
  function push(z, y) {
    const prev = points.at(-1);
    if (prev) length += Math.hypot(prev.z - z, prev.y - y);
    points.push({ z, y, at: length });
  }
  for (let i = 0; i <= 192; i++) {
    const a = (i % 192) * tau / 192;
    const nz = Math.sin(a), ny = -Math.cos(a);
    let best = -Infinity, z, y;
    for (const [cy, cz, r] of supports) {
      const d = nz * cz + ny * cy + r;
      if (d > best) {
        best = d;
        z = cz + nz * r;
        y = cy + ny * r;
      }
    }
    const last = points.at(-1);
    if (ny > .93 && last && last.z - z > .65) {
      const spans = Math.max(1, Math.round((last.z-z)/1.13));
      for (let j = 1; j < 12*spans; j++) {
        const u = j / (12*spans);
        push(last.z + u*(z-last.z),
          last.y + u*(y-last.y) - slack*Math.sin(u*spans*Math.PI)**2);
      }
    }
    push(z, y);
  }
  return { points, length };
}

export function hinge(loop, distance, out) {
  const { points, length } = loop;
  const d = distance - Math.floor(distance/length)*length;
  let lo = 0, hi = points.length-1;
  while (hi-lo > 1) {
    const m = (hi+lo) >> 1;
    if (points[m].at <= d) lo = m;
    else hi = m;
  }
  const a = points[lo], b = points[hi], t = (d-a.at)/(b.at-a.at);
  out.y = a.y + t*(b.y-a.y);
  out.z = a.z + t*(b.z-a.z);
}

// One shared, full three-dimensional shoe per pattern. In its bind pose
// +Y faces the wheels. The ends of the pin are visible outside the belt.
function shoe(Parts, width, pitch, style) {
  const p = new Parts(), w = width, len = pitch;
  const iron = 0x554d42, edge = 0x8d887e, oxide = 0x473d30;
  p.box(iron, w*.94, .032, len*.87);
  p.cyl(oxide, .018, .018, w+.006, 0, 0, -len*.5, 0, 0, Math.PI/2, 7);
  p.box(0x36302b, .033, .064, len*.48, 0, .045);
  for (const side of [-1,1]) {
    const x = side*w;
    p.box(0x65594c, .037, .042, len*.79, .46*x, .001, -len*.2);
    p.cyl(edge, .0115, .0115, .011, .5*x, 0, -len*.5, 0, 0, Math.PI/2, 7);
    if (style === "chevron") {
      p.box(0x352f29, .41*w, .023, len*.68, x*.196, -.022);
      p.box(0x756c59, .423*w, .013, len*.19, .192*x, -.034, 0, 0, side*.27);
    } else {
      p.box(oxide, .32*w, .01, len*.49, x*.227, -.017);
      p.box(edge, .047, .018, .018, .426*x, -.022, len*.22);
    }
  }
  if (style === "bar") {
    p.box(0x786e5c, .96*w, .024, .023, 0, -.024, -.012);
    p.box(edge, .87*w, .005, .012, 0, -.037, -.012);
  }
  return p;
}

export function trackWorkshop(view, Parts, Instanced, Color) {
  const cache = new Map();
  const finish = view.material({
    vertexColors: true, roughness: .73, metalness: .32, envMapIntensity: .46,
  });
  return (rig, pattern, wheels, rear, span, lateral = 1) => {
    const [width, gauge, nominal, top, style] = patterns[pattern];
    const key = [pattern,span,lateral].join("/");
    let kit = cache.get(key);
    if (!kit) {
      const loop = trackLoop(wheels, top, pattern==="panther" ? .045 : .017);
      const count = Math.round(loop.length/nominal), pitch = loop.length/count;
      const part = shoe(Parts, width, pitch, style);
      const dummy = part.buildInto(rig.suspension, finish);
      rig.suspension.remove(dummy);
      const geometry = view.geometry(dummy.geometry);
      geometry.scale(metre, metre, metre);
      kit = { loop, count, pitch, geometry };
      cache.set(key, kit);
    }
    const { loop, count, pitch, geometry } = kit;
    const mesh = new Instanced(geometry, finish, 2*count);
    mesh.name = "Track shoes";
    mesh.userData.dynamic = true;
    mesh.castShadow = mesh.receiveShadow = true;
    // A slight fixed variation travels with each casting.
    const tint = new Color();
    for (let j=0; j<2*count; j++) {
      const dirt = .78+.22*Math.sin(j*17.33) + .1*Math.cos(j*9.16);
      mesh.setColorAt(j, tint.setRGB(dirt*1.05,dirt,dirt*.94));
    }
    rig.suspension.add(mesh);
    const matrix = mesh.matrix.clone(), a = {}, b = {};
    const travel = [NaN, NaN];
    const offset = gauge*lateral;
    // Sample each side separately. The hub and lower run share the same
    // residual after subtracting the rigid suspension pitch and heave.
    const axles = wheels.slice(0,-2);
    const springs = [new Float32Array(axles.length),new Float32Array(axles.length)];
    const sample = { x: 0, z: 0 };
    function springHeight(z, y, deflection) {
      let i = 1;
      while (i < axles.length-1 && axles[i][1]<z) i++;
      const f = Math.min(1, Math.max(0,(z-axles[i-1][1])/(axles[i][1]-axles[i-1][1])));
      const drop = deflection[i-1] + f*(deflection[i]-deflection[i-1]);
      return drop*Math.max(0,1-y/.35);
    }
    function update(metres, turn, unit) {
      let changed = false;
      for (let side=0; side<2; side++) {
        const x = side ? offset : -offset;
        const distance = metres - x*turn;
        const flex = springs[side];
        let displaced = false;
        const yaw = rig.body.rotation.y;
        for (let j=0; j<axles.length; j++) {
          const [y,z] = axles[j];
          let dy = 0;
          if (unit && view.cinema && !unit.wreckApplied) {
            const root = unit.root.position, localZ = rear/metre + z;
            sample.x = root.x + worldMetre*(x*Math.cos(yaw)+localZ*Math.sin(yaw));
            sample.z = root.z + worldMetre*(localZ*Math.cos(yaw)-x*Math.sin(yaw));
            const ground = (view.filmGround(sample)-root.y)/worldMetre;
            const residual = ground + localZ*Math.sin(rig.suspension.rotation.x)
              - rig.suspension.position.y/metre;
            dy = Math.fround(Math.min(.082,Math.max(-.082,residual)));
          }
          if (dy!==flex[j]) displaced = true;
          flex[j]=dy;
          const wheel = rig.tracks?.gear?.[side*(axles.length+2)+j]
            ?? ((pattern==="wespe" || rig.drive) ? rig.wheels[side*axles.length+j] : null);
          if (wheel) wheel.position.y=(y+dy)*metre;
        }
        if (!displaced && distance === travel[side]) continue;
        travel[side] = distance;
        changed = true;
        const phase = -distance % loop.length;
        hinge(loop, phase, a);
        a.y += springHeight(a.z,a.y,flex);
        for (let i=0; i<count; i++) {
          hinge(loop, phase+(i+1)*pitch, b);
          b.y += springHeight(b.z,b.y,flex);
          matrix.makeRotationX(-Math.atan2(b.y-a.y,b.z-a.z));
          matrix.setPosition(x*metre, (a.y+b.y)*.5*metre,
            rear + (a.z+b.z)*.5*metre);
          mesh.setMatrixAt(i+side*count, matrix);
          a.y=b.y; a.z=b.z;
        }
      }
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    }
    update(0,0);
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += pitch*metre;
    rig.tracks = { mesh, count, pitch, travel, loop, update, offset, rear, springs, axles, width, chevron:style==="chevron" };
  };
}
