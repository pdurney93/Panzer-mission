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
  function canopy(name, threshold) {
    const m = v.material({
      map: texture(v, name + ".webp"),
      side: DoubleSide,
      alphaTest: threshold,
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.14,
    });
    // The normals describe the volume of the plant, including on the backs
    // of the leaves. The small transmitted component keeps shaded tips alive.
    m.onBeforeCompile = (s) => {
      if(name==="sward") {
        Object.assign(s.uniforms,v.ruts.uniforms);
        s.vertexShader=rutSampler+s.vertexShader.replace("#include <begin_vertex>",`
          #include <begin_vertex>
          vec3 tr=tracksAt((instanceMatrix*vec4(position,1.)).xz);
          transformed.y*=1.-.97*smoothstep(.08,.7,tr.r+tr.g*.64);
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
        // Roll off sunlit tips before bloom, retaining the texture hue.
        s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", `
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
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vec3(.22,.21,.095);",
        );
    };
    return m;
  }
  const deciduous = canopy("bough", 0.465),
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
  ) {
    const g = new Plane(width, height, 2, grass ? 1 : 2),
      { position: p, normal: n, uv } = g.attributes;
    for (let j = 0; j < p.count; j++) {
      const u = uv.getX(j) - 0.5,
        f = uv.getY(j);
      p.setY(j, height * f * (grass ? 1 - u * u * 2.01 : 1));
      p.setZ(j, height * (0.44 * u * u - 0.21 * f * f));
    }
    g.rotateZ(roll);
    g.rotateX(lean);
    g.rotateY(az);
    for (let j = 0; j < p.count; j++) {
      const u = uv.getX(j) - 0.5,
        f = uv.getY(j);
      const x = Math.sin(az) * 0.42 + u * Math.cos(az),
        z = Math.cos(az) * 0.42 - u * Math.sin(az);
      n.setXYZ(j, x, 0.68 + f * 0.48, z);
    }
    out.add(g, new Color(tint), base.x, base.y, base.z);
    const a = out.geos.at(-1).attributes;
    for (let j = 0; j < a.color.count; j++) {
      const k = (grass ? 0.19 : 0.44) + a.uv.getY(j) * (grass ? 1.6 : 1.02);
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
          rnd() < 0.35 ? 0xdabd8a : 0xdce6ba,
        );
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
      const count = pine ? 3 : bush ? 2 : 2;
      for (let k = 0; k < count; k++) {
        const az = j * 2.398 + (tau * k) / count + 0.48 * rnd(),
          extent =
            (bush ? 0.191 : pine ? 0.177 : 0.236) *
            (1.13 - f * 0.71) *
            (0.6 + rnd() * 0.65);
        const origin = b.clone().lerp(a, 0.12 + rnd() * 0.33);
        const end = origin
          .clone()
          .add(
            new Vector(
              Math.sin(az) * extent,
              extent * (pine ? 0.08 : 0.45 + rnd() * 0.56),
              Math.cos(az) * extent,
            ),
          );
        stick(wood, origin, end, rad(f) * 0.59, 0.002);
        const size =
          (pine ? 0.34 : bush ? 0.156 : 0.291) *
          (0.84 + 0.4 * rnd()) *
          (pine ? 1.12 - f * 0.64 : 1);
        const tint = pine ? 0xded8c5 : rnd() < 0.35 ? 0xffc572 : 0xe6d1ac;
        for (let s of pine ? (handheld ? [0] : [-1,0,1]) : [-1, 1]) {
          const start = end.clone().lerp(origin, s === 1 ? 0.16 : 0.46);
          spray(
            tips,
            start,
            az + s * (0.62 + rnd() * 0.55),
            (pine ? 1.23 - f * 0.38 + .22*s : 0.38 + rnd() * 0.74) - f * 0.24,
            (rnd() - 0.5) * 1.6,
            size * (pine ? (s===0?.84:.49) : 1.13),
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
    for (let j = 0; j < (bush ? 4 : 12); j++) {
      const az = j * 2.399,
        f = j / 11,
        spread = bush ? 0 : (pine ? .035*(1-f) : .045+.025*Math.sin(j*4.3));
      const base = new Vector(
        spread*Math.sin(az),
        bush ? 0.006 : h * (0.21 + f * 0.53),
        spread*Math.cos(az),
      );
      spray(
        crown,
        base,
        az,
        (pine ? 1.24 : 1.08) - f * .84,
        .32*Math.sin(j*5.1),
        bush ? .36 : pine ? .75-.39*f : .72+.11*Math.cos(j*2),
        bush ? .28 : pine ? .68-.19*f : .54+.09*Math.sin(j*3.7),
        j%3 === 0 ? 0xd7dea8 : 0xffecbe,
      );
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
  meadow(grass, false);
  meadow(reeds, true);
}
