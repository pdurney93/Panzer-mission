import { landscape } from "./landscape.js";
import { structures } from "./structures.js";
import { makeRiver } from "./river.js";
import { handheld } from "./touch.js";
// Iron Front field renderer. Uses the Three.js instance already shipped in the game.
export function fieldKit({
  RenderTarget,
  ClipPlane,
  Mesh,
  Instanced,
  Plane,
  Cylinder,
  Box,
  Vector,
  Color,
  Attribute,
  Buffer,
  Texture,
  CanvasTexture,
  Standard,
  Basic,
  DoubleSide,
  Repeat,
  sRGB,
  world,
  axial,
  neighbours,
  noise,
  hexSize,
  Group,
  Parts,
  merge,
  GeometrySphere,
}) {
  const PI = Math.PI,
    tau = 2 * PI,
    clamp = (x) => Math.min(1, Math.max(0, x)),
    ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  // Resolve images once per session. Three.js must not allocate a smaller placeholder
  // before the real image arrives because WebGL2 texture storage is immutable.
  const library = new Map();
  function photo(name) {
    if (!library.has(name)) {
      const image = new Image();
      image.src = new URL(name + ".jpg", import.meta.url).href;
      library.set(name, image);
    }
    return library.get(name);
  }
  for (const name of [
    "kloofendal",
    "grass_ground_diff",
    "grass_ground_nor_gl",
    "aerial_grass_rock_diff",
    "aerial_rocks_02_diff",
    "forest_ground_04_diff",
    "brown_mud_02_diff",
    "brown_mud_02_nor_gl",
    "grass_path_2_diff",
    "weathered_brown_planks_diff",
    "medieval_red_brick_diff",
    "old_stone_wall_02_diff",
    "clay_roof_tiles_02_diff",
    "clay_roof_tiles_02_nor_gl",
    "rough_plaster_brick_02_diff",
    "rough_plaster_brick_02_nor_gl",
  ])
    photo(name);
  function texture(view, name, linear = false) {
    const img = photo(name),
      tex = new Texture();
    tex.wrapS = tex.wrapT = Repeat;
    tex.anisotropy = handheld ? 2 : 4;
    if (!linear) tex.colorSpace = sRGB;
    const upload = () => {
      if (handheld && img.naturalWidth > 1536) {
        const reduced = document.createElement("canvas");
        reduced.width = 1536;
        reduced.height = Math.round(
          (1536 * img.naturalHeight) / img.naturalWidth,
        );
        reduced
          .getContext("2d")
          .drawImage(img, 0, 0, reduced.width, reduced.height);
        tex.image = reduced;
      } else tex.image = img;
      tex.needsUpdate = true;
      view.sceneDirty = true;
    };
    if (img.complete && img.naturalWidth) upload();
    else img.addEventListener("load", upload, { once: true });
    tex.userData.pending = img;
    view.battlefieldTextures.push(tex);
    return tex;
  }
  function canvas(size) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return c.getContext("2d");
  }
  function fromCanvas(view, ctx, linear = false) {
    const t = new CanvasTexture(ctx.canvas);
    if (!linear) t.colorSpace = sRGB;
    view.battlefieldTextures.push(t);
    return t;
  }
  function mesh(v, geo, mat, cast = true) {
    const obj = new Mesh(geo, mat);
    obj.receiveShadow = true;
    obj.castShadow = cast;
    v.battlefieldRoot.add(obj);
    return obj;
  }
  function instances(v, geo, mat, items, cast = true, cutaway = true) {
    if (!items.length) return;
    const batch = new Instanced(geo, mat, items.length);
    items.forEach(
      ({ x, y, z, rot = 0, s = 1, w = s, h = s, d = s, c = 0xffffff }, i) => {
        const o = v.dummy;
        o.position.set(x, y, z);
        o.rotation.set(0, rot, 0);
        o.scale.set(w, h, d);
        o.updateMatrix();
        batch.setMatrixAt(i, o.matrix);
        batch.setColorAt(i, new Color(c));
      },
    );
    if (cutaway) v.occluders.push({ batch, items });
    batch.castShadow = cast;
    batch.receiveShadow = true;
    v.battlefieldRoot.add(batch);
    return batch;
  }
  // Move only obstructing decoration instances below ground for the inspection pass.
  // The original matrices stay intact, including shadows and instance colours on return.
  function updateSightline(v) {
    if (!v.occluders) return;
    const a = v.camera.position,
      b = v.controls.target;
    const close =
      v.inspecting || (v.cinema?.directed && v.controls.getDistance() < 6);
    const key = close
      ? [a.x, a.y, a.z, b.x, b.y, b.z].map((x) => x.toFixed(3)).join("/")
      : "";
    if (key === v.cutawayKey) return;
    v.cutawayKey = key;
    const dx = b.x - a.x,
      dz = b.z - a.z,
      span = dx * dx + dz * dz;
    for (const { batch, items } of v.occluders) {
      let changed = false;
      const data = batch.instanceMatrix.array;
      items.forEach(({ x, y, z }, i) => {
        const t = ((x - a.x) * dx + (z - a.z) * dz) / (span || 1);
        const side = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
        const obstructs =
          close &&
          t > -0.28 &&
          t < 1.11 &&
          side < (v.cinema?.directed ? 0.39 : 1.3) &&
          a.y + t * (b.y - a.y) < y + 2.55;
        const h = obstructs ? -140 : Math.fround(y);
        if (data[i * 16 + 13] !== h) {
          data[i * 16 + 13] = h;
          changed = true;
        }
      });
      if (changed) batch.instanceMatrix.needsUpdate = true;
    }
  }
  function surface(v, engine) {
    v.occluders = [];
    v.cutawayKey = "";

    const tiles = engine.state.tiles;
    const points = tiles.map((t) => ({
      ...world(t.q, t.r),
      t,
      land: t.type !== "river",
      near: [],
    }));
    const xs = points.map((p) => p.x),
      zs = points.map((p) => p.z),
      cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    v.mapCenter = { x: cx, z: cz };
    v.sun.position.set(cx - 30, 32, cz - 16);
    v.sun.target.position.set(cx, 0, cz);
    v.sun.target.updateMatrixWorld();
    const byKey = new Map(points.map((p) => [p.t.key, p]));
    const lookup = (q, r) => byKey.get(q + "," + r);
    for (const p of points)
      p.near = [
        p,
        ...neighbours(p.t.q, p.t.r)
          .map((a) => lookup(a.q, a.r))
          .filter(Boolean),
      ];
    const width = Math.ceil(Math.max(...xs) - Math.min(...xs)) + 8,
      depth = Math.ceil(Math.max(...zs) - Math.min(...zs)) + 8;
    function nearest(x, z) {
      const a = axial(x, z);
      return lookup(a.q, a.r);
    }
    function baseHeight(x, z, p = nearest(x, z)) {
      if (!p) return 0.24;
      let w = 0,
        y = 0;
      for (const b of p.near) {
        const r2 = (b.x - x) ** 2 + (b.z - z) ** 2;
        const f = ease((2.75 - r2) * 0.47);
        y += f * (b.land ? b.t.height : -0.06);
        w += f;
      }
      const ripple =
        Math.sin(x * 5 + Math.cos(z * 4)) * Math.sin(z * 3 + x) * 0.021 +
        Math.sin(13 * x + z * 3) * 0.012 +
        0.007 * Math.sin(z * 19 + x * 16);
      return (
        y / (w || 1) + ripple * clamp(2 * (Math.hypot(p.x - x, p.z - z) - 0.49))
      );
    }
    v.landscape = landscape(points, nearest, baseHeight, noise);
    v.riverTiles = points.filter((p) => !p.land);
    const sample = v.landscape.height;
    v.groundHeight = sample;

    const skyMat = new Basic({
      map: texture(v, "kloofendal"),
      side: DoubleSide,
      fog: false,
      depthWrite: false,
    });
    // Fade the distant sky into the mission fog at the horizon.
    skyMat.onBeforeCompile = (shader) => {
      shader.uniforms.haze = { value: v.scene.fog.color };
      shader.vertexShader =
        "varying float altitude;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n altitude=position.y/119.;",
        );
      shader.fragmentShader =
        "varying float altitude;uniform vec3 haze;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          "outgoingLight=mix(haze,outgoingLight,smoothstep(.0,.24,altitude));\n#include <opaque_fragment>",
        );
    };
    skyMat.map.repeat.set(1, 1.28);
    skyMat.map.offset.set(0, -0.062);
    v.sky = mesh(v, new GeometrySphere(119, 48, 32), skyMat, false);
    v.sky.scale.x = -1;
    v.sky.rotation.y = 2.4;
    v.sky.renderOrder = -20;
    const N = handheld ? 1536 : 2048,
      ctx = canvas(N);
    ctx.fillStyle = "#00ff00";
    ctx.fillRect(0, 0, N, N);
    ctx.scale(N / width, N / depth);
    ctx.translate(width / 2 - cx, depth / 2 - cz);
    v.landscape.paint(ctx);
    function shade(x, z, r, amount = 0.7, offset = 0.14) {
      const a = ctx.createRadialGradient(
        x + offset,
        z + offset / 2,
        0,
        x + offset,
        z + offset / 2,
        r,
      );
      a.addColorStop(0, "rgba(0,0,0," + amount + ")");
      a.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = a;
      ctx.fillRect(x + offset - r, z + offset / 2 - r, 2 * r, 2 * r);
    }
    const resolution = handheld ? 7 : 9,
      nx = Math.ceil(width * resolution),
      nz = Math.ceil(depth * resolution);
    const geo = new Plane(width, depth, nx, nz);
    geo.rotateX(-PI / 2);
    geo.translate(cx, 0, cz);
    const pos = geo.attributes.position,
      mask = [],
      owners = [],
      light = new Attribute(new Float32Array(pos.count * 3).fill(1), 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i),
        p = nearest(x, z),
        y = sample(x, z, p);
      pos.setY(i, y);
      const range = Math.min(
        width / 2 - Math.abs(x - cx),
        depth / 2 - Math.abs(z - cz),
      );
      let rough = 0,
        wood = 0,
        total = 0;
      if (p)
        for (const q of p.near) {
          const a = clamp((3.1 - (x - q.x) ** 2 - (z - q.z) ** 2) * 0.45);
          if (["rough", "town", "mountain", "hills"].includes(q.t.type))
            rough += a * (q.t.type === "hills" ? 0.44 : 1);
          if (q.t.type === "forest") wood += a;
          total += a;
        }
      mask.push(
        rough / (total || 1),
        wood / (total || 1),
        p ? 1 : clamp((range - 1) * 0.15),
      );
      owners.push(p?.t.key);
    }
    geo.setAttribute("color", light);
    geo.setAttribute("cover", new Attribute(new Float32Array(mask), 3));
    geo.computeVertexNormals();
    const biome = fromCanvas(v, ctx, true);
    const uniforms = {
      worn: { value: texture(v, "aerial_grass_rock_diff") },
      dirt: { value: texture(v, "brown_mud_02_diff") },
      mudNormal: { value: texture(v, "brown_mud_02_nor_gl", true) },
      meadow: { value: texture(v, "grass_path_2_diff") },
      leaf: { value: texture(v, "forest_ground_04_diff") },
      rock: { value: texture(v, "aerial_rocks_02_diff") },
      fieldMask: { value: biome },
    };
    const turf = v.material({
      map: texture(v, "grass_ground_diff"),
      normalMap: texture(v, "grass_ground_nor_gl", true),
      vertexColors: true,
      roughness: 1,
    });
    turf.map.repeat.set(width / 1.32, depth / 1.32);
    turf.normalMap.repeat.copy(turf.map.repeat);
    turf.normalScale.set(0.42, 0.42);
    turf.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader =
        "attribute vec3 cover; varying vec3 ground; varying vec2 fieldUV; varying float fieldY;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nground=cover; fieldUV=uv;fieldY=position.y;",
        );
      shader.fragmentShader =
        "varying vec3 ground; varying vec2 fieldUV; varying float fieldY; uniform sampler2D worn,dirt,leaf,rock,fieldMask,mudNormal,meadow;\n" +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        #include <map_fragment>
        vec2 uv0=vMapUv;
        vec3 dry=texture2D(worn,uv0*.22).rgb;
        vec2 soilUV=uv0*1.09;
        vec3 mud=texture2D(dirt,soilUV).rgb;
        vec3 path=texture2D(meadow,uv0*.73).rgb;
        vec3 route=texture2D(fieldMask,fieldUV+.0011*(dry.rg+path.rg-.32)).rgb;
        float sod=smoothstep(.047,.27,dry.r+.3*path.g);
        vec3 grass=mix(diffuseColor.rgb*vec3(.65,.91,.53),path*vec3(.66,.74,.59),.11+.32*sod);
        grass*=.55+texture2D(worn,uv0*.078).g*2.34;
        vec3 col=mix(grass,texture2D(rock,uv0*.73).rgb,smoothstep(.12,1.,ground.r+.7*(dry.r-.17)));
        col=mix(col,texture2D(leaf,uv0*.76).rgb,ground.g*.89);
        float bank=1.-smoothstep(.115,.2,fieldY+.09*(path.g-.18));
        float road=smoothstep(.14,.94,route.r+path.r*.47-.06);
        float wet=max(bank,route.b*smoothstep(.04,.25,dry.r+mud.g));
        float exposed=max(road,bank);
        vec3 earth=mix(path*vec3(.97,.8,.68),mud*1.32,clamp(.66+.61*route.b+.44*bank,0.,1.));
        col=mix(col,earth*(1.-.55*wet),exposed);
        diffuseColor.rgb=col*route.g*mix(vec3(.33,.4,.41),vec3(1.),ground.b);
      `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
          #include <roughnessmap_fragment>
          roughnessFactor=mix(.97,.39,wet);
        `,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `
          vec3 micro=mix(texture2D(normalMap,vNormalMapUv).xyz,texture2D(mudNormal,soilUV).xyz,max(exposed,ground.r));
          micro=micro*2.-1.;
          micro.xy*=mix(.56,.36,wet);
          normal=normalize(tbn*micro);
        `,
          );
    };
    v.fieldSurface = mesh(v, geo, turf, false);
    v.fieldFog = (all, visible, explored) => {
      owners.forEach((k, i) => {
        const a =
          !k || all || visible.has(k) ? 1 : explored.has(k) ? 0.57 : 0.31;
        light.setXYZ(i, a, a ** 0.95, a ** 0.77);
      });
      light.needsUpdate = true;
    };
    const horizon = new Plane(235, 235, 76, 76);
    horizon.rotateX(-PI / 2);
    const hp = horizon.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const x = hp.getX(i),
        z = hp.getZ(i);
      hp.setY(
        i,
        -0.12 +
          ease(
            (Math.max(Math.abs(x) - width / 2, Math.abs(z) - depth / 2) - 8) /
              27,
          ) *
            (2.8 +
              1.4 * Math.sin(x * 0.18) +
              1.1 * Math.cos(z * 0.26 + x * 0.06)),
      );
    }
    horizon.computeVertexNormals();
    const farTex = texture(v, "aerial_grass_rock_diff");
    farTex.repeat.set(15, 15);
    mesh(
      v,
      horizon,
      v.material({ map: farTex, color: 0x686e61 }),
      false,
    ).position.set(cx, 0, cz);
    // Only build water below the river corridor, never across the map edge.
    const water = new Plane(width, depth, nx, nz);
    water.rotateX(-PI / 2);
    water.translate(cx, 0.11, cz);
    const ids = [],
      idx = water.index.array;
    for (let i = 0; i < idx.length; i += 3)
      if (Math.min(...[0, 1, 2].map((j) => pos.getY(idx[i + j]))) < 0.13)
        ids.push(idx[i], idx[i + 1], idx[i + 2]);
    water.setIndex(ids);
    const linePositions = [];
    for (const p of points)
      for (let j = 0; j < 6; j++) {
        const a = (j * PI) / 3,
          b = a + PI / 3;
        for (let k = 0; k < 6; k++)
          for (const f of [k / 6, (k + 1) / 6]) {
            const x = p.x + hexSize * (Math.sin(a) * (1 - f) + Math.sin(b) * f),
              z = p.z + hexSize * (Math.cos(a) * (1 - f) + Math.cos(b) * f);
            linePositions.push(x, Math.max(0.11, sample(x, z)) + 0.017, z);
          }
      }
    v.fieldLines(linePositions);
    decorate(v, points, sample, shade);
    structures(v, { Parts, merge, texture, instances, shade });
    makeRiver(v, water, { RenderTarget, ClipPlane, Vector, mesh });
    biome.needsUpdate = true;
  }
  // Branch cards are arranged in whorls, with upward-biased normals for soft foliage lighting.
  function foliage(v, pine) {
    const ctx = canvas(512);
    let seed = pine ? 199 : 17;
    const rand = () => noise(seed++, 74, 239);
    function branch(x, y, angle, length, level) {
      const X = x + Math.cos(angle) * length,
        Y = y + Math.sin(angle) * length;
      ctx.strokeStyle = "#524331";
      ctx.lineWidth = 1 + level * 1.03;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(X, Y);
      ctx.stroke();
      if (level) {
        for (let j = -1; j <= 1; j++)
          branch(
            X,
            Y,
            angle + j * (0.54 + rand() * 0.45) + (rand() - 0.5) * 0.5,
            length * (0.53 + rand() * 0.24),
            level - 1,
          );
      } else
        for (let j = 0; j < (pine ? 39 : 26); j++) {
          const a = rand() * tau,
            r = Math.sqrt(rand()) * 41;
          const light = 15 + rand() * 28 + (1 - Y / 512) * 12;
          ctx.fillStyle =
            "hsl(" +
            (pine ? 73 + rand() * 19 : 49 + rand() * 28) +
            ", " +
            (22 + rand() * 24) +
            "%, " +
            light +
            "%)";
          ctx.beginPath();
          ctx.ellipse(
            X + r * Math.cos(a),
            Y + r * Math.sin(a),
            pine ? 5 : 4,
            pine ? 12 : 6,
            a,
            0,
            tau,
          );
          ctx.fill();
        }
    }
    if (pine)
      for (let j = 0; j < 10; j++)
        branch(
          256,
          500 - j * 41,
          -PI / 2 + (j % 2 ? 1 : -1) * 1.12,
          85 - j * 6,
          2,
        );
    else
      for (let j = -1; j <= 1; j++)
        branch(256, 500, -PI / 2 + j * 0.46, 138, 4);
    const mat = v.material({
      map: fromCanvas(v, ctx),
      alphaTest: 0.35,
      roughness: 1,
      side: DoubleSide,
      vertexColors: true,
    });
    const parts = new Parts();
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\n normal*=faceDirection;",
      );
    };
    const count = handheld ? (pine ? 17 : 12) : pine ? 30 : 19;
    for (let j = 0; j < count; j++) {
      const t = j / count,
        a = j * 2.4;
      const dist = pine ? 0.21 * (1 - t) + 0.035 : 0.205 * Math.sqrt(1 - t);
      const w = pine ? 0.68 * (1 - t) + 0.21 : 0.69;
      const h = pine ? 0.71 * (1 - t) + 0.17 : 0.72;
      const card = new Plane(w, h);
      card.rotateX(pine ? 0.94 - t * 0.41 : 0.28 + rand() * 0.79);
      card.rotateY(a);
      card.translate(
        Math.sin(a) * dist,
        (pine ? 0.36 : 0.55) + t * (pine ? 1.04 : 0.61),
        Math.cos(a) * dist,
      );
      const n = card.attributes.normal;
      for (let i = 0; i < n.count; i++)
        n.setXYZ(i, Math.sin(a) * 0.42, 0.91, Math.cos(a) * 0.42);
      parts.add(
        card,
        new Color().setScalar((0.51 + t * 0.51) * (0.68 + rand() * 0.25)),
      );
    }
    return [merge(parts.geos, false), mat];
  }
  function decorate(v, points, height, shade) {
    const pines = [],
      oaks = [],
      shrubs = [],
      stones = [],
      reeds = [],
      grass = [],
      stems = [],
      fences = [];
    const palette = [0xf8f1cf, 0xc3cba1, 0xd6cb97, 0xb4bf93, 0xedae6a];
    let seed = 3886;
    const rnd = () => noise(seed++, 649, 3);
    function plant(x, z, s, pine = false, small = false, far = false) {
      if (!far) {
        if (
          v.landscape.nearRoute(x, z, small ? 0.38 : 0.49) ||
          v.landscape.nearLot(x, z, 0.15) ||
          height(x, z) < 0.156
        )
          return;
        s *= small ? 0.74 : 0.83;
      }
      const y = far ? -0.18 : height(x, z) - 0.025,
        rot = rnd() * tau,
        c = palette[Math.floor(rnd() * (small ? 5 : 4))];
      (small ? shrubs : pine ? pines : oaks).push({
        x,
        z,
        y: y - (small ? 0.39 * s : 0),
        s,
        rot,
        c: pine ? 0xb0b6a7 : c,
      });
      if (!small) stems.push({ x, z, y: y + 0.52 * s, s, rot, c: 0x493728 });
      if (!far)
        shade(x, z, s * (small ? 1.24 : 0.91), small ? 0.54 : 0.82, 0.17 * s);
    }
    for (const { t, x, z, land } of points) {
      seed = Math.floor(noise(t.q, t.r, 7789) * 2147483647);
      // Scatter along both banks of any river. Group rushes into beds and
      // leave some open reaches, independent of map orientation.
      if (!land) {
        for (let j = 0; j < 155; j++) {
          const a = rnd() * tau,
            d = 0.84 + rnd() * 0.64,
            X = x + d * Math.cos(a),
            Z = z + d * Math.sin(a),
            y = height(X, Z);
          if (y < 0.089 || y > 0.225 || v.landscape.nearRoute(X, Z, 0.41))
            continue;
          const density =
            0.5 + 0.28 * Math.sin(X * 4 + Z * 2) + 0.21 * Math.sin(6 * Z - X);
          if (rnd() < density) {
            reeds.push({
              x: X,
              z: Z,
              y: y - 0.015,
              w: 0.65 + rnd() * 0.52,
              h: 0.98 + rnd() * 1.26,
              d: 1,
              rot: rnd() * PI,
              c: rnd() < 0.5 ? 0xd5bb8d : 0xb6bf83,
            });
          } else if (rnd() < 0.55) {
            const s = 0.028 + rnd() * 0.079;
            stones.push({
              x: X,
              y: y - 0.015,
              z: Z,
              w: s,
              h: s * 0.78,
              d: s * 1.13,
              rot: a,
              c: 0x998b7c,
            });
          }
        }
        continue;
      }
      if (t.type === "forest")
        for (let j = 0; j < 4; j++) {
          const angle = rnd() * tau;
          plant(
            x + 0.89 * Math.sin(angle),
            z + 0.89 * Math.cos(angle),
            0.23 + rnd() * 0.29,
            false,
            true,
          );
        }
      if (t.type === "forest" || t.type === "hills") {
        const n = t.type === "forest" ? 8 : 2;
        for (let i = 0; i < n; i++) {
          const a = (tau * (i + 0.4 * rnd())) / n,
            d = 0.69 + 0.36 * rnd();
          plant(
            x + d * Math.cos(a),
            z + d * Math.sin(a),
            (0.67 + rnd() * 0.77) * (n === 2 ? 0.68 : 1),
            rnd() < 0.24,
          );
        }
      }
      if (t.type === "rough" || t.type === "mountain" || t.type === "hills") {
        const mountain = t.type === "mountain";
        for (let i = 0; i < (mountain ? 10 : 5); i++) {
          const a = rnd() * tau,
            rad = mountain ? rnd() * 0.87 : 0.69 + rnd() * 0.27;
          const X = x + Math.cos(a) * rad,
            Z = z + Math.sin(a) * rad,
            s = (0.19 + rnd() * 0.23) * (mountain ? 2.4 : 0.73);
          if (
            v.landscape.nearRoute(X, Z, 0.43) ||
            v.landscape.nearLot(X, Z, 0.15)
          )
            continue;
          stones.push({
            x: X,
            z: Z,
            y: height(X, Z) - s * 0.1,
            w: s,
            h: s * (0.5 + rnd() * 0.65),
            d: s * 0.81,
            rot: a,
            c: 0xaea799,
          });
          shade(X, Z, s * 1.35, 0.68);
        }
      }
      if (t.type === "clear" && rnd() < 0.41) {
        const a = PI / 6 + (PI / 3) * Math.floor(6 * rnd()),
          X = x + Math.sin(a) * 0.98,
          Z = z + Math.cos(a) * 0.98;
        if (
          !t.road &&
          rnd() < 0.32 &&
          !v.landscape.nearRoute(X, Z, 0.76) &&
          height(X, Z) > 0.222 &&
          !v.landscape.nearLot(X, Z, 0.38)
        )
          fences.push({ x: X, y: height(X, Z) - 0.04, z: Z, rot: a, s: 1 });
        else
          for (let j = -2; j <= 2; j++) {
            const dx = X + j * 0.206 * Math.cos(a),
              dz = Z - j * 0.206 * Math.sin(a);
            if (height(dx, dz) > 0.19)
              plant(dx, dz, 0.23 + rnd() * 0.24, false, true);
          }
      }
      if (!t.road && t.type === "clear" && rnd() < 0.16)
        plant(x + 0.88, z - 0.37, 0.66 + rnd() * 0.38);
      if (t.type === "town") {
        for (let j = 0; j < 6; j++) {
          const a = ((j + 0.3) * tau) / 6;
          plant(
            x + 1.12 * Math.sin(a),
            z + 1.12 * Math.cos(a),
            0.56 + 0.66 * rnd(),
            false,
            j % 3 === 0,
          );
        }
      }
      const amount = handheld ? 17 : 28;
      for (let j = 0; j < amount; j++) {
        const a = rnd() * tau,
          d = Math.sqrt(rnd()) * 1.17,
          X = x + d * Math.sin(a),
          Z = z + d * Math.cos(a),
          y = height(X, Z);
        if (
          y < 0.135 ||
          v.landscape.nearRoute(X, Z, 0.285) ||
          v.landscape.nearLot(X, Z, 0.007)
        )
          continue;
        const scale =
          (0.6 + rnd() * 0.65) *
          (d < 0.37 ? 0.46 : 1) *
          (t.type === "forest" ? 0.66 : 1);
        grass.push({
          x: X,
          z: Z,
          y: y - 0.013,
          w: 1 + rnd() * 0.46,
          d: 1,
          h: scale,
          rot: a,
          c: rnd() < 0.3 ? 0xd2b784 : 0xc5cb9a,
        });
      }
    }
    for (let i = 0; i < 190; i++) {
      const a = rnd() * tau,
        rad = 27 + 5 * rnd();
      plant(
        v.mapCenter.x + rad * Math.cos(a),
        v.mapCenter.z + rad * Math.sin(a),
        0.85 + rnd() * 1.37,
        i % 2,
        false,
        true,
      );
    }
    const [oak, leaves] = foliage(v, false),
      [fir, needles] = foliage(v, true);
    instances(v, oak, leaves, oaks);
    instances(v, fir, needles, pines);
    instances(v, oak, leaves, shrubs, false);
    instances(
      v,
      new Cylinder(0.009, 0.029, 1.04, 6),
      v.material({ roughness: 1 }),
      stems,
    );
    // Tapered tufts with darker roots. Split by sector so the frustum can
    // reject whole areas of the map during the low camera passes.
    seed = 453;
    function tufts(sites, number, width, length) {
      const positions = [],
        colors = [],
        normals = [];
      for (let j = 0; j < number; j++) {
        const a = rnd() * tau,
          d = Math.sqrt(rnd()) * 0.104,
          x = Math.sin(a) * d,
          z = Math.cos(a) * d;
        const angle = rnd() * tau,
          dx = width * Math.cos(angle),
          dz = width * Math.sin(angle);
        const y = length * (0.48 + 0.58 * rnd()) * (1 - d * 3.6);
        positions.push(
          x - dx,
          -0.012,
          z - dz,
          x + dx,
          -0.012,
          z + dz,
          x * 1.39 + 0.01,
          y,
          z * 1.41,
        );
        const tint = 0.42 + rnd() * 0.55;
        for (const k of [0.21, 0.31, 1.22]) {
          colors.push(0.28 * k * tint, 0.36 * k * tint, 0.13 * k * tint);
          normals.push(Math.cos(a) * 0.24, 0.94, Math.sin(a) * 0.24);
        }
      }
      const geo = new Buffer();
      for (const [name, array] of [
        ["position", positions],
        ["color", colors],
        ["normal", normals],
      ])
        geo.setAttribute(name, new Attribute(new Float32Array(array), 3));
      const mat = v.material({
        vertexColors: true,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.09,
        side: DoubleSide,
      });
      mat.onBeforeCompile = leaves.onBeforeCompile;
      const bins = new Map();
      for (const item of sites) {
        const key = Math.floor(item.x / 14) + "/" + Math.floor(item.z / 14);
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(item);
      }
      for (const bin of bins.values())
        instances(v, geo, mat, bin, false, false);
    }
    tufts(grass, handheld ? 12 : 19, 0.004, 0.079);
    tufts(reeds, handheld ? 27 : 43, 0.004, 0.091);
    const stone = new GeometrySphere(0.6, handheld ? 6 : 9, handheld ? 5 : 7),
      sp = stone.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i),
        y = sp.getY(i),
        z = sp.getZ(i);
      sp.setXYZ(
        i,
        x + 0.097 * Math.sin(z * 11 + y * 7),
        y + 0.069 * Math.sin(14 * x + z * 9),
        z + 0.08 * Math.sin(x * 11 + y * 5),
      );
    }
    stone.computeVertexNormals();
    instances(
      v,
      stone,
      v.material({ map: texture(v, "aerial_rocks_02_diff"), roughness: 1 }),
      stones,
    );
    const rail = new Parts();
    for (const X of [-0.53, 0, 0.53])
      rail.box(0x5b462e, 0.021, 0.105, 0.021, X, 0.0525, 0);
    for (const Y of [0.045, 0.087])
      rail.box(0x897053, 1.18, 0.017, 0.014, 0, Y, 0.015);
    instances(
      v,
      merge(rail.geos, false),
      v.material({ vertexColors: true }),
      fences,
    );
  }
  function wheel(c, r, w, material, tyre = false) {
    const part = new Parts(),
      group = new Group();
    const disk = (col, radius, depth, x = 0) =>
      part.cyl(col, radius, radius, depth, x, 0, 0, 0, 0, PI / 2, 20);
    disk(c.rubber, r, w);
    disk(c.trim, r * 0.82, w + 0.009);
    disk(c.hull, r * 0.69, w + 0.018);
    disk(c.steel, r * 0.38, w + 0.021);
    disk(c.hub, r * 0.25, w + 0.029);
    for (let i = 0; i < 8; i++) {
      const a = (i * PI) / 4;
      for (const j of [-1, 1])
        part.box(
          c.hub,
          r * 0.06,
          r * 0.095,
          r * 0.1,
          j * (w / 2 + 0.011),
          Math.cos(a) * r * 0.53,
          Math.sin(a) * r * 0.53,
          a,
        );
    }
    if (tyre)
      for (let j = 0; j < 28; j++) {
        const a = (tau * j) / 28;
        part.box(
          0x30302e,
          w * 0.96,
          0.014,
          r * 0.15,
          0,
          r * Math.cos(a),
          r * Math.sin(a),
          a,
          0.21,
        );
      }
    part.buildInto(group, material);
    return group;
  }
  function tracks(n, body, wheels, c, material, opt) {
    const { trackX: x, trackLength: L, trackHeight: H } = opt;
    const sherman = L === 1.2 || (L === 1.22 && H === 0.33),
      panzer = L === 1.22 && H === 0.34;
    const num = sherman ? 6 : panzer || L === 1.4 ? 8 : opt.wheelCount;
    const r =
      L === 1.4
        ? 0.142
        : Math.min(opt.wheelRadius, ((L - 0.17) / (2 * num)) * 0.98);
    const loop = [
      [-L * 0.37, 0.016],
      [L * 0.37, 0.016],
      [L * 0.48, H * 0.29],
      [L * 0.5, H * 0.62],
      [L * 0.45, H * 0.92],
      [L * 0.39, H],
      [-L * 0.39, H],
      [-L * 0.47, H * 0.9],
      [-L * 0.5, H * 0.53],
      [-L * 0.47, H * 0.26],
    ];
    for (const s of [-1, 1]) {
      const X = s * x;
      n.profile(0x27231e, loop, 0.092, X - s * 0.039);
      for (let j = 0; j < loop.length; j++) {
        const [z, y] = loop[j],
          [Z, Y] = loop[(j + 1) % loop.length],
          dz = Z - z,
          dy = Y - y,
          len = Math.hypot(dz, dy),
          a = -Math.atan2(dy, dz);
        const count = Math.max(1, Math.round(len / 0.065));
        for (let k = 0; k < count; k++) {
          const f = (k + 0.5) / count,
            yy = y + dy * f,
            zz = z + dz * f;
          n.box(
            k % 3 ? 0x514838 : 0x615949,
            0.185,
            0.026,
            (len / count) * 0.94,
            X,
            yy,
            zz,
            a,
          );
          n.box(
            0x857861,
            0.195,
            0.015,
            0.015,
            X,
            yy - 0.016 * Math.cos(a),
            zz - 0.016 * Math.sin(a),
            a,
          );
          n.box(0x403b33, 0.018, 0.037, 0.041, X + s * 0.094, yy, zz, a);
        }
      }
      n.box(c.hull, 0.21, 0.018, L * 0.94, X, H + 0.021, 0);
      n.box(c.trim, 0.014, 0.033, L * 0.94, X + s * 0.1, H + 0.017, 0);
      for (let j = 0; j < num; j++) {
        const z = ((j - (num - 1) / 2) * (L - 0.22)) / num;
        const w = wheel(c, r, L === 1.4 ? 0.046 : 0.093, material);
        w.position.set(
          X + s * (L === 1.4 ? (j % 2 ? 0.012 : 0.074) : 0.042),
          r + 0.033,
          z,
        );
        body.add(w);
        wheels.push(w);
      }
      for (const end of [-1, 1]) {
        const z = end * L * 0.414,
          y = H * 0.59;
        n.cyl(c.steel, H * 0.305, H * 0.305, 0.152, X, y, z, 0, 0, PI / 2, 18);
        n.cyl(
          c.trim,
          H * 0.245,
          H * 0.245,
          0.02,
          X + s * 0.082,
          y,
          z,
          0,
          0,
          PI / 2,
          16,
        );
        n.cyl(c.hub, 0.031, 0.031, 0.03, X + s * 0.091, y, z, 0, 0, PI / 2);
        for (let j = 0; j < 10; j++)
          n.cyl(
            0x2d2a24,
            0.013,
            0.013,
            0.01,
            X + s * 0.092,
            y + 0.059 * Math.sin((j * tau) / 10),
            z + 0.059 * Math.cos((j * tau) / 10),
            0,
            0,
            PI / 2,
            6,
          );
      }
      for (let j = 0; j < Math.floor(num / 2); j++) {
        const z = ((j - (Math.floor(num / 2) - 1) / 2) * (L - 0.22) * 2) / num;
        n.cyl(
          c.rubber,
          0.043,
          0.043,
          0.09,
          X + s * 0.025,
          H - 0.059,
          z,
          0,
          0,
          PI / 2,
          12,
        );
        if (sherman) {
          n.box(c.hull, 0.069, 0.115, 0.125, X + s * 0.062, 0.212, z);
          for (const d of [-1, 1]) {
            n.box(
              c.trim,
              0.032,
              0.147,
              0.033,
              X + s * 0.093,
              0.168,
              z + d * 0.059,
              -d * 0.59,
            );
            n.box(
              c.hub,
              0.022,
              0.017,
              0.145,
              X + s * 0.091,
              0.19 + d * 0.032,
              z,
            );
          }
        }
      }
    }
  }
  function tankDetails(part, c, t) {
    if (t.trackLength >= 1.22) {
      // Hatches and sights follow the glacis pitch.
      const heavy = t.trackLength === 1.4;
      for (const side of [-1, 1]) {
        const x = side * (heavy ? 0.226 : 0.224),
          y = heavy ? 0.61 : 0.522,
          z = heavy ? 0.238 : 0.34;
        part.cyl(c.trim, 0.085, 0.092, 0.016, x, y, z);
        part.box(c.hull, 0.088, 0.03, 0.06, x, y + 0.019, z + 0.02);
        part.box(0x272923, 0.059, 0.021, 0.025, x, y + 0.023, z + 0.046);
        part.cyl(
          c.trim,
          0.048,
          0.048,
          0.078,
          side * 0.303,
          0.231,
          t.trackLength * 0.489,
          0,
          0,
          PI / 2,
        );
      }
      if (heavy) {
        part.sphere(c.trim, 0.072, 0.24, 0.434, 0.59);
        part.cyl(c.steel, 0.011, 0.016, 0.221, 0.24, 0.437, 0.69, PI / 2);
        for (let side of [-1, 1]) {
          for (let j = 0; j < 5; j++) {
            const z = 0.49 - j * 0.245;
            part.box(
              c.hull,
              0.021,
              0.136,
              0.236,
              side * 0.572,
              0.35,
              z,
              0,
              0,
              side * 0.052,
            );
            part.box(c.hub, 0.021, 0.014, 0.021, side * 0.585, 0.39, z);
          }
          for (let j = 0; j < 3; j++) {
            part.box(
              c.trim,
              0.036,
              0.113,
              0.084,
              side * 0.491,
              0.526,
              -0.367 + j * 0.105,
            );
            part.box(
              c.steel,
              0.046,
              0.019,
              0.057,
              side * 0.501,
              0.526,
              -0.367 + j * 0.105,
            );
          }
          part.cyl(c.trim, 0.025, 0.031, 0.29, side * 0.16, 0.48, -0.801, 0.08);
        }
      }
    }
    if (t.trackLength === 1.2) {
      // Cast differential cover, towing eyes, headlamps and hull gun.
      part.cyl(c.hull, 0.108, 0.108, 0.804, 0, 0.256, 0.582, 0, 0, PI / 2, 20);
      for (const d of [-1, 1]) {
        part.cyl(
          c.trim,
          0.114,
          0.114,
          0.019,
          d * 0.248,
          0.256,
          0.582,
          0,
          0,
          PI / 2,
          20,
        );
        part.box(c.trim, 0.048, 0.078, 0.082, d * 0.321, 0.215, 0.684, -0.31);
        part.cyl(
          c.steel,
          0.022,
          0.022,
          0.055,
          d * 0.321,
          0.216,
          0.709,
          0,
          0,
          PI / 2,
        );
        part.cyl(
          c.trim,
          0.044,
          0.044,
          0.061,
          d * 0.316,
          0.419,
          0.536,
          PI / 2,
          0,
          0,
          16,
        );
        part.cyl(
          0xe2c98e,
          0.029,
          0.029,
          0.065,
          d * 0.316,
          0.419,
          0.539,
          PI / 2,
          0,
          0,
          16,
        );
        part.box(c.trim, 0.115, 0.014, 0.091, d * 0.316, 0.473, 0.538, -0.23);
        for (const k of [-1, 1])
          part.box(
            c.trim,
            0.009,
            0.11,
            0.022,
            d * 0.316 + k * 0.05,
            0.43,
            0.532,
            -0.16,
          );
        part.box(c.hull, 0.152, 0.016, 0.13, d * 0.189, 0.5, 0.372, -0.28);
        part.box(c.trim, 0.086, 0.034, 0.047, d * 0.189, 0.521, 0.382);
        part.box(0x19232a, 0.064, 0.018, 0.01, d * 0.189, 0.527, 0.408);
        for (let j = 0; j < 7; j++)
          part.box(
            c.trim,
            0.026,
            0.027,
            0.024,
            d * 0.248,
            0.254 + 0.115 * Math.cos(j * 0.42),
            0.582 + 0.11 * Math.sin(j * 0.42),
          );
        for (let j = 0; j < 4; j++) {
          part.box(
            c.trim,
            0.064,
            0.089,
            0.046,
            d * (0.045 + j * 0.078),
            0.385,
            0.583,
            -0.86,
          );
          part.box(
            0x373128,
            0.055,
            0.03,
            0.048,
            d * (0.045 + j * 0.078),
            0.397,
            0.607,
            -0.86,
          );
        }
      }
      part.cyl(0x252521, 0.012, 0.015, 0.19, -0.184, 0.42, 0.617, PI / 2);
      part.sphere(c.hull, 0.059, -0.184, 0.42, 0.535);
    }
    const y = t.hullBaseY + t.hullProfile[4][1],
      L = t.trackLength;
    for (let i = 0; i < 11; i++)
      part.box(
        c.track,
        0.22,
        0.014,
        0.009,
        0.188,
        y + 0.008,
        -0.29 - i * 0.019,
      );
    for (const s of [-1, 1]) {
      const x = s * (t.hullWidth * 0.5 + 0.004);
      for (let j = 0; j < 10; j++)
        part.box(c.hub, 0.014, 0.014, 0.014, x, y - 0.046, 0.32 - 0.086 * j);
      part.box(c.trim, 0.082, 0.048, 0.21, x * 0.86, y + 0.004, -L * 0.302);
      part.cyl(
        c.steel,
        0.009,
        0.01,
        0.34,
        x * 0.845,
        y + 0.05,
        -L * 0.32,
        PI / 2,
      );
      part.box(0x857456, 0.14, 0.088, 0.2, x * 0.86, y + 0.056, -L * 0.315);
      for (const j of [-1, 1])
        part.box(
          0x372f21,
          0.144,
          0.094,
          0.014,
          x * 0.86,
          y + 0.056,
          j * 0.058 - L * 0.315,
        );
      part.cyl(
        c.trim,
        0.023,
        0.023,
        0.065,
        x * 0.58,
        y - 0.18,
        L * 0.52,
        0,
        0,
        PI / 2,
      );
    }
  }
  function commander(part, c, axis) {
    const x = axis ? 0 : -0.13,
      z = -0.12,
      Y = 0.31;
    part.cyl(c.trim, 0.084, 0.099, 0.026, x, Y, z);
    part.cyl(c.hull, 0.12, 0.12, 0.026, 0, 0.002, 0);
    part.cyl(c.turret, 0.071, 0.076, 0.036, 0.097, 0.268, -0.095);
    for (let j = 0; j < 9; j++)
      part.box(
        c.trim,
        0.018,
        0.016,
        0.018,
        0.097 + 0.055 * Math.sin((tau * j) / 9),
        0.287,
        -0.095 + 0.055 * Math.cos((tau * j) / 9),
      );
    part.cyl(c.turret, 0.104, 0.117, 0.305, 0, 0.125, 0.292, 0, 0, PI / 2, 22);
    for (const d of [-1, 1])
      for (let j = 0; j < 4; j++)
        part.box(
          c.hub,
          0.016,
          0.015,
          0.015,
          d * 0.122,
          0.124 + 0.078 * Math.cos(0.9 * j),
          0.292 + 0.106 * Math.sin(0.9 * j),
        );
    part.cyl(0x222119, 0.069, 0.069, 0.028, x, Y + 0.002, z);
    part.cyl(
      c.turret,
      0.085,
      0.085,
      0.019,
      x,
      Y + 0.084,
      z - 0.085,
      1.73,
      0,
      0,
      16,
    );
    part.sphere(c.cloth, 0.076, x, Y + 0.056, z, 1.07, 1.19, 0.81);
    part.cyl(
      0x9f7356,
      0.039,
      0.031,
      0.072,
      x,
      Y + 0.158,
      z + 0.022,
      0,
      0,
      0,
      12,
    );
    part.sphere(c.helmet, 0.055, x, Y + 0.176, z + 0.014, 1, 0.97, 1.1, true);
    part.cyl(c.helmet, 0.056, 0.061, 0.012, x, Y + 0.171, z + 0.014);
    part.box(0xc49a75, 0.013, 0.016, 0.014, x, Y + 0.15, z + 0.063);
    for (const s of [-1, 1]) {
      part.box(
        0x241f19,
        0.008,
        0.005,
        0.008,
        x + s * 0.015,
        Y + 0.16,
        z + 0.058,
      );
      part.cyl(
        0x332c22,
        0.023,
        0.023,
        0.016,
        x + s * 0.041,
        Y + 0.16,
        z + 0.012,
        0,
        0,
        PI / 2,
      );
      part.cyl(
        c.cloth,
        0.024,
        0.025,
        0.121,
        x + s * 0.066,
        Y + 0.078,
        z + 0.047,
        -1.19,
      );
      part.sphere(0xaf8564, 0.022, x + s * 0.058, Y + 0.059, z + 0.105);
    }
    const g = 0.128;
    part.cyl(c.steel, 0.013, 0.016, 0.105, g, 0.301, 0.045);
    part.box(0x282c29, 0.05, 0.047, 0.165, g, 0.36, 0.076);
    part.box(0x777456, 0.064, 0.068, 0.089, g + 0.052, 0.355, 0.063);
    part.cyl(0x30322e, 0.009, 0.012, 0.252, g, 0.364, 0.281, PI / 2);
    part.cyl(0x151715, 0.012, 0.014, 0.026, g, 0.364, 0.41, PI / 2);
    for (let j = 0; j < 5; j++)
      part.box(0x756e5c, 0.027, 0.024, 0.007, g, 0.362, 0.165 + j * 0.012);
  }
  // Shoulder, elbow, wrist and knee endpoints in the existing articulated rig.
  function limb(part, color, r1, r2, start, end) {
    const a = new Vector(...start),
      b = new Vector(...end),
      dir = b.clone().sub(a),
      mid = a.clone().lerp(b, 0.5);
    const g = new Cylinder(r2, r1, dir.length() + 0.01, 8);
    g.rotateX(Math.acos(Math.max(-1, Math.min(1, dir.y / dir.length()))));
    g.rotateY(Math.atan2(dir.x, dir.z));
    part.add(g, color, mid.x, mid.y, mid.z);
  }
  function leg(part, c, side, stance) {
    const stride = side * (stance % 2 ? 0.067 : -0.071),
      knee = [0.008 * side, -0.137, stride * 0.5 + 0.036],
      ankle = [0.015 * side, -0.264, stride];
    limb(part, c.cloth, 0.045, 0.032, [0, 0, 0], knee);
    limb(part, c.cloth, 0.035, 0.023, knee, ankle);
    limb(
      part,
      0x564b35,
      0.028,
      0.026,
      [0.012 * side, -0.204, stride * 0.8 + 0.018],
      ankle,
    );
    part.sphere(
      0x30281f,
      0.034,
      ankle[0],
      -0.278,
      stride + 0.016,
      0.89,
      0.68,
      1.69,
    );
    part.box(0x24231f, 0.052, 0.012, 0.096, ankle[0], -0.294, stride + 0.019);
  }
  function infantry(w, c, axis, stance) {
    const cloth = axis ? 0x596053 : 0x6e694b,
      strap = axis ? 0x3a352d : 0x958357;
    w.sphere(cloth, 0.084, 0, 0.089, 0.012, 1, 1.58, 0.76);
    w.cyl(cloth, 0.078, 0.086, 0.101, 0, 0.036, 0, 0, 0, 0, 12);
    w.cyl(0x40372a, 0.088, 0.088, 0.026, 0, 0.061, 0, 0, 0, 0, 12);
    w.sphere(cloth, 0.078, 0, 0.177, 0.021, 1.23, 0.64, 0.83);
    w.cyl(c.skin, 0.026, 0.03, 0.059, 0, 0.231, 0.044);
    w.sphere(0xb58662, 0.044, 0, 0.269, 0.062, 0.88, 1.16, 1.02);
    w.sphere(c.helmet, 0.059, 0, 0.288, 0.059, 1, 0.89, 1.09, true);
    w.cyl(
      c.helmet,
      0.059,
      0.065,
      axis ? 0.026 : 0.013,
      0,
      0.285,
      0.059,
      -0.066,
      0,
      0,
      16,
    );
    w.cyl(0x413b2d, 0.058, 0.06, 0.012, 0, 0.298, 0.059, 0, 0, 0, 16);
    w.box(0xb78764, 0.012, 0.016, 0.012, 0, 0.262, 0.106);
    w.box(0x603b2c, 0.019, 0.004, 0.008, 0, 0.245, 0.096);
    for (const s of [-1, 1]) {
      w.box(0x34271f, 0.014, 0.006, 0.006, s * 0.017, 0.271, 0.102);
      limb(
        w,
        0x493d28,
        0.004,
        0.005,
        [s * 0.042, 0.28, 0.062],
        [s * 0.02, 0.233, 0.083],
      );
      limb(
        w,
        strap,
        0.013,
        0.012,
        [s * 0.046, 0.217, 0.001],
        [s * 0.059, 0.073, 0.062],
      );
      w.box(0x54452e, 0.052, 0.05, 0.034, s * 0.036, 0.076, 0.077);
      w.box(strap, 0.055, 0.013, 0.039, s * 0.036, 0.096, 0.078);
      w.box(strap, 0.014, 0.114, 0.021, s * 0.033, 0.148, -0.108);
    }
    w.box(c.trim, 0.13, 0.149, 0.059, 0, 0.145, -0.072, 0.11);
    w.cyl(strap, 0.027, 0.027, 0.146, 0, 0.217, -0.075, 0, 0, PI / 2);
    const right = [0.04, 0.176, 0.143],
      left = [0.038, 0.18, 0.249];
    for (const [shoulder, elbow, hand] of [
      [[0.079, 0.186, 0.028], [0.123, 0.113, 0.086], right],
      [[-0.079, 0.185, 0.022], [-0.075, 0.122, 0.155], left],
    ]) {
      limb(w, cloth, 0.034, 0.028, shoulder, elbow);
      limb(w, cloth, 0.028, 0.019, elbow, hand);
      w.sphere(c.skin, 0.018, ...hand, 1, 1, 1.28);
    }
    if (stance === 0)
      w.cyl(0x444335, 0.003, 0.004, 0.26, -0.052, 0.345, -0.074, 0.08);
  }
  function rifle(part, c, axis) {
    part.box(0x583a24, 0.027, 0.043, 0.115, 0, -0.008, -0.071, 0.102);
    part.box(c.wood, 0.026, 0.024, 0.228, 0, 0.004, 0.079);
    part.box(0x292924, 0.021, 0.018, 0.119, 0, 0.017, 0.01);
    part.box(0x302f28, 0.019, 0.032, 0.037, 0, -0.013, 0.014);
    part.cyl(0x292923, 0.007, 0.008, 0.213, 0, 0.014, 0.183, PI / 2);
    for (const z of [0.118, 0.182, 0.272])
      part.box(c.steel, 0.019, 0.028, 0.008, 0, 0.014, z);
    if (axis)
      part.cyl(c.steel, 0.006, 0.006, 0.03, 0.016, 0.013, -0.022, 0, 0, PI / 2);
  }
  function weatherSteel(v, mat) {
    const patina = texture(v, "forest_ground_04_diff", true);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.patina = { value: patina };
      shader.vertexShader =
        "varying vec3 metalPos;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nmetalPos=position;",
        );
      shader.fragmentShader =
        "varying vec3 metalPos; uniform sampler2D patina;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `
        #include <color_fragment>
        vec2 uvP=metalPos.xy+metalPos.zy*vec2(.76,.29)+metalPos.xz*vec2(.32,.38);
        float worn=texture2D(patina,uvP*.51).r;
        float grit=texture2D(patina,uvP*1.41).r;
        float dirt=clamp(.63-metalPos.y*1.75+(grit-.49)*1.4,0.,.86);
        diffuseColor.rgb*=clamp(-.36+worn*2.18+grit*.92,.34,1.98);
        float lum=dot(diffuseColor.rgb,vec3(.3,.57,.13));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(lum),.38)*vec3(.92,.83,.82);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.078,.052,.029)*(.28+grit),dirt*.8);
        diffuseColor.rgb+=vec3(.17,.155,.127)*smoothstep(.53,.72,grit);
      `,
        );
    };
  }
  function scout(h, g, c, allied) {
    for (const side of [-1, 1]) {
      const x = side * 0.43;
      h.box(c.hull, 0.214, 0.024, 1.19, x, 0.403, -0.01);
      for (const end of [-1, 1]) {
        h.box(c.trim, 0.205, 0.022, 0.173, x, 0.368, end * 0.615, end * 0.49);
        h.box(c.trim, 0.031, 0.07, 0.09, x + side * 0.093, 0.41, end * 0.454);
        h.box(c.steel, 0.092, 0.042, 0.016, side * 0.21, 0.433, end * 0.516);
      }
      h.box(c.hull, 0.176, 0.077, 0.149, side * 0.188, 0.482, 0.275, -0.27);
      h.box(0x181f20, 0.131, 0.025, 0.027, side * 0.188, 0.51, 0.346);
      h.box(c.hub, 0.138, 0.013, 0.04, side * 0.188, 0.53, 0.346);
      for (let i = 0; i < 9; i++)
        h.box(
          c.hub,
          0.016,
          0.016,
          0.016,
          side * 0.375,
          0.344,
          0.36 - i * 0.087,
        );
      h.cyl(c.trim, 0.046, 0.047, 0.052, side * 0.28, 0.389, 0.564, PI / 2);
      h.cyl(0xeacc8c, 0.034, 0.034, 0.056, side * 0.28, 0.389, 0.566, PI / 2);
      h.box(c.trim, 0.15, 0.022, 0.105, side * 0.28, 0.439, 0.555);
      h.box(c.cloth, 0.118, 0.16, 0.255, x, 0.496, -0.251);
      for (const j of [-1, 1])
        h.box(c.trim, 0.124, 0.164, 0.023, x, 0.498, -0.251 + j * 0.084);
      g.box(c.trim, 0.068, 0.031, 0.085, side * 0.14, 0.19, 0.046);
      g.box(0x222624, 0.042, 0.018, 0.02, side * 0.14, 0.19, 0.085);
    }
    h.cyl(c.trim, 0.022, 0.025, 0.125, -0.33, 0.56, -0.44);
    h.cyl(c.steel, 0.003, 0.005, 0.81, -0.33, 1.02, -0.47, -0.078);
    h.box(c.track, 0.4, 0.022, 0.24, 0, 0.51, -0.312);
    for (let j = -5; j <= 5; j++)
      h.box(c.hull, 0.022, 0.028, 0.21, j * 0.034, 0.519, -0.312);
    if (allied) {
      g.cyl(0x211f17, 0.142, 0.136, 0.009, 0, 0.205, 0, 0, 0, 0, 19);
      g.cyl(c.trim, 0.012, 0.012, 0.17, -0.15, 0.25, -0.073);
      g.box(c.steel, 0.04, 0.04, 0.12, -0.15, 0.332, -0.073);
      g.cyl(c.steel, 0.009, 0.01, 0.22, -0.15, 0.332, 0.076, PI / 2);
      g.box(c.cloth, 0.21, 0.125, 0.063, 0, 0.14, -0.225);
    }
  }
  function panzer(t, c, heavy) {
    const y = heavy ? 0.27 : 0.222;
    const X = -0.15,
      Z = -0.12;
    // Vision blocks, turret stowage bin, smoke launchers and lifting eyes.
    for (let i = 0; i < 8; i++) {
      const a = (i * PI) / 4,
        x = X + 0.093 * Math.sin(a),
        z = Z + 0.093 * Math.cos(a);
      t.box(c.trim, 0.053, 0.064, 0.028, x, y + 0.05, z, 0, a);
      t.box(0x1b2122, 0.035, 0.017, 0.033, x, y + 0.062, z, 0, a);
    }
    t.cyl(c.hull, 0.105, 0.113, 0.012, X, y + 0.096, Z, 0, 0, 0, 16);
    t.box(c.trim, 0.086, 0.023, 0.016, X, y + 0.115, Z);
    t.cyl(c.trim, 0.075, 0.082, 0.022, 0.105, y + 0.008, -0.045);
    t.box(c.hull, 0.44, 0.163, 0.155, 0, 0.143, -0.372);
    t.box(c.trim, 0.456, 0.015, 0.159, 0, 0.226, -0.372);
    for (const s of [-1, 1]) {
      t.box(c.trim, 0.038, 0.052, 0.082, s * 0.165, y, 0.116);
      t.box(c.steel, 0.027, 0.013, 0.082, s * 0.165, y + 0.03, 0.116);
      for (let j = 0; j < 3; j++) {
        t.cyl(
          c.trim,
          0.02,
          0.02,
          0.097,
          s * 0.252,
          0.196 - j * 0.038,
          0.184,
          1.13,
          s * 0.34,
        );
        t.cyl(
          c.track,
          0.015,
          0.015,
          0.101,
          s * 0.252,
          0.196 - j * 0.038,
          0.184,
          1.13,
          s * 0.34,
        );
      }
      if (!heavy) {
        t.box(
          c.turret,
          0.025,
          0.256,
          0.424,
          s * 0.312,
          0.122,
          -0.048,
          0,
          0,
          s * 0.125,
        );
        t.box(
          c.turret,
          0.025,
          0.256,
          0.216,
          s * 0.267,
          0.122,
          -0.355,
          0,
          s * 0.41,
          s * 0.125,
        );
        for (let j = 0; j < 5; j++)
          t.box(c.hub, 0.02, 0.013, 0.013, s * 0.312, 0.207, 0.126 - j * 0.084);
      }
    }
    if (!heavy)
      t.cyl(c.trim, 0.117, 0.12, 0.355, 0, 0.109, 0.275, 0, 0, PI / 2, 16);
  }
  return {
    updateSightline,
    scout,
    panzer,
    surface,
    tracks,
    wheel,
    tankDetails,
    commander,
    leg,
    infantry,
    rifle,
    weatherSteel,
  };
}
