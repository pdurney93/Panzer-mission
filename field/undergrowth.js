import { rutSampler } from "./ruts.js";
// One moving window of individual blades for ground-level cameras. Each site
// is anchored in the world. Camera movement only selects which sites to draw.
export function undergrowth(
  v,
  {
    Buffer,
    Attribute,
    noise,
    DoubleSide,
    Instanced,
    Color,
    handheld,
    nearestTile,
  },
) {
  // Folded leaves share the grass window. Give each
  // cluster its own rotation on the tangent plane of the ground.
  function litterGeometry() {
    const points=[],colors=[],normals=[];
    function triangle(a,b,c,tint){
      const u=b.map((x,i)=>x-a[i]),w=c.map((x,i)=>x-a[i]);
      const normal=[u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0]];
      const length=Math.hypot(...normal)*(normal[1]<0?-1:1);
      for(const point of [a,b,c]){
        points.push(...point);
        normals.push(...normal.map(n=>n/length));
        colors.push(tint.r,tint.g,tint.b);
      }
    }
    for(let i=0;i<13;i++){
      const angle=i*2.4, x=.032*Math.cos(angle),z=.032*Math.sin(angle);
      const dir=noise(i,64,5)*6.28,dx=Math.sin(dir),dz=Math.cos(dir);
      const h=.006+.009*noise(i,64,6);
      const vertex=(u,v,r)=>[x+h*(dx*u+dz*v),.0006+r*h,z+h*(dz*u-dx*v)];
      const base=vertex(-.48,0,.02),tip=vertex(.58,0,.14),fold=vertex(.11,0,.05);
      const tint=new Color([0x775031,0xa37b46,0x695337,0x806432,0x755c41][i%5]);
      for(const sign of [-1,1]){
        const edge=vertex(.03,sign*.25,.09+.15*noise(i,44,sign));
        triangle(base,edge,fold,tint);
        triangle(fold,edge,tip,tint);
      }
    }
    const geom=new Buffer();
    for(const [name,data] of [["position",points],["normal",normals],["color",colors]])
      geom.setAttribute(name,new Attribute(new Float32Array(data),3));
    return geom;
  }
  const xyz = [],
    rgb = [],
    normals = [];
  const n = handheld ? 14 : 20;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4,
      r = 0.032 * noise(i, 927, 1);
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    const w = 0.00081 + noise(i, 927, 2) * 0.00062,
      dx = Math.cos(a) * w,
      dz = -Math.sin(a) * w;
    const lean = 0.14 + noise(i, 927, 5) * 0.91,
      h = 0.013 + noise(i, 927, 8) * 0.026;
    const u = Math.sin(a),
      v = Math.cos(a);
    const light = noise(i, 927, 9) * 0.65 + 0.52;
    // A bent blade tapers towards its tip. Keep a single triangle on phones.
    function vertex(side, t, brightness) {
      const bend = t * t * h * lean;
      const width = side * (1 - 0.65 * t);
      xyz.push(
        x + dx * width + u * bend,
        h * t - 0.005 * (1 - t) + 0.002 * t,
        z + dz * width + v * bend,
      );
      const c = brightness * light;
      rgb.push(c * (1 + 0.13 * t), c, c * (1 - 0.16 * t));
      normals.push(
        u * (0.62 - 0.48 * t),
        0.74 + 0.22 * t,
        v * (0.62 - 0.48 * t),
      );
    }
    vertex(-1, 0, 0.22);
    vertex(1, 0, 0.24);
    if (!handheld) {
      vertex(-1, 0.57, 0.64);
      vertex(-1, 0.57, 0.64);
      vertex(1, 0, 0.24);
      vertex(1, 0.57, 0.65);
      vertex(-1, 0.57, 0.64);
      vertex(1, 0.57, 0.65);
    }
    vertex(0, 1, 1.12);
  }
  const geom = new Buffer();
  for (const [key, data] of [
    ["position", xyz],
    ["color", rgb],
    ["normal", normals],
  ])
    geom.setAttribute(key, new Attribute(new Float32Array(data), 3));
  const material = v.material({
    vertexColors: true,
    side: DoubleSide,
    roughness: 0.98,
    envMapIntensity: 0.12,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nnormal*=faceDirection;",
    );
    Object.assign(shader.uniforms, v.ruts.uniforms);
    shader.vertexShader =
      rutSampler +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
    #include <begin_vertex>
    vec3 tread=tracksAt(instanceMatrix[3].xz+position.xz);
    transformed.y-=.04*smoothstep(.12,.8,tread.r+tread.g*.7);
    transformed.y-=.115*smoothstep(1.45,2.24,length(cameraPosition-instanceMatrix[3].xyz));
   `,
      );
  };
  const step = handheld ? 18 : 21;
  const mesh = new Instanced(geom, material, 25 * step * step);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  v.battlefieldRoot.add(mesh);
  const litter=handheld ? null : new Instanced(litterGeometry(),material,25*step*step);
  if(litter){
    litter.frustumCulled=false;
    litter.receiveShadow=true;
    v.battlefieldRoot.add(litter);
  }
  const hues = [0x5c632e, 0x4c512d, 0x615d2e, 0x695d3a, 0x655936].map(
    (c) => new Color(c),
  );
  const tiles = new Map(v.engineRef.state.tiles.map((t) => [t.key, t.type]));
  const d=v.dummy.clone();
  function build(u, w) {
    const spots = [],leaves=[];
    for (let i = 0; i < step; i++)
      for (let j = 0; j < step; j++) {
        const a = u * step + i,
          b = w * step + j;
        const x = (a + noise(a, b, 764)) / step,
          z = (b + noise(a, b, 765)) / step;
        const y = v.soilHeight(x, z);
        if (
          y < 0.113 ||
          v.landscape.nearRoute(x, z, 0.14 + noise(a, b, 22) * 0.033) ||
          v.landscape.nearLot(x, z, 0.005)
        )
          continue;
        const tile = nearestTile(x, z);
        const woods = tiles.get(tile.q + "," + tile.r) === "forest";
        const patch =
          0.5 +
          0.27 * Math.sin(11 * x + z * 17) +
          0.22 * Math.cos(23 * z - 29 * x);
        const bank = y < 0.2;
        if(litter && woods && noise(a,b,854)<.38-.27*patch){
          const slopeX=(v.soilHeight(x+.012,z)-y)/.012;
          const slopeZ=(v.soilHeight(x,z+.012)-y)/.012;
          const size=.62+.71*noise(a,b,199);
          d.position.set(x,y,z);
          d.rotation.set(-Math.atan(slopeZ),noise(a,b,102)*6.28,Math.atan(slopeX),"XZY");
          d.scale.setScalar(size);
          d.updateMatrix();
          leaves.push(d.matrix.clone());
        }
        if (
          noise(a, b, 887) >
          (bank ? 0.94 : woods ? 0.41 : 0.64) + patch * 0.37
        )
          continue;
        const s = (0.42 + patch * 0.84) * (woods ? 0.68 : bank ? 1.88 : 1.1);
        d.position.set(x, y, z);
        d.rotation.set(0, noise(a, b, 41) * 6.28, 0,"XYZ");
        d.scale.set(1, s, 1);
        d.updateMatrix();
        const hue = Math.min(
          4,
          Math.floor(3.3 * noise(a, b, 766) + 0.7 * patch + (bank ? 0.79 : 0)),
        );
        spots.push([d.matrix.clone(), hues[hue]]);
      }
    return {spots,leaves};
  }
  let previous,
    cache = new Map();
  v.updateGrass = () => {
    const p = v.camera.position;
    mesh.visible =
      (v.qualityTier === "high" || (!handheld && (v.inspecting || v.cinema?.directed))) && p.y < 2.8 && v.controls.getDistance() < 6;
    if(litter)litter.visible=mesh.visible;
    if (!mesh.visible) return;
    const radius = v.qualityTier === "high" ? 2 : 1;
    const u = Math.floor(p.x),
      w = Math.floor(p.z),
      center = u + "/" + w + "/" + radius;
    if (previous === center) return;
    previous = center;
    const next = new Map();
    let count = 0,leafCount=0;
    for (let i = u - radius; i <= u + radius; i++)
      for (let j = w - radius; j <= w + radius; j++) {
        const key = i + "/" + j;
        const chunk = cache.get(key) ?? build(i, j);
        next.set(key, chunk);
        for(const m of chunk.leaves)litter.setMatrixAt(leafCount++,m);
        for (const [m, c] of chunk.spots) {
          mesh.setMatrixAt(count, m);
          mesh.setColorAt(count++, c);
        }
      }
    cache = next;
    if(litter){
      litter.count=leafCount;
      litter.instanceMatrix.needsUpdate=true;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
}
