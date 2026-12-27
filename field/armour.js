// Models by Joanthan To, CC BY 4.0. See CREDITS.md and tools/armour.
// One offline buffer per chassis. A bad asset leaves that unit's original
// procedural kit in service and does not prevent a mission from loading.
import { metre, profiles, worldMetre } from "./scale.js";
const stock = new Map();
await Promise.all(
  ["sherman", "pershing", "panzer4", "panther"].map(async (type) => {
    try {
      const res = await fetch(
        new URL("../media/armour/" + type + ".bin", import.meta.url),
      );
      if (!res.ok) throw Error(res.statusText);
      const bytes = await new Response(
        res.body.pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer();
      const size = new DataView(bytes).getUint32(0, true);
      const { parts, pivots, radius } = JSON.parse(
        new TextDecoder().decode(new Uint8Array(bytes, 4, size)),
      );
      let cursor = size + 4;
      function read(T, n) {
        const view = new T(bytes, cursor, n);
        cursor += (view.byteLength + 3) & ~3;
        return view;
      }
      const meshes = parts.map(([n, m]) => ({
        position: read(Float32Array, 3 * n),
        normal: read(Int8Array, 3 * n),
        surface: read(Uint8Array, 3 * n),
        index: read(n > 65535 ? Uint32Array : Uint16Array, m),
      }));
      if (cursor !== bytes.byteLength || parts.length !== pivots.length)
        throw Error("Invalid mesh table");
      stock.set(type, { meshes, pivots, radius });
    } catch (error) {
      console.warn("Armour fallback", type, error);
    }
  }),
);

function material(view, maps, type) {
  const camo = type === "panther" || type === "panzer4";
  const stencil = {
    sherman: [3.22, 2.23, 0.316],
    pershing: [3.07, 2.136, 0.32],
    panther: [3.32, 2.38, 0.245],
    panzer4: [3.36, 1.968, 0.236],
  }[type];
  const m = view.material({
    roughness: 0.77,
    metalness: 0.12,
    envMapIntensity: 0.52,
    side: 2,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      coat: { value: maps.paint },
      grime: { value: maps.grit },
      axisPaint: { value: camo ? 1 : 0 },
      stencil: { value: stencil },
    });
    const io = "varying vec3 stockP,stockN,wear;\n";
    shader.vertexShader =
      io +
      "attribute vec3 patina;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      stockP=vec3(position.x*4.,uv);
      stockN=normal;
      wear=patina;
    `,
      );
    shader.fragmentShader =
      io +
      "uniform sampler2D coat,grime;uniform float axisPaint;uniform vec3 stencil;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
      vec3 P=stockP;
      vec3 N=abs(stockN);
      vec2 sheet=N.y>max(N.x,N.z)?P.xz:(N.x>N.z?P.zy:P.xy);
      vec2 sampleP=sheet*.29+vec2(.3,.2);
      vec3 paint=texture2D(coat,sampleP).rgb;
      float dust=texture2D(grime,sheet*.71).r;
      float fine=texture2D(coat,sheet*2.3).r;
      float mud=texture2D(grime,sheet*.17+.1).r;
      float cavity=clamp(wear.r,0.,1.);
      float polished=wear.g*smoothstep(.38,.65,paint.r+fine*.23);
      float kind=floor(wear.b*255.+.5);
      float steel=1.-step(.5,abs(kind-1.));
      float dirt=clamp((.94-P.y)*.92+2.*(mud-.51)+1.2*(dust-.5),0.,1.);
      vec3 plate=vec3(.115,.112,.065);
      if(axisPaint>.5){
        vec2 q=P.zy+P.x*vec2(.51,.33);
        float stain=texture2D(grime,q*.145).r;
        float line=sin(q.x*3.+1.45*sin(q.y*3.9+q.x)+1.1*sin(q.y*4.-q.x*1.3)+stain*4.);
        plate=mix(vec3(.29,.218,.12),vec3(.091,.103,.055),smoothstep(.13,.54,line+(paint.r-.38)*1.6));
        plate=mix(plate,vec3(.134,.069,.043),smoothstep(.64,.98,-line+(stain-.5)*2.5));
      }
      if(kind==1.)plate=vec3(.058,.048,.039);
      if(kind==2.)plate=vec3(.025,.022,.019);
      if(kind==3.)plate=vec3(.168,.086,.038);
      // Project worn recognition marks in each turret's bind pose.
      vec2 st=(P.zy-stencil.xy)/stencil.z;
      float fade=smoothstep(.21,.52,paint.r+dust*.25)*smoothstep(.61,.86,N.x);
      vec3 chalk=vec3(.62,.583,.505);
      if(axisPaint>.5){
        vec2 d=abs(st);
        float crossbar=min(d.x,d.y);
        float body=max(d.x,d.y);
        float edge=1.-smoothstep(.96,1.01,body);
        vec3 ink=mix(vec3(.014,.012,.009),chalk,smoothstep(.17,.215,crossbar));
        plate=mix(plate,ink,fade*edge*(1.-smoothstep(.32,.36,crossbar)));
      }else{
        float a=abs(mod(atan(st.x,st.y)+.6283185,1.256637)-.6283185);
        float border=length(st)*cos(1.256637-a);
        plate=mix(plate,chalk,fade*.85*(1.-smoothstep(.3,.32,border)));
      }
      plate=mix(plate,vec3(.28,.241,.18),polished*.54);
      plate*=clamp(.97+(paint.r-.4)*1.66+(dust-.51)*1.11+(fine-.4)*1.06,.36,1.88);
      plate=mix(plate,vec3(.088,.057,.032)*(.34+1.36*dust+.92*(fine-.4)),.74*dirt);
      plate+=vec3(.035,.029,.021)*smoothstep(.45,.66,mud)*max(stockN.y,0.);
      diffuseColor.rgb=plate*mix(.09,1.08,pow(cavity,1.3));
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
      float roughnessFactor=clamp(.72+.21*dirt-.3*polished-.13*steel+.16*(dust-.5),.31,1.);
    `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
      float metalnessFactor=(.12+.34*steel+.54*polished)*(1.-dirt*.8);
    `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 rx=cross(dy,normal),ry=cross(normal,dx);
      float det=dot(dx,rx);
      float height=(.53*dust+.31*paint.r+.16*fine)*(.00022+.00047*dirt);
      vec3 grad=sign(det)*(dFdx(height)*rx+dFdy(height)*ry);
      normal=normalize(normal-clamp(grad/max(abs(det),1.e-12),vec3(-.36),vec3(.36)));
    `,
        );
  };
  return m;
}

