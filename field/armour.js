import { figurePaint } from "./illustration.js";
// Models by Joanthan To, CC BY 4.0. See CREDITS.md and tools/armour.
// One offline buffer per chassis. A bad asset leaves that unit's original
// procedural kit in service and does not prevent a mission from loading.
import { trackWorkshop } from "./tracks.js";
import { metre, profiles } from "./scale.js";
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
      const { parts, pivots, radius, axles, ends } = JSON.parse(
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
      stock.set(type, { meshes, pivots, radius, axles, ends });
    } catch (error) {
      console.warn("Armour fallback", type, error);
    }
  }),
);

function material(view, maps, type, british = false) {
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
      illustrated: view.terrainStyle,
      grime: { value: maps.grit },
      axisPaint: { value: camo ? 1 : 0 },
      stencil: { value: british ? [-100,-100,1] : stencil },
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
    shader.fragmentShader = figurePaint +
      io +
      "uniform sampler2D coat,grime;uniform float axisPaint;uniform vec3 stencil;\n" +
      shader.fragmentShader
        .replace("#include <opaque_fragment>", `
      if(illustrated>.5)
        outgoingLight=figureLight(outgoingLight,diffuseColor.rgb,normal,vViewPosition,sheet,1.);
      #include <opaque_fragment>
    `)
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
      // Gravity streaks on vertical plates, cast texture on rounded armour
      // and a broken wet tide line just above the running gear.
      vec2 vertical=vec2(N.x>N.z?P.z:P.x,P.y);
      float runoff=texture2D(grime,vertical*vec2(1.25,.112)).r;
      float wet=smoothstep(.37,.69,runoff)*(1.-N.y)*smoothstep(.24,.82,P.y);
      float fleck=texture2D(coat,sheet*5.81).r;
      float chips=smoothstep(.55,.76,paint.r*.38+fleck*.42+polished*.6);
      // Oxidation collects below broken paint, leaving polished edges exposed.
      float oxide=chips*runoff*(1.-polished)*(1.-dirt);
      plate=mix(plate,vec3(.19,.056,.018),oxide*.78);
      plate*=1.-.24*wet;
      plate=mix(plate,vec3(.23,.206,.158),clamp(polished*.38+chips*.57,0.,1.));
      plate*=clamp(.97+(paint.r-.4)*1.17+(dust-.51)*.86+(fine-.4)*.62,.49,1.59);
      float splash=smoothstep(.48,.66,mud*.42+dust*.28+fleck*.48)*clamp(1.65-P.y,0.,1.);
      plate=mix(plate,vec3(.088,.057,.032)*(.41+1.36*dust+.86*(fine-.4)),.61*dirt+.32*splash);
      plate+=vec3(.035,.029,.021)*smoothstep(.45,.66,mud)*max(stockN.y,0.);
      diffuseColor.rgb=plate*mix(.09,1.08,pow(cavity,1.3));
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
      float roughnessFactor=clamp(.716-.16*wet-.15*splash-.34*polished-.12*steel+.16*(dust-.5),.31,1.);
    `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
      float metalnessFactor=clamp(.08+.34*steel+.55*polished+.27*chips-.38*oxide,0.,1.)*(1.-dirt*.8);
    `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 rx=cross(dy,normal),ry=cross(normal,dx);
      float det=dot(dx,rx);
      float height=(.49*dust+.26*paint.r+.19*fine+.06*fleck)*(.00022+.00063*dirt)+.00043*splash;
      vec3 grad=sign(det)*(dFdx(height)*rx+dFdy(height)*ry);
      normal=normalize(normal-clamp(grad/max(abs(det),1.e-12),vec3(-.36),vec3(.36)));
    `,
        );
  };
  return m;
}

export function armourWorkshop(view, maps, Geometry, Attribute, Mesh, Parts, Instanced, Color) {
  const installTracks = trackWorkshop(view, Parts, Instanced, Color);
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
  let ukPaint;
  return (rig, type) => {
    if(rig.drive) {
      installTracks(rig,rig.drive.pattern,rig.drive.points,0,1);
      return;
    }
    if(type==="m8" || type==="greyhound222" || type==="airborneJeep" || type==="daimler") {
      // Scout tyres follow the sampled terrain independently of hull recoil.
      // Always start at bind height so scrubbing never integrates residuals.
      const rest=rig.wheels.map(w=>w.position.y);
      const sample=rig.wheels[0].position.clone();
      rig.tyres=(visual,turn)=>{
        const suspension=rig.suspension;
        suspension.updateWorldMatrix(true,false);
        const up=suspension.matrixWorld.elements[5];
        const roll=rig.wheels[0].rotation.x;
        for(const [i,w] of rig.wheels.entries()) {
          w.position.y=rest[i];
          if(!view.cinema || visual.wreckApplied || up<.001)continue;
          sample.copy(w.position).applyMatrix4(suspension.matrixWorld);
          const offset=(view.filmGround(sample)-sample.y)/up+rig.wheelRadius;
          w.position.y+=Math.max(-.115*metre,Math.min(.115*metre,offset));
          w.rotation.x=roll-w.position.x*turn/rig.wheelRadius;
        }
        suspension.updateWorldMatrix(false,true);
      };
      return;
    }
    const derivative = type === "m10" || type === "priest";
    const pattern = derivative ? "sherman" : type;
    const asset = stock.get(pattern);
    if (!asset && type !== "wespe") return;
    const { suspension, turret, gun, recoilSlide, muzzle } = rig;
    const chassis = suspension.children.filter((c) => c !== turret);
    const top = turret.children.filter((c) => c !== gun);
    const tube = recoilSlide.children.filter((c) => c !== muzzle);
    const hull = chassis.find((c) => c.isMesh).geometry;
    const rear = hull.boundingBox.min.z;
    if (derivative || type === "wespe") {
      // Keep the type-specific superstructure and gun, remove the
      // old shoe strip and any suspension being replaced below it.
      const ranges = suspension.userData.runningGear;
      const keep = [];
      for (let j=0; j<hull.attributes.position.count; j++)
        if (!ranges.some(([a,b]) => j>=a && j<b)) keep.push(j);
      hull.setIndex(keep);
    }
    if (type === "wespe") {
      const axle = rig.wheels.slice(0,5).map(w =>
        [w.position.y/metre,(w.position.z-rear)/metre,w.position.y/metre-.037]);
      const x = Math.abs(rig.wheels[0].position.x)/metre;
      const end = profiles.wespe[0] * .414 * 1.04 / 1.12;
      const centre = -rear/metre;
      axle.push([.56,centre-end,.315],[.56,centre+end,.315]);
      installTracks(rig, type, axle, rear, 1, (x-.082)/.933);
      return;
    }
    const { geometries, finish: stockFinish } = kitFor(pattern, asset);
    const british=rig.model==="firefly" || rig.model==="shermanUK";
    const finish=british ? (ukPaint ??= material(view,maps,pattern,true)) : stockFinish;
    const span = profiles[type][0] / profiles[pattern][0];
    const lateral = profiles[type][1] / profiles[pattern][1];
    const wheels = asset.pivots.slice(3,3+asset.axles).map(([y,z],i) =>
      [y,z*span, i < asset.axles-2 ? y-.037 : asset.ends[i-asset.axles+2][2]+.026]);
    const gear = [];
    for (let i=3; i<geometries.length; i++) {
      const part = new Mesh(geometries[i],finish);
      const [y,z] = asset.pivots[i];
      part.castShadow = part.receiveShadow = true;
      part.position.set(0,y*metre,rear+z*span*metre);
      part.scale.x = lateral;
      if (i >= 3+2*asset.axles) part.scale.z = span;
      suspension.add(part);
      gear.push(part);
    }
    installTracks(rig,pattern,wheels,rear,span,lateral);
    rig.tracks.gear = gear;
    rig.tracks.radii = [...Array(asset.axles-2).fill(asset.radius),...asset.ends.map(d=>d[2])];
    if (derivative) {
      for (const w of rig.wheels) w.visible = false;
      return;
    }
    const [, race, bore] = asset.pivots;
    // Preserve the proxy rest pose for geometry measurements.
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
    const full = geometries.slice(0,3).map((geometry, j) => {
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
      full: [...full,...gear],
      proxy: [...chassis, ...top, ...tube],
    };
  };
}
// One silhouette and finish at every magnification. The original kit
// remains in service only when this chassis has no loaded model.
export function showArmour(unit, turn = 0) {
  const { rig } = unit;
  if (rig.detail) {
    for (const piece of rig.detail.proxy) piece.visible = false;
    for (const piece of rig.detail.full) piece.visible = true;
  }
  if(rig.tyres)rig.tyres(unit,turn);
  const drive = rig.tracks;
  if (!drive) return;
  const distance = rig.wheels[0].rotation.x * rig.wheelRadius / metre;
  drive.update(distance, turn, unit);
  if (!drive.gear) {
    for (let j=0; j<rig.wheels.length; j++) {
      const side = j < drive.axles.length ? 0 : 1;
      rig.wheels[j].rotation.x = drive.travel[side]*metre/rig.wheelRadius;
    }
  } else {
    const n = drive.radii.length;
    for (let side=0; side<2; side++)
      for (let i=0; i<n; i++)
        drive.gear[side*n+i].rotation.x = drive.travel[side]/drive.radii[i];
  }
}
