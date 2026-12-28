import { rutSampler } from "./ruts.js";
// All lengths are in the same coordinates as the river and road meshes.
// Each prototype can be shared between the whole map and the reflection pass.
export function vegetation(
  v,
  { oaks, pines, shrubs, grass, reeds, ferns, grove },
  {
    Parts,
    Cylinder,
    Plane,
    Vector,
    Color,
    merge,
    texture,
    instances,
    DoubleSide,
    handheld,
    noise,
  },
) {
  const tau = Math.PI * 2;
  const bark = v.material({
    map: texture(v, "bark_willow_diff"),
    roughness: 1,
    vertexColors: true,
  });
  const windTime = { value: 0 };
  const grassRange = { value: 0 };
  function canopy(name, threshold) {
    const m = v.material({
      map: name==="herbs" || name==="pasture" ? null : texture(v, name + ".webp"),
      side: DoubleSide,
      alphaTest: threshold,
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.30,
    });
    // The normals describe the volume of the plant, including on the backs
    // of the leaves. The small transmitted component keeps shaded tips alive.
    // The closure injects different shader code for grass, ferns and trees.
    m.customProgramCacheKey = () => "foliage-" + name;
    m.onBeforeCompile = (s) => {
      if(name==="sward" || name==="herbs" || name==="pasture") {
        Object.assign(s.uniforms,v.ruts.uniforms);
        s.vertexShader=rutSampler+s.vertexShader.replace("#include <begin_vertex>",`
          #include <begin_vertex>
          vec3 tr=tracksAt((instanceMatrix*vec4(position,1.)).xz);
          transformed.y*=1.-.97*smoothstep(.08,.7,tr.r+tr.g*.64);
        `);
      }
      if(name==="pasture"){
        // Plant bins are quantised to thirds of a world unit. Taper the
        // blades into the soil before their bin leaves the active radius.
        s.uniforms.grassRange=grassRange;
        s.vertexShader="uniform float grassRange;\n"+s.vertexShader.replace(
          "#include <project_vertex>", `
          float rangeToTuft=distance(cameraPosition,instanceMatrix[3].xyz);
          float retreat=smoothstep(grassRange-1.19,grassRange-.31,rangeToTuft);
          transformed.y=mix(transformed.y,-.014,retreat);
          transformed.xz*=1.-retreat;
          #include <project_vertex>
        `);
      }
      s.uniforms.windTime = windTime;
      s.vertexShader = "uniform float windTime;\n" + s.vertexShader.replace(
        "#include <project_vertex>",
        `
          vec2 rootXZ=instanceMatrix[3].xz;
          float phase=dot(rootXZ,vec2(1.73,.82))+windTime*1.47;
          float gust=sin(phase)+.31*sin(phase*2.13+position.y*4.);
          transformed.xz+=vec2(.016,.006)*gust*clamp(transformed.y,0.,1.2);
          #include <project_vertex>
        `,
      );
      if (name === "bough" || name === "needles") {
        // Interpolate the crown tint with the branch geometry. It follows
        // wind and moving trees without another per-pixel noise texture.
        s.uniforms.illustrated = v.terrainStyle;
        s.vertexShader = "varying vec2 crownWash;\n" + s.vertexShader.replace(
          "#include <project_vertex>", `
          float canopyY=clamp(position.y*${name==="needles" ? ".72" : ".95"},0.,1.);
          float crownHue=sin(dot(rootXZ,vec2(2.4,3.65))+.8*sin(rootXZ.y));
          crownWash=vec2(canopyY,crownHue);
          #include <project_vertex>
        `);
        s.fragmentShader = "uniform float illustrated; varying vec2 crownWash;\n" + s.fragmentShader;
        // Thin twigs otherwise disappear when alpha is averaged in the mip chain.
        s.fragmentShader = s.fragmentShader.replace("#include <alphatest_fragment>", `
          float footprint = max(length(dFdx(vMapUv)),length(dFdy(vMapUv)));
          diffuseColor.a *= 1.+.45*smoothstep(.009,.06,footprint);
          #include <alphatest_fragment>
        `);
        // Roll off sunlit tips before bloom, retaining the texture hue.
        s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", `
          // Keep some skylight inside a dense double-sided canopy.
          outgoingLight+=diffuseColor.rgb*vec3(.14,.18,.12);
          if(illustrated>.5){
            float heightTint=smoothstep(.23,.97,crownWash.x);
            float value=dot(outgoingLight,vec3(.23,.68,.09));
            vec3 evergreen=vec3(.52,1.04,.78);
            vec3 olive=vec3(1.06,1.14,.47);
            vec3 leaf=mix(evergreen,olive,${name==="needles" ? ".16" : ".55"}+.24*crownWash.y);
            vec3 sunTip=mix(vec3(.012,.026,.026),vec3(.057,.068,.014),heightTint);
            outgoingLight=mix(outgoingLight,leaf*value,.48)+sunTip*(.33+.65*vMapUv.y);
          }
          float peakLeaf=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
          outgoingLight/=1.+max(0.,peakLeaf-.56)*.78;
          #include <opaque_fragment>
        `);
      }
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <normal_fragment_begin>",
          "#include <normal_fragment_begin>\nnormal*=faceDirection;",
        )
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vec3(.09,.095,.042);",
        );
    };
    return m;
  }
  const pastureMaterial=handheld ? null : canopy("pasture",0);
  const deciduous = canopy("bough", 0.385),
    conifer = canopy("needles", 0.215),
    blade = canopy("sward", 0.48);
  let seed = 697;
  const rnd = () => noise(seed++, 391, 963);
  function stick(p, a, b, r1, r2) {
    const vec = b.clone().sub(a),
      h = vec.length(),
      g = new Cylinder(r2, r1, h + r1 * 0.46, r1 > 0.014 ? 8 : 5, 1, true);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) * 0.7, uv.getY(i) * h * 2.3 + a.y);
    g.rotateX(Math.acos(vec.y / h));
    g.rotateY(Math.atan2(vec.x, vec.z));
    const mid = a.clone().lerp(b, 0.5);
    p.add(g, new Color().setScalar(0.89 + rnd() * 0.5), mid.x, mid.y, mid.z);
  }
  function spray(
    out,
    base,
    az,
    lean,
    roll,
    width,
    height,
    tint,
    grass = false,
    twig = false,
  ) {
    const g = new Plane(width, height, 2, twig ? 3 : grass ? 1 : 2),
      { position: p, normal: n, uv } = g.attributes;
    for (let j = 0; j < p.count; j++) {
      const u = uv.getX(j) - 0.5,
        f = uv.getY(j);
      if(twig) {
        // Fan out from the stem, then narrow again at the terminal bud.
        p.setX(j,width*u*(.22+.78*Math.sin(Math.PI*f)));
        p.setY(j,height*f);
        p.setZ(j,height*(.65*u*u-.16*f+.39*f*f));
        continue;
      }
      p.setY(j, height * f * (grass ? 1 - u * u * 2.01 : 1));
      p.setZ(j, height * (0.44 * u * u - 0.21 * f * f));
    }
    g.rotateZ(roll);
    g.rotateX(lean);
    g.rotateY(az);
    for (let j = 0; j < p.count; j++) {
      const u = uv.getX(j) - 0.5,
        f = uv.getY(j);
      // Blend the local spray normal with the radial crown direction.
      const x = Math.sin(az) * .48 + u * Math.cos(az) + base.x*.85,
        z = Math.cos(az) * .48 - u * Math.sin(az) + base.z*.85;
      n.setXYZ(j, x, .32 + f * .57, z);
    }
    out.add(g, new Color(tint), base.x, base.y, base.z);
    const a = out.geos.at(-1).attributes;
    for (let j = 0; j < a.color.count; j++) {
      const tip = a.uv.getY(j);
      const k = grass ? .18 + 1.09*tip :
        (twig ? .68+.79*tip : .42+.76*tip) * (.66 + .34*Math.min(1,base.y+Math.hypot(base.x,base.z)));
      a.color.setXYZ(
        j,
        k * a.color.getX(j),
        k * a.color.getY(j),
        k * a.color.getZ(j),
      );
    }
  }
  // Keep near branches and dense grass out of distant views. Compact the
  // instance tables only when the camera crosses a sector boundary. The
  // line-of-sight pass still works from the same immutable site lists.
  const buckets = [];
  function tier(geo, mat, sites, shadows, limit, far = false) {
    const batch = instances(v, geo, mat, sites, shadows, false);
    const items = [];
    batch.userData.leaves=mat===conifer||mat===deciduous;
    if (shadows) v.occluders.push({ batch, items });
    batch.frustumCulled = false;
    buckets.push({
      sites,
      items,
      batch,
      limit,
      far,
      matrices: batch.instanceMatrix.array.slice(),
      colors: batch.instanceColor.array.slice(),
    });
  }
  let previous;
  v.trimPlants = () => {
    const eye = v.camera.position;
    // Anchor the distance thresholds as well as the cache key to the
    // sector, so a backwards seek chooses exactly the same branches.
    const p = eye
      .clone()
      .multiplyScalar(3)
      .round()
      .multiplyScalar(1 / 3);
    windTime.value = v.elapsed;
    const key = [p.x, p.y, p.z, v.qualityTier].join(",");
    if (key === previous) return;
    previous = key;
    v.cutawayKey = null;
    for (const {
      sites,
      items,
      batch,
      limit,
      far,
      matrices,
      colors,
    } of buckets) {
      items.length = 0;
      const range = limit * (v.qualityTier === "low" ? .62 : v.qualityTier === "balanced" ? .82 : 1);
      if(batch.material===pastureMaterial)grassRange.value=range;
      const d = range * range;
      if (p.y < range + 2 || far)
        for (let i = 0; i < sites.length; i++) {
          const item = sites[i],
            j = items.length;
          if (
            (item.x - p.x) ** 2 + (item.y - p.y) ** 2 + (item.z - p.z) ** 2 <
              d ===
            far
          )
            continue;
          items.push(item);
          batch.instanceMatrix.array.set(
            matrices.subarray(i * 16, i * 16 + 16),
            j * 16,
          );
          batch.instanceColor.array.set(
            colors.subarray(i * 3, i * 3 + 3),
            j * 3,
          );
        }
      batch.count = items.length;
      batch.visible = batch.count > 0;
      batch.instanceMatrix.needsUpdate = batch.instanceColor.needsUpdate = true;
    }
  };
  function stand(sites, pine = false, bush = false) {
    if (!sites.length) return;
    const wood = new Parts(),
      tips = new Parts();
    const branching = !pine && !bush && grove;
    if (branching) {
      wood.add(grove.mesh("trunk"), 0xf2e6dd);
      wood.add(grove.mesh("branch"), 0xf8ebe3);
      // Sample the source canopy. Replace its two million leaf triangles
      // with bent sprays centred on the original leaf clusters.
      for (const [x, y, z] of grove.crown) {
        const az = Math.atan2(x, z - 0.1);
        const size = 0.161 + 0.104 * rnd();
        const origin = new Vector(x, y - 0.019, z);
        spray(
          tips,
          origin,
          az + rnd() * 1.5 - 0.75,
          0.44 + rnd() * 0.88,
          (rnd() - 0.5) * 1.67,
          size * 1.26,
          size,
          rnd() < 0.35 ? 0xe7d29c : 0xd3e4b7,
        );
      }
    }
    // Fill the interior at branch forks. Lower sprays hang below the main
    // crown and break up the flat underside when seen from a vehicle.
    if (branching && !handheld) {
      for (let j=0;j<grove.crown.length;j+=3) {
        const [x,y,z]=grove.crown[j];
        const az=Math.atan2(x,z-.1);
        const base=new Vector(x*.78,y-.046,z*.78+.022);
        spray(tips,base,az+.6*Math.sin(j),1.35+.48*rnd(),.68-rnd(),
          .18+.08*rnd(),.13+.09*rnd(),0xabb982);
      }
    }
    const h = bush ? 0.25 : pine ? 1.45 : 1.12,
      n = bush ? 4 : pine ? 11 : 9;
    let a = new Vector(0, -0.034, 0);
    for (let j = 0; !branching && j < n; j++) {
      const f = j / n,
        rad = (t) =>
          (bush ? 0.006 : pine ? 0.013 : 0.026) * Math.pow(1 - t, 0.75) + 0.002;
      const y =
        h * ((bush ? 0.05 : 0.29) + ((bush ? 0.95 : 0.71) * (j + 1)) / n);
      const b = new Vector(
        0.029 * Math.sin(j * 0.86) * (pine ? 0.28 : 1),
        y,
        0.012 * Math.sin(j * 1.24),
      );
      stick(wood, a, b, rad(f) * (j === 0 ? 1.29 : 1), rad((j + 1) / n));
      const count = pine ? (handheld ? 3 : 5) : bush ? 3 : 2;
      for (let k = 0; k < count; k++) {
        const az = j * 2.398 + (tau * k) / count + 0.48 * rnd(),
          extent =
            (bush ? 0.191 : pine ? 0.242 : 0.236) *
            (1.13 - f * 0.71) *
            (0.6 + rnd() * 0.65);
        const origin = b.clone().lerp(a, pine ? .09+.78*rnd() : .12+.33*rnd());
        const end = origin
          .clone()
          .add(
            new Vector(
              Math.sin(az) * extent,
              extent * (pine ? .52*f-.24+.21*Math.sin(az*3.1+j) : 0.45 + rnd() * 0.56),
              Math.cos(az) * extent,
            ),
          );
        stick(wood, origin, end, rad(f) * 0.59, 0.002);
        const size =
          (pine ? 0.283 : bush ? 0.156 : 0.291) *
          (0.84 + 0.4 * rnd()) *
          (pine ? 1.12 - f * 0.64 : 1);
        const tint = pine ? (j%3 ? 0xbacbb7 : 0xe1dfa6) :
          rnd() < .35 ? 0xe0c481 : 0xdae1ab;
        if (pine) {
          // A drooping bough has short upward leaders and paired lateral
          // shoots. Their stems meet the branch, including at grazing angles.
          const pitch=1.39-.55*f+.65*(rnd()-.5);
          const count=handheld ? 1 : 3;
          for(let q=0;q<count;q++) {
            const progress=(q+.24)/count;
            const knot=origin.clone().lerp(end,progress);
            const length=size*(.67-.28*progress);
            for(const side of [-1,1]){
              const angle=az+side*(.58+.61*rnd());
              const droop=pitch+.71*(rnd()-.5);
              const fork=knot.clone().add(new Vector(
                Math.sin(angle)*length*.64,Math.cos(droop)*length*.58,
                Math.cos(angle)*length*.64));
              if(!handheld)stick(wood,knot,fork,.0032,.0009);
              spray(tips,knot,angle,droop,side*(.34+.57*rnd()),
                length*1.08,length*1.31,tint,false,true);
            }
          }
          spray(tips,end,az,pitch-.33,rnd()-.5,size*.66,size*.87,0xd5dfad,false,true);
          continue;
        }
        for (const s of [-1, 1]) {
          const start = end.clone().lerp(origin, s === 1 ? 0.16 : 0.46);
          spray(
            tips,
            start,
            az + s * (0.62 + rnd() * 0.55),
            (bush ? .55 : .38) + rnd() * .84 - f * .24,
            (rnd() - 0.5) * 1.6,
            size * 1.13,
            size,
            tint,
          );
        }
      }
      a = b;
    }
    for (let j = 0; !branching && j < 3; j++)
      spray(
        tips,
        a,
        (tau * j) / 3,
        0.64,
        0,
        bush ? 0.2 : 0.25,
        pine ? 0.18 : bush ? 0.18 : 0.24,
        0xffedbe,
      );
    // Root flares cross the soil plane on slopes. Keep the wood in the
    // existing tree batch so roots fall and disappear with the trunk.
    if (!bush && !handheld) {
      for(let k=0;k<6;k++){
        const angle=k*2.399;
        const radius=(pine ? .065 : .105)*(1+.36*Math.cos(11*k));
        const x=radius*Math.sin(angle),z=radius*Math.cos(angle);
        const buttress=new Vector(x*.37+.009*Math.sin(k),.024,z*.37);
        stick(wood,new Vector(0,.051+.016*Math.sin(k),0),buttress,pine ? .013 : .018,.011);
        stick(wood,buttress,new Vector(x,-.004,z),.011,.003);
      }
    }
    const limit = bush ? 3.3 : handheld ? 4.7 : 6.3,
      foliage = pine ? conifer : deciduous;
    tier(merge(wood.geos, false), bark, sites, true, limit);
    tier(merge(tips.geos, false), foliage, sites, true, limit);
    const trunk = new Parts(),
      crown = new Parts();
    stick(
      trunk,
      new Vector(0, -0.03, 0),
      new Vector(0, h, 0),
      bush ? 0.013 : 0.025,
      0.003,
    );
    // Match the near crowns at the detail boundary. Paired fans overlap
    // across the trunk instead of leaving gaps between horizontal shelves.
    // Upright inner needles fill the gaps when the outer fans are edge-on.
    if(pine) for(let j=0;j<6;j++){
      const f=j/6;
      spray(crown,new Vector(0,h*(.28+.6*f),0),j*2.399,.22,.12,
        .53-.28*f,.44-.13*f,0x99ac8d);
    }
    // At map scale the vertical fans are nearly edge-on. Stagger short,
    // outward-reaching sprays in the gaps around a deciduous crown.
    if(!bush && !pine && !handheld) {
      for(let j=0;j<9;j++){
        const az=2.399*j+.94, level=.55+.065*(j%5);
        const root=new Vector(.085*Math.sin(az),level,.085*Math.cos(az));
        spray(crown,root,az,1.24-.12*(j%3),.32*Math.sin(j*4.3),
          .47+.08*Math.cos(j),.36+.06*Math.sin(az),j%3 ? 0xc5d79d : 0xe2ce98);
      }
    }
    const layers=bush ? 3 : pine ? 9 : 7;
    for(let j=0;j<layers;j++){
      const f=j/(layers-1);
      const az=j*2.399;
      const radius=bush ? .075 : pine ? .021*(1-f) : .085+.09*Math.sin(Math.PI*f);
      const level=bush ? .022+.085*f : h*(pine ? .29+.65*f : .36+.43*f);
      for(const side of [-1,1]){
        const a=az+(side<0 ? 2.73 : 0);
        const spread=radius*(1+side*.23*Math.sin(j*4));
        const base=new Vector(spread*Math.sin(a),level+.029*side*Math.cos(j),spread*Math.cos(a));
        const width=bush ? .29 : pine ? .64-.44*f : .65-.24*f;
        const length=bush ? .23 : pine ? .51-.29*f : .44-.11*f;
        const tilt=pine ? 1.01-.55*f+.15*Math.cos(j*4+side) : .86-.54*f;
        const tint=pine ? (side<0 ? 0xabc1a2 : 0xc8d3ad) :
          (j+side)%3===0 ? 0xe2cc99 : 0xcddfae;
        spray(crown,base,a,tilt+.24*side,.56*side*Math.sin(j*3.7+.9),
          width,length*(1+.13*side),tint);
      }
    }
    tier(merge(trunk.geos, false), bark, sites, true, limit, true);
    tier(merge(crown.geos, false), foliage, sites, true, limit, true);
  }
  if (grove && ferns.length) {
    const fern = canopy("fern", 0.39);
    fern.vertexColors = false;
    tier(grove.mesh("fern"), fern, ferns, false, handheld ? 2.8 : 4.3);
  }
  stand(oaks);
  stand(pines, true);
  stand(shrubs, false, true);
  // One small shared mesh per patch. Vary height and the direction of the
  // tips within it, so the viewer never looks along a flat grass card.
  function pastureTuft(items, mat) {
    if (!items.length) return;
    const clump = new Parts();
    for (let j=0; j<21; j++) {
      const a=j*2.39996;
      const f=noise(j,27,4);
      const r=.046*Math.sqrt(f);
      const h=(.061+.047*noise(j,27,5))*(1-.48*f);
      const lean=(.014+.041*f)*(.65+.55*noise(j,27,6));
      const halfWidth=.0016+.0014*noise(j,27,7);
      const bladeGeo=new Plane(1,1,1,2);
      const {position,normal,uv}=bladeGeo.attributes;
      for(let k=0;k<position.count;k++){
        const t=uv.getY(k);
        const side=2*uv.getX(k)-1;
        position.setXYZ(k,side*halfWidth*(1.-.97*t*t),
          t*h-.006,lean*t*t);
        normal.setXYZ(k,side*.25,.58+.41*t,.76-.64*t);
      }
      const hue=j%6 ? 0x919b5a : 0xc1ab74;
      clump.add(bladeGeo,hue,r*Math.sin(a),0,r*Math.cos(a),0,a);
      const attributes=clump.geos.at(-1).attributes;
      const color=attributes.color;
      for(let k=0;k<color.count;k++) {
        const t=attributes.uv.getY(k);
        const light=.19+.63*t;
        color.setXYZ(k,color.getX(k)*light,color.getY(k)*light,color.getZ(k)*light);
      }
    }
    tier(merge(clump.geos,false),mat,items,false,3.6);
  }
  function meadow(items, rush) {
    const clump = new Parts();
    for (let j = 0; j < (rush ? 4 : 3); j++) {
      const a = j * 2.399;
      spray(
        clump,
        new Vector(0.028 * Math.sin(a), -0.002, 0.028 * Math.cos(a)),
        a,
        0.22 + rnd() * 0.39,
        (rnd() - 0.5) * 0.18,
        rush ? 0.12 : 0.143,
        rush ? 0.128 : 0.078 + rnd() * 0.038,
        0xfff8d7,
        true,
      );
    }
    const geo = merge(clump.geos, false);
    if (items.length)
      tier(geo, blade, items, false, rush ? 7 : handheld ? 3 : 4.8);
  }
  // Close to the ground, break the grass silhouette with folded lanceolate
  // leaves and seed stalks. Reuse existing sites so roads and ruts stay clear.
  function herbs(sites, wet, mat) {
    const scatter=sites.filter(({x,z},i)=>noise(i,855,wet?2:1) <
      (wet ? .23 : .11)*(.68+.32*Math.sin(4*x+2.2*z)));
    if (!scatter.length) return;
    const clump=new Parts();
    for(let j=0;j<(wet?7:9);j++){
      const angle=j*2.4+.24*rnd();
      const leaf=new Plane(1,1,2,4);
      const {position,uv}=leaf.attributes;
      const height=(wet ? .136 : .054)*(.63+.43*rnd());
      const reach=(wet ? .046 : .067)*(.44+.7*rnd());
      const width=wet ? .0024 : .005;
      for(let k=0;k<position.count;k++){
        const t=uv.getY(k),side=uv.getX(k)*2-1;
        const span=width*(.09+.91*Math.sin(t*Math.PI))*(1-.81*t*t);
        position.setXYZ(k,span*side+.006*t*t,
          height*t*(1-(wet ? .32 : .75)*t)+span*.32*Math.abs(side),
          reach*t*t);
      }
      leaf.computeVertexNormals();
      clump.add(leaf,j%3 ? 0x6e833b : 0x98a555,0,0,0,0,angle);
    }
    for(let j=0;j<3;j++){
      const h=(wet ? .165 : .097)*(.71+.17*j);
      const x=.017*Math.sin(j*2.4),z=.016*Math.cos(j*2.4);
      const lean=.11+.15*Math.sin(j*3.72);
      const dx=Math.sin(lean)*h,dy=Math.cos(lean)*h;
      clump.cyl(0x798242,.00055,.00089,h,x+dx*.5,dy*.5,z,0,0,-lean,5);
      if(wet) clump.cyl(0x764525,.003,.0035,.027,x+dx,dy-.011,z,0,0,-lean,7);
      else for(let k=0;k<5;k++){
        const a=k*2.4;
        clump.cyl(0xb8a571,.00015,.0011,.009,x+dx-.003*k*Math.sin(lean)+.002*Math.sin(a),
          dy-.003*k,z+.002*Math.cos(a),.39,a,-lean,4);
      }
    }
    tier(merge(clump.geos,false),mat,scatter,false,wet?2.8:1.85);
  }
  if (handheld) meadow(grass, false);
  meadow(reeds, true);
  if (!handheld) {
    const mat=canopy("herbs",0);
    pastureTuft(grass,pastureMaterial);
    herbs(grass,false,mat);
    herbs(reeds,true,mat);
  }
}