export function armourWorkshop(view, maps, Geometry, Attribute, Mesh) {
  const kits = new Map();
  function kitFor(type, asset) {
    if (!kits.has(type)) {
      const geometries = asset.meshes.map(
        ({ position, normal, surface, index }, i) => {
          const g = view.geometry(new Geometry());
          const [y, z] = asset.pivots[i];
          const uv = new Float32Array((position.length / 3) * 2);
          for (let p = 0, t = 0; p < position.length; p += 3) {
            uv[t++] = position[p + 1] / metre + y;
            uv[t++] = position[p + 2] / metre + z;
          }
          g.setAttribute("position", new Attribute(position, 3));
          g.setAttribute("normal", new Attribute(normal, 3, true));
          g.setAttribute("patina", new Attribute(surface, 3, true));
          // The existing wreck material uses vertex colours. Give it the
          // same contact shadows without reusing the live paint or stencils.
          const charred = new Uint8Array(surface.length);
          for (let k = 0; k < surface.length; k += 3) {
            const value = 16 + surface[k] * 0.29;
            charred[k] = value;
            charred[k + 1] = value * 0.85;
            charred[k + 2] = value * 0.73;
          }
          g.setAttribute("color", new Attribute(charred, 3, true));
          g.setAttribute("uv", new Attribute(uv, 2));
          g.setIndex(new Attribute(index, 1));
          return g;
        },
      );
      kits.set(type, { geometries, finish: material(view, maps, type) });
    }
    return kits.get(type);
  }
  return (rig, type) => {
    const asset = stock.get(type);
    if (!asset) return;
    const { geometries, finish } = kitFor(type, asset);
    const { suspension, turret, gun, recoilSlide, muzzle } = rig;
    const chassis = suspension.children.filter((c) => c !== turret);
    const top = turret.children.filter((c) => c !== gun);
    const tube = recoilSlide.children.filter((c) => c !== muzzle);
    const rear = chassis.find((c) => c.isMesh).geometry.boundingBox.min.z;
    const [, race, bore] = asset.pivots;
    // Move the pivots while retaining the distant model's rest pose.
    const oldTop = turret.position.clone();
    const oldBore = oldTop.clone().add(gun.position);
    turret.position.set(0, race[0] * metre, rear + race[1] * metre);
    rig.turretRestY = turret.position.y;
    gun.position
      .set(0, bore[0] * metre, rear + bore[1] * metre)
      .sub(turret.position);
    oldTop.sub(turret.position);
    oldBore.sub(turret.position).sub(gun.position);
    for (const part of top) part.position.add(oldTop);
    for (const part of tube) part.position.add(oldBore);
    muzzle.position.z = rig.barrelLength =
      (profiles[type][2] - bore[1]) * metre;
    const full = geometries.map((geometry, j) => {
      const piece = new Mesh(geometry, finish);
      const [y, z] = asset.pivots[j];
      if (j === 1) turret.add(piece);
      else if (j === 2) recoilSlide.add(piece);
      else {
        piece.position.set(0, y * metre, rear + z * metre);
        suspension.add(piece);
      }
      piece.castShadow = piece.receiveShadow = true;
      piece.visible = false;
      return piece;
    });
    rig.detail = {
      full,
      proxy: [...chassis, ...top, ...tube],
      radius: asset.radius * metre,
    };
  };
}
export function showArmour(unit, camera, close) {
  const rig = unit.rig;
  if (!rig.detail) return;
  const { full, proxy, radius } = rig.detail;
  const distance2 = unit.root.position.distanceToSquared(camera.position);
  // Perspective projection includes both vertical FOV and optical zoom.
  // Keep close shots detailed and promote distant armour above 4% of the frame.
  const scale = camera.projectionMatrix.elements[5] * 2.5 * worldMetre / 2;
  const enabled = !!close && (distance2 < 16 || scale * scale > .04 ** 2 * distance2);
  for (const piece of proxy) piece.visible = !enabled;
  for (const piece of full) piece.visible = enabled;
  if (enabled)
    for (let i = 3; i < full.length; i++)
      full[i].rotation.x =
        (rig.wheels[0].rotation.x * rig.wheelRadius) / radius;
}
