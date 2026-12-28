import { secondsAt } from "./replayClock.js";
import { impactPoint } from "./destruction.js";
import { softGround } from "./ruts.js";
import { worldMetre, metre } from "./scale.js";
// A replay-only particle pass. All emitters are evaluated in seconds from a
// public cue or the recorded movement timeline. No integration or random state
// survives between frames, including when scrubbing backwards.
const clamp = (x) => Math.max(0, Math.min(1, x));
const random = (k) => {
  const x = Math.sin(k * 447.81 + 12.66) * 19148.376;
  return x - Math.floor(x);
};
const tau = Math.PI * 2;
const cap = 920;

const vertexShader = `
attribute vec4 pose, tint, field;
varying vec4 dye, shape;
varying vec2 local;
void main(){
  local=uv-.5;
  vec4 p=modelViewMatrix*vec4(position,1.);
  float c=cos(pose.z),s=sin(pose.z);
  p.xy+=mat2(c,s,-s,c)*(local*pose.xy);
  gl_Position=projectionMatrix*p;
  dye=tint;
  shape=field;
  dye.a*=smoothstep(.06,.21,-p.z);
}
`;
const fragmentShader = `
uniform sampler2D atlas;
varying vec4 dye,shape;
varying vec2 local;
void main(){
  float tile=shape.x;
  vec3 rgb=dye.rgb;
  float alpha=dye.a;
  if(tile < -2.5){
    vec2 p=local*2.;
    if(abs(p.x)+.37*abs(p.y)>.96 || abs(p.y)+.53*abs(p.x)>.92)discard;
    rgb*=.44+.74*smoothstep(-.73,.78,p.y-.36*p.x);
  }else if(tile<0.){
    vec2 p=abs(local)*2.;
    alpha*=max(0.,1.-dot(p,p));
    if(tile< -1.5)alpha=pow(alpha,2.);
  }else{
    vec2 uv=local+.5;
    vec2 cell=vec2(mod(tile,4.),3.-floor(tile*.25));
    // Each tile integrates light through a different 3D density field.
    // Turbulence stays local to a billow throughout its expansion.
    float w=shape.z;
    vec2 warp=sin(uv.yx*16.+w+sin(uv*7.-w))*.016;
    // Explicit LOD avoids tile bleed and invalid derivatives between
    // fragments on the spark and plume branches of this same draw.
    vec3 cloud=textureLod(atlas,(cell+clamp(uv+warp,.024,.976))*.25,0.).rgb;
    float rho=cloud.r*(1.-smoothstep(.35,.475,length(local)));
    float flame=shape.y;
    // Warm backscatter at the thin edges and cool, denser shadowed cores.
    float rim=smoothstep(.03,.28,rho)*(1.-smoothstep(.28,.73,rho));
    rgb*=.21+1.25*cloud.g+.19*(local.y+.5);
    rgb*=mix(vec3(1.),vec3(.78,.83,.9),rho);
    rgb+=vec3(.12,.092,.058)*rim*cloud.g;
    float heat=flame*clamp(1.43*cloud.b+.25*cloud.g+.06,0.,1.);
    rgb+=vec3(2.9,1.12,.3)*heat*smoothstep(.04,.305,heat)*vec3(1.,clamp(heat,.13,1.6),min(heat*heat,1.3));
    alpha*=rho;
  }
  if(alpha<.004)discard;
  gl_FragColor=vec4(rgb,alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function plumeLayer(view, atlas, { Geometry, Attribute, Shader, Mesh }) {
  const geometry = new Geometry();
  const attributes = {};
  for (const [key, n] of Object.entries({
    position: 3,
    pose: 4,
    tint: 4,
    field: 4,
    uv: 2,
  })) {
    const attr = new Attribute(new Float32Array(cap * 4 * n), n);
    geometry.setAttribute(key, attr);
    attributes[key] = attr;
  }
  const indices = [];
  for (let i = 0; i < cap; i++) {
    const j = i * 4;
    attributes.uv
      .setXY(j, 0, 0)
      .setXY(j + 1, 1, 0)
      .setXY(j + 2, 1, 1)
      .setXY(j + 3, 0, 1);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  geometry.setIndex(indices);
  const material = new Shader({
    uniforms: { atlas: { value: atlas } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 4;
  view.battlefieldRoot.add(mesh);

  const dust = [0.24, 0.174, 0.106],
    soil = [0.094, 0.061, 0.039],
    smoke = [0.31, 0.324, 0.336],
    soot = [0.039, 0.035, 0.033],
    flash = [2.9, 1.15, 0.28];
  const particles = [];
  let eye, lights;
  function puff(
    p,
    w,
    h,
    color,
    opacity,
    seed,
    angle = 0,
    heat = 0,
    clock = 0,
    mode = 0,
  ) {
    if (opacity <= 0.006 || w <= 0 || h <= 0) return;
    const distance = p.distanceToSquared(eye);
    if (distance > 180 || distance < 0.004) return;
    particles.push({
      p,
      w,
      h,
      color,
      opacity,
      tile: mode || Math.floor(random(seed) * 16),
      angle,
      heat,
      clock,
      distance,
    });
  }
  function light(p, brightness) {
    if (lights >= 2 || brightness < 0.002 || p.distanceToSquared(eye) > 6)
      return;
    const lamp = lights++ === 0 ? view.flashLightA : view.flashLightB;
    lamp.position.copy(p);
    lamp.intensity = brightness;
  }
  function muzzle(e, age) {
    const { from: p, seed } = e;
    const s = e.small ? 0.19 : 1;
    const along = e.to.clone().sub(p).normalize();
    const rise = 1 - Math.exp(-age * 13);
    const jet = clamp(1 - age / 0.064);
    if (jet > 0) {
      light(p, 0.125 * s * jet * jet);
      for (let i = 0; i < 7; i++) {
        const q = p
          .clone()
          .addScaledVector(
            along,
            s * (0.015 + i * 0.023) * (0.68 + 0.5 * rise),
          );
        const w = s * (0.052 + i * 0.009);
        q.y += (random(i + seed) - 0.5) * w * 0.33;
        puff(
          q,
          w,
          w,
          flash,
          jet * 0.99,
          i + seed,
          i * 2.1,
          2.3 * jet,
          age * 12,
        );
      }
      puff(p, 0.5 * s, 0.34 * s, [1, 0.45, 0.108], jet * 0.56, 0, 0, 0, 0, -2);
    }
    const fade = Math.exp(-age * 1.63);
    for (let i = 0; i < 14; i++) {
      const k = seed * 197 + i * 9,
        a = tau * random(k);
      const q = p
        .clone()
        .addScaledVector(along, s * rise * (0.031 + 0.268 * random(k + 1)));
      const lateral = (random(k + 2) - 0.5) * 0.237 * s * rise;
      q.x += along.z * lateral + age * 0.095;
      q.z -= along.x * lateral + age * 0.024;
      q.y += s * (0.071 * Math.cos(a) * rise + 0.075 * age);
      const w =
        s * (0.039 + 0.187 * rise + 0.12 * age) * (0.71 + 0.47 * random(k + 4));
      puff(
        q,
        w,
        w * 0.89,
        smoke,
        0.66 * fade,
        k,
        a + 0.45 * age,
        jet * 0.49,
        age * 1.6,
      );
    }
    // Low pressure front lifts dirt below the muzzle.
    if (s === 1)
      for (let i = 0; i < 13; i++) {
        const q = p.clone(),
          k = seed * 871 + i;
        const r = 0.39 * (1 - Math.exp(-age * 5));
        q.x += r * Math.cos(i * 2.4) + age * 0.08;
        q.z += r * Math.sin(i * 2.4);
        q.y = view.filmGround(q) + 0.016 + 0.051 * age;
        const w = 0.095 + r * 0.43;
        puff(
          q,
          w,
          w * 0.55,
          dust,
          0.48 * rise * fade,
          k,
          0.3 * random(k),
          0,
          age,
        );
      }
  }
  function impact(e, age, c) {
    const { seed } = e;
    const miss = e.outcome === "miss";
    const bounce = e.outcome === "ricochet";
    // Multiple incoming rounds can be separated by only a few milliseconds.
    const fatal =
      Math.abs((c.unitDeathTime.get(e.targetId) ?? Infinity) - e.time) < 1e-6;
    const centre=impactPoint(e.from,e.approach,e.outcome,seed);
    const foot=c.baseUnits.get(e.targetId)?.cls==="infantry";
    if(miss||foot)centre.y=view.filmGround(centre)+.014;
    const burst = clamp(1 - age / 0.139);
    const rise = 1 - Math.exp(-age * 8);
    const s = foot ? .34 : miss ? 0.61 : bounce ? 0.45 : fatal ? 0.96 : 0.7;
    if (!miss && burst > 0) {
      const q = centre.clone();
      q.y += 0.008;
      light(q, 0.31 * s * burst * burst);
      puff(q, 0.19 * s, 0.14 * s, flash, (fatal ? 0.56 : 0.24) * burst, 0, 0, 0, 0, -2);
    }
    // Fast fragments give way to heavier ballistic clods and their trails.
    if (age < 1.28)
      for (let i = 0; i < 72; i++) {
        const k = seed * 275 + i * 8,
          a = tau * random(k);
        const speed = s * (0.25 + random(k + 1) * 1.6),
          up = s * (0.14 + random(k + 2) * 1.98);
        const spark = !miss && i % 3 !== 0;
        const life = spark
          ? 0.07 + 0.37 * random(k + 3)
          : 0.4 + 0.89 * random(k + 3);
        if (age >= life) continue;
        const q = centre.clone(),
          d = speed * (1 - Math.exp(-2.85 * age)) * 0.351;
        q.x += Math.sin(a) * d;
        q.z += Math.cos(a) * d;
        q.y += up * age - 1.39 * age * age;
        if (q.y < centre.y - 0.098) continue;
        const span = (spark ? 0.029 : 0.004) * s * (0.8 + random(k + 4));
        const horiz =
          Math.sin(a) * view.camera.matrixWorld.elements[0] +
          Math.cos(a) * view.camera.matrixWorld.elements[2];
        const angle = Math.atan2(
          up - 2.78 * age,
          horiz * speed * Math.exp(-2.85 * age),
        );
        puff(
          q,
          span,
          spark ? 0.00185 : 0.0029,
          spark ? [4.2, 1.27, 0.21] : [0.028, 0.019, 0.014],
          clamp((life - age) * 7),
          0,
          angle,
          0,
          0,
          -1,
        );
      }
    // Uneven lobes of ejecta instead of a symmetric fireball.
    for (let i = 0; i < 21; i++) {
      const k = seed * 137 + i * 7,
        a = tau * random(k);
      const q = centre.clone(),
        d = rise * (0.037 + 0.182 * random(k + 1)) * s;
      q.x += Math.sin(a) * d + 0.093 * age;
      q.z += Math.cos(a) * d;
      q.y += s * (rise * (0.026 + 0.173 * random(k + 2)) + 0.15 * age);
      const w =
        s * (0.047 + 0.17 * rise + 0.17 * age) * (0.65 + 0.68 * random(k + 3));
      const hot = miss || (!fatal && e.outcome !== "penetration")
        ? 0
        : Math.exp(-age * (fatal ? 6.2 : 15)) * (1.1 + random(k + 4) * 2.45);
      puff(
        q,
        w,
        w * (0.98 + 0.29 * random(k + 5)),
        miss ? soil : fatal ? soot : smoke,
        0.92 * Math.exp(-age * (fatal ? 0.88 : 1.63)),
        k,
        a - 0.42 * age,
        hot,
        age * 2.8,
      );
    }
    // Dust carried up in narrow arcs, with the largest pieces leading.
    if (age < 1.14)
      for (let i = 0; i < 7; i++) {
        const k = seed * 17 + i * 11,
          a = tau * random(k);
        for (let j = 1; j <= 5; j++) {
          const f = j / 5,
            r = rise * f * s * (0.115 + 0.32 * random(k + 1));
          const q = centre.clone();
          q.x += Math.sin(a) * r + age * 0.04;
          q.z += Math.cos(a) * r;
          q.y +=
            s *
            f *
            Math.max(
              0,
              rise * (0.11 + 0.39 * random(k + 7)) - 0.21 * age * age,
            );
          const w = (0.091 - 0.047 * f + 0.078 * age) * s;
          puff(
            q,
            w,
            w * 1.46,
            soil,
            0.72 * clamp(1 - age * 1.11),
            k + j,
            Math.sin(a) * 0.66,
            0,
            age * 2,
          );
        }
      }
    if (age < 1.1)
      for (let i = 0; i < 15; i++) {
        const k = seed * 257 + i * 11,
          a = tau * random(k);
        const r = (0.1 + 0.37 * random(k + 1)) * s * rise;
        const q = centre.clone();
        q.x += Math.sin(a) * r;
        q.z += Math.cos(a) * r;
        q.y = view.filmGround(q) + 0.012 + age * 0.063;
        const w = (0.13 + rise * 0.24) * s;
        puff(
          q,
          w,
          w * 0.53,
          dust,
          rise * 0.58 * clamp(1 - age),
          k,
          0.4 * random(k + 2),
          burst * 0.64,
          age * 2,
        );
      }
  }
  function burn(p, age, id) {
    // A continuous hot source between cooling plumes on a knocked-out hull.
    const flame = p.clone();
    flame.y += 0.18;
    flame.x += 0.032;
    light(flame, 0.027 + 0.014 * Math.sin(age * 27));
    const last = Math.floor(age * 13);
    for (let i = Math.max(0, last - 43); i <= last; i++) {
      const t = age - i / 13,
        k = id * 991 + i * 9;
      const q = p.clone();
      q.y += 0.134 + t * (0.29 + 0.13 * random(k));
      q.x += t * 0.165 + (0.102 + 0.13 * t) * (random(k + 1) - 0.5);
      q.z += 0.19 * (random(k + 2) - 0.5) - t * 0.027;
      const w = (0.147 + 0.29 * t) * (0.62 + 0.6 * random(k + 4));
      const heat = clamp(1 - 3.44 * t) * (0.47 + random(k + 5) * 1.1);
      puff(
        q,
        w,
        w * 1.14,
        soot,
        0.96 * clamp(1 - t / 3.3),
        k,
        i * 1.43 - 0.27 * t,
        heat,
        2 * t,
      );
    }
  }
  // Fragments detach at the rear contact patch. Use real review seconds
  // for the ballistic arc even during slow or overlapping moves.
  function churn(p,yaw,t,id,factor,drive) {
    const sin=Math.sin(yaw), cos=Math.cos(yaw);
    const rear=drive.rear/metre+drive.axles[0][1];
    const rate=view.weather==="rain" ? 72 : 49;
    const last=Math.floor(t*rate);
    for (let n=last; n>last-27; n--) {
      const age=t-n/rate, k=id*379+n*11;
      const rise=1.1+2.2*random(k+1);
      const height=age*(rise-4.905*age);
      if(height<0) continue;
      const offset=(n%2?1:-1)*(drive.offset + drive.width*(random(k+2)-.5) + age*random(k+4)*1.42);
      const z=rear-age*(3.3+random(k+3)*3.9);
      const q=p.clone();
      q.x+=worldMetre*(cos*offset+sin*z);
      q.z+=worldMetre*(-sin*offset+cos*z);
      if(!softGround(view.landscape,q.x,q.z))continue;
      q.y=view.filmGround(q)+worldMetre*height;
      const size=worldMetre*(.024+random(k+5)**2*.088);
      puff(q,size,size*.76,soil,.96*factor,k,k+age*16,0,0,-3);
    }
  }
  function track(p, yaw, t, id, factor) {
    const rearX = -Math.sin(yaw),
      rearZ = -Math.cos(yaw);
    const last = Math.floor(t * 31);
    for (let j = 0; j < 22; j++) {
      const age = t - (last - j) / 31,
        k = last - j + id * 72;
      const side = (k % 2 ? 1 : -1) * (0.064 + 0.043 * random(k + 34));
      const back = 0.12 + age * 0.92 + 0.09 * random(k);
      const q = p.clone();
      q.x += rearX * back + rearZ * side;
      q.z += rearZ * back - rearX * side;
      q.y = view.filmGround(q) + 0.021 + 0.17 * age * random(k + 15);
      puff(
        q,
        0.145 + age * 0.38,
        0.091 + age * 0.26,
        dust,
        0.56 * factor * clamp(1 - age / 0.71),
        k,
        random(k + 44) - 0.5,
        0,
        age * 2,
      );
    }
  }
  return (c, t) => {
    mesh.visible = !!c?.directed;
    if (!mesh.visible) return;
    particles.length = lights = 0;
    view.flashLightA.intensity = view.flashLightB.intensity = 0;
    eye = view.camera.position;
    view.camera.updateMatrixWorld();
    for (const e of c.effects) {
      if (e.time > t) break;
      if (t >= e.endTime || eye.distanceToSquared(e.from) > 165) continue;
      const age = e.kind==="explosion" && c.baseUnits.get(e.targetId)?.cls==="infantry"
        ? secondsAt(c.reviewClock,t)-secondsAt(c.reviewClock,e.time) : t-e.time;
      if (e.kind === "muzzle") muzzle(e, age);
      if (e.kind === "explosion") impact(e, age, c);
    }
    for (const [id, u] of view.unitVisuals) {
      if (
        !u.root.visible ||
        !c.baseUnits.has(id) ||
        c.baseUnits.get(id).method === "leg"
      )
        continue;
      const p = u.root.position;
      if (
        u.wreckApplied && !u.rig.soldiers.length &&
        c.unitDeathTime.get(id) <= t &&
        p.distanceToSquared(eye) < 155
      )
        burn(p, t - c.unitDeathTime.get(id), id);
      else if (!u.rig.soldiers.length && c.unitMoveInfo.has(id) && p.distanceToSquared(eye)<15) {
        const yaw=c.unitYaws.get(id) ?? 0;
        const factor=c.unitMoveInfo.get(id).speedEnv;
        const pos=p.clone();
        pos.x-=.13*Math.sin(yaw);
        pos.z-=.13*Math.cos(yaw);
        if (!softGround(view.landscape,pos.x,pos.z)) continue;
        if (u.rig.tracks) churn(p,yaw,c.filmClock,id,factor,u.rig.tracks);
        if (view.weather!=="rain") track(p,yaw,c.filmClock,id,factor);
      }
    }
    for(const [site,hit] of view.damage.state) {
      if(hit.age>=2.6 || !hit.blast || Math.hypot(site.x-eye.x,site.z-eye.z)>6)continue;
      const house=site.destructible==="house", t=hit.age;
      const p=eye.clone().set(site.x,site.y,site.z);
      for(let j=0;j<(house?32:10);j++){
        const k=site.x*641+site.z*189+j*13;
        const speed=.12+random(k)*.59, angle=hit.angle+random(k+1)*4-2;
        const dir=p.clone().set(Math.sin(angle),0,Math.cos(angle));
        const q=p.clone().addScaledVector(dir,speed*t);
        q.y+=(house ? .24 : .08)+t*(.21+random(k+2)*.51)-.54*t*t;
        const w=.012+.028*random(k+3);
        if(q.y>site.y)puff(q,w,w*.53,house?soil:soot,.92,k,angle+8*t,0,0,-3);
        if(j%3===0) {
          q.copy(p).addScaledVector(dir,(.06+.2*t)*speed);
          q.y+=.1+t*(.07+.1*random(k+4));
          puff(q,.26+.31*t,.28+.24*t,house?dust:smoke,.58*(1-t/2.6),k,angle,0,t*1.8);
        }
      }
    }
    particles.sort((a, b) => b.distance - a.distance);
    const n = Math.min(particles.length, cap);
    const { position, pose, tint, field } = attributes;
    for (let i = 0; i < n; i++) {
      const { p, w, h, angle, color, opacity, tile, heat, clock } =
        particles[particles.length - n + i];
      for (let j = i * 4; j < i * 4 + 4; j++) {
        position.setXYZ(j, p.x, p.y, p.z);
        pose.setXYZW(j, w, h, angle, 0);
        tint.setXYZW(j, ...color, opacity);
        field.setXYZW(j, tile, heat, clock, 0);
      }
    }
    for (const attr of [position, pose, tint, field]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * 4 * attr.itemSize);
      attr.needsUpdate = true;
    }
    geometry.setDrawRange(0, n * 6);
    mesh.visible = n > 0;
  };
}
