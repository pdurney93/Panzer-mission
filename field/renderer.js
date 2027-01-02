import { pasture, skyWash } from "./illustration.js";
import { deformGround } from "./groundDamage.js";
import { destruction } from "./destruction.js";
import { wheelMarks, rutSampler } from "./ruts.js";
import { grove } from "./grove.js";
import { undergrowth } from "./undergrowth.js";
import { equipment } from "./equipment.js";
import { vegetation } from "./vegetation.js";
import { mapGround } from "./landscape.js";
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
      image.src = new URL(
        name.endsWith(".webp") ? name : name + ".jpg",
        import.meta.url,
      ).href;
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
    const compactTextures = handheld || view.softwareGL;
    tex.anisotropy = Math.min(compactTextures ? 2 : 8, view.renderer.capabilities.getMaxAnisotropy());
    if (!linear) tex.colorSpace = sRGB;
    function upload() {
      if (compactTextures && img.naturalWidth > 1536) {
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
    }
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
    v.damage.update();
    v.trimPlants?.();
    v.updateGrass?.();
    const a = v.camera.position,
      b = v.controls.target;
    const close =
      v.inspecting || (v.cinema?.directed && v.controls.getDistance() < 6);
    const key = close
      ? [a.x, a.y, a.z, b.x, b.y, b.z].map((x) => x.toFixed(3)).join("/")
      : "map";
    if (key === v.cutawayKey) return;
    v.cutawayKey = key;
    const dx = b.x - a.x,
      dz = b.z - a.z,
      span = dx * dx + dz * dz;
    for (const { batch, items } of v.occluders) {
      let changed = false, showing = 0;
      const data = batch.instanceMatrix.array;
      items.forEach(({ x, y, z }, i) => {
        const t = ((x - a.x) * dx + (z - a.z) * dz) / (span || 1);
        const side = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
        const obstructs =
          close &&
          t > -0.28 &&
          t < 1.11 &&
          side < (v.cinema?.directed ? 0.53 : 1.3) &&
          a.y + t * (b.y - a.y) < y + 2.55;
        const hidden = v.damage.pose(batch,items[i],i,obstructs);
        const h = hidden ? -140 : Math.fround(y);
        if (h!==-140)showing++;
        if (data[i * 16 + 13] !== h) {
          data[i * 16 + 13] = h;
          changed = true;
        }
      });
      if (batch.userData.damageStage!==undefined) batch.visible=showing>0;
      if (changed) batch.instanceMatrix.needsUpdate = true;
    }
  }
  function surface(v, engine) {
    v.occluders = [];
    v.cutawayKey = "";

    const tiles = engine.state.tiles;
    const { points, nearest, ground } = mapGround(tiles, world, axial, neighbours, noise);
    const xs = points.map((p) => p.x),
      zs = points.map((p) => p.z),
      cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    v.mapCenter = { x: cx, z: cz };
    v.sun.position.set(cx - 30, 32, cz - 16);
    v.sun.target.position.set(cx, 0, cz);
    v.sun.target.updateMatrixWorld();
    const width = Math.ceil(Math.max(...xs) - Math.min(...xs)) + 8,
      depth = Math.ceil(Math.max(...zs) - Math.min(...zs)) + 8;
    v.landscape = ground;
    v.damage = destruction(v,Vector,Color,axial);
    v.riverTiles = points.filter((p) => !p.land);
    const sample = v.landscape.height;
    v.groundHeight = sample;

    v.daylight=handheld?null:texture(v,"daylight");
    const mist=texture(v,"kloofendal");
    const skyMat = new Basic({
      map: mist,
      side: DoubleSide,
      fog: false,
      depthWrite: false,
    });
    v.terrainStyle = { value: 0 };
    const sunshine = { value: 0 };
    v.updateSky=()=>{
      const sunny=v.qualityTier!=="low" && v.daylight && v.weather==="clear";
      sunshine.value=sunny?1:0;
      skyMat.map=sunny?v.daylight:mist;
      v.sky.rotation.y=sunny?.04:2.4;
    };
    // Fade the distant sky into the mission fog at the horizon.
    skyMat.onBeforeCompile = (shader) => {
      shader.uniforms.illustrated = v.terrainStyle;
      shader.uniforms.sunshine = sunshine;
      shader.uniforms.haze = { value: v.scene.fog.color };
      shader.vertexShader =
        "varying float altitude;varying vec3 skyRay;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n altitude=position.y/119.;skyRay=mat3(modelMatrix)*position;",
        );
      shader.fragmentShader =
        skyWash + "varying float altitude;uniform vec3 haze;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          "outgoingLight=illustrated>.5 ? cloudPaint(outgoingLight,haze) : mix(haze,outgoingLight,smoothstep(.008,.187,altitude));\n#include <opaque_fragment>",
        );
    };
    if(v.daylight) {
      v.daylight.repeat.set(1,1.19);
      v.daylight.offset.set(0,-.078);
    }
    skyMat.map.repeat.set(1, 1.28);
    skyMat.map.offset.set(0, -0.062);
    v.sky = mesh(v, new GeometrySphere(119, 48, 32), skyMat, false);
    v.sky.scale.x = -1;
    v.sky.rotation.y = 2.4;
    v.sky.renderOrder = -20;
    const N = handheld || v.softwareGL ? 1536 : 3072,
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
    const resolution = handheld ? 8 : 11,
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
    const tracks = canvas(handheld ? 512 : 1536);
    v.ruts = wheelMarks(v, tracks, fromCanvas(v,tracks,true), Vector, deformGround(geo,nx,nz));
    const uniforms = {
      ...v.ruts.uniforms,
      illustrated: v.terrainStyle,
      closeTurf: { value: texture(v, "leafy_grass_diff") },
      closeNormal: { value: texture(v, "leafy_grass_nor_gl", true) },
      litter: { value: texture(v, "forest_leaves_04_diff") },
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
        "attribute vec3 cover; varying vec2 soilXZ; varying vec3 ground; varying vec2 fieldUV; varying float fieldY;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nsoilXZ=position.xz;ground=cover; fieldUV=uv;fieldY=position.y;",
        );
      shader.fragmentShader = rutSampler + pasture +
        "varying vec2 soilXZ; varying vec3 ground; varying vec2 fieldUV; varying float fieldY; uniform sampler2D worn,dirt,leaf,rock,fieldMask,mudNormal,meadow,closeTurf,closeNormal,litter;\n" +
        shader.fragmentShader
          .replace(
            "#include <map_fragment>",
            `
        #include <map_fragment>
        vec2 uv0=vMapUv;
        vec3 dry=texture2D(worn,uv0*.22).rgb;
        vec2 soilUV=uv0*3.64;
        vec3 mud=texture2D(dirt,soilUV).rgb;
        vec3 path=texture2D(meadow,uv0*.73).rgb;
        vec3 route=texture2D(fieldMask,fieldUV+.0011*(dry.rg+path.rg-.32)).rgb;
        float sod=smoothstep(.047,.27,dry.r+.3*path.g);
        vec3 grass=mix(diffuseColor.rgb*vec3(.65,.91,.53),path*vec3(.66,.74,.59),.11+.32*sod);
        vec2 closeUV=mat2(.82,.57,-.57,.82)*uv0*3.36;
        vec3 blade=texture2D(closeTurf,closeUV).rgb;
        vec3 flecks=texture2D(litter,closeUV*3.1).rgb;
        vec3 leaves=texture2D(litter,uv0*2.24).rgb;
        grass=mix(grass,blade*vec3(.42,.66,.45),.56)*(.44+texture2D(worn,uv0*.078).g*2.5);
        // Long bands of pasture and stubble at field scale, with
        // smaller variations in growth and exposed soil within each run.
        vec2 rows=mat2(.971,.238,-.238,.971)*uv0;
        float growth=texture2D(worn,rows*vec2(.032,.118)).r;
        float strip=smoothstep(.087,.21,growth+.04*sin(rows.y*4.+path.r));
        float furrow=.97+.03*sin(rows.y*62.+.46*sin(rows.x*1.8));
        grass=mix(grass*vec3(.36,.55,.56),grass*vec3(.97,.76,.5)*furrow,strip);
        grass*=.75+1.63*texture2D(meadow,uv0*vec2(.11,.32)).g;
        vec3 col=mix(grass,texture2D(rock,uv0*1.8).rgb*vec3(.60,.54,.48),smoothstep(.24,1.,ground.r+.9*(dry.r-.17))*.68);
        col=mix(col,mix(texture2D(leaf,uv0*1.31).rgb,leaves*.66,.55),ground.g*.89);
        // Split the broad brown forest mask into broken leaf litter,
        // bare earth and moss. Use the same broad pattern as the tuft sites.
        float tuft=.5+.27*sin(11.*soilXZ.x+17.*soilXZ.y)
          +.22*cos(23.*soilXZ.y-29.*soilXZ.x);
        float moss=smoothstep(.45,.89,tuft+.69*(blade.g-.16)+.55*(flecks.g-.14));
        col=mix(col,blade*vec3(.38,.55,.26)*(.6+leaves.g),moss*.71*ground.g);
        float bank=1.-smoothstep(.115,.2,fieldY+.09*(path.g-.18));
        float road=smoothstep(.16,.94,route.r+path.r*.45+blade.g*.62-.22);
        float rut=smoothstep(.13,.96,route.b+.74*(leaves.g-.21)+.95*(mud.g-.13)+.62*(flecks.r-.24));
        float pool=route.b*smoothstep(.23,.31,dry.r+mud.r*.37+path.r*.21);
        float wet=max(bank,max(pool,rut*.65));
        // A broken gravel shoulder follows the road mask, outside its packed centre.
        float shoulder=4.*road*(1.-road)*(1.-bank);
        float gravel=smoothstep(.21,.46,flecks.r+.4*dry.g);
        float exposed=max(road,bank);
        vec3 earth=mix(path*vec3(.97,.8,.68),mud*1.32,clamp(.66+.61*route.b+.44*bank,0.,1.));
        earth=mix(earth,leaves*vec3(.73,.78,.73),.26+.28*bank);
        col=mix(col,earth*vec3(.54,.47,.43)*(1.-.39*wet),exposed);
        col=mix(col,vec3(.22,.184,.132)*(.42+dry.g),shoulder*gravel*.56);
        col*=1.-.27*rut*(1.-bank);
        col*=clamp(.68+flecks.r*1.37,.53,1.32);
        col*=.81+1.06*blade.g;
        if(illustrated>.5) col=landscapePaint(col,soilXZ,ground.g,ground.r,exposed,strip);
        vec3 marks=tracksAt(soilXZ);
        float gouge=smoothstep(.03,.87,marks.r);
        float heave=smoothstep(.05,.83,marks.g)*(.57+.43*smoothstep(.09,.22,mud.r));
        float printDepth=marks.b;
        vec3 peat=mud*vec3(.39,.27,.19)*(.44+flecks.g*2.1);
        col=mix(col,peat*(.74-.5*printDepth),gouge*.98);
        col=mix(col,mud*vec3(.93,.69,.48)*(.55+blade.r*1.4),heave*.89);
        float ridge=heave*.0022-gouge*.0026-printDepth*.0016;
        exposed=max(exposed,max(heave,gouge));
        wet=clamp(max(wet,.6*gouge+.26*printDepth),0.,1.);
        diffuseColor.rgb=col*route.g*mix(vec3(.33,.4,.41),vec3(1.),ground.b);
      `,
          )
          .replace(
            "#include <roughnessmap_fragment>",
            `
          #include <roughnessmap_fragment>
          roughnessFactor=mix(.96,.155,wet);
          roughnessFactor=mix(roughnessFactor,.65-.18*printDepth,gouge);
        `,
          )
          .replace(
            "#include <normal_fragment_maps>",
            `
          vec3 micro=mix(texture2D(normalMap,vNormalMapUv).xyz,texture2D(mudNormal,soilUV).xyz,max(exposed,ground.r));
          micro=micro*2.-1.;
          vec2 fibers=texture2D(closeNormal,closeUV).xy*2.-1.;
          micro.xy+=mat2(.82,-.57,.57,.82)*fibers*.84;
          micro.xy+=texture2D(mudNormal,soilUV*2.1).xy-.5;
          micro.xy*=mix(.91,.05,wet)*(1.-.63*illustrated);
          normal=normalize(tbn*micro);
          vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
          vec3 ax=cross(dy,normal),ay=cross(normal,dx);
          float det=dot(dx,ax);
          vec3 slope=sign(det)*(dFdx(ridge)*ax+dFdy(ridge)*ay);
          normal=normalize(normal-clamp(slope/max(abs(det),1.e-10),vec3(-.78),vec3(.78)));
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
    // Retain bed depth at the same vertices as the terrain. The material
    // reads it only in the desktop illustration style.
    const bedDepth = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) bedDepth[i] = .11 - pos.getY(i);
    water.setAttribute("bedDepth", new Attribute(bedDepth, 1));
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
    // Interpolate the exact two triangles used by PlaneGeometry. This
    // prevents tufts from ending above the surface on steep riverbanks.
    v.soilHeight = (x, z) => {
      const dx = ((x - cx + width / 2) * nx) / width,
        dz = ((z - cz + depth / 2) * nz) / depth;
      const u = Math.floor(dx),
        w = Math.floor(dz),
        i = u + w * (nx + 1);
      if (u < 0 || w < 0 || u >= nx || w >= nz) return sample(x, z);
      const a = dx - u,
        b = dz - w;
      const y1 = pos.getY(i + 1),
        y2 = pos.getY(i + nx + 1);
      return a + b <= 1
        ? (1 - a - b) * pos.getY(i) + a * y1 + b * y2
        : (a + b - 1) * pos.getY(i + nx + 2) + (1 - b) * y1 + (1 - a) * y2;
    };
    decorate(v, points, v.soilHeight, shade);
    structures(v, { Parts, merge, texture, instances, shade, rooms: !handheld });
    makeRiver(v, water, { RenderTarget, ClipPlane, Vector, mesh });
    biome.needsUpdate = true;
  }
  function decorate(v, points, height, shade) {
    const plants = grove(Buffer, Attribute),
      ferns = [],
      pines = [],
      oaks = [],
      shrubs = [],
      stones = [],
      reeds = [],
      grass = [],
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
        s *= small ? 0.94 : 0.88;
      }
      const y = far ? -0.18 : height(x, z) - 0.025,
        rot = rnd() * tau,
        c = palette[Math.floor(rnd() * (small ? 5 : 4))];
      (small ? shrubs : pine ? pines : oaks).push({
        x,
        z,
        y,
        s,
        rot,
        w: small ? s*(1.12+.27*Math.sin(6*x+z)) : s*(1.06 + .24*Math.sin(5.7*x + z)),
        h: small ? s*(.99+.24*Math.cos(3*x-4*z)) : s,
        d: small ? s*(1.13+.19*Math.sin(3*z-x)) : s*(1.04 + .19*Math.cos(3.2*z - x)),
        c: pine ? 0xb0b6a7 : c,
      });

      if (!far) {
        shade(x,z,s*(small ? .56 : .91),small ? .36 : .53,.12*s);
        shade(x,z,s*(small ? .26 : .14),.56,0);
      }
    }
    for (const { t, x, z, land } of points) {
      seed = Math.floor(noise(t.q, t.r, 7789) * 2147483647);
      // Scatter along both banks of any river. Group rushes into beds and
      // leave some open reaches, independent of map orientation.
      if (!land) {
        for (let j = 0; j < 290; j++) {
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
              y: y - 0.008,
              w: 0.5 + rnd() * 0.5,
              h: 0.37 + rnd() * 0.72,
              d: 0.55,
              rot: rnd() * PI,
              c: rnd() < 0.5 ? 0xffda8a : 0xe3e89d,
            });
          } else if (rnd() < 0.55) {
            const s = 0.031 + rnd() * 0.095;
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
            s = (0.126 + rnd() * 0.191) * (mountain ? 2.4 : 0.73);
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
            h: s * (0.77 + rnd() * 0.72),
            d: s * 0.81,
            rot: a,
            c: 0xaea799,
          });
          shade(X, Z, s * 1.35, 0.68);
        }
      }
      if(t.hedge) {
        const a=t.hedge.angle;
        for(let j=-2;j<=2;j++) {
          const X=x+Math.sin(a)*.82+Math.cos(a)*j*.19;
          const Z=z+Math.cos(a)*.82-Math.sin(a)*j*.19;
          plant(X,Z,.34,false,true);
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
      const amount = handheld ? 85 : 136;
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
          (0.38 + rnd() * 0.52) *
          (d < 0.37 ? 0.46 : 1) *
          (t.type === "forest" ? 0.66 : 1);
        // Grass follows swathes of damp and dry ground across hex boundaries.
        const lush = .5 + .29*Math.sin(3.2*X + 1.9*Z + Math.sin(Z*6))
          + .21*Math.sin(7.3*Z - X*2.8);
        grass.push({
          x: X,
          z: Z,
          y: y - 0.003,
          w: 0.78 + rnd() * 0.64,
          d: .72 + lush*.31,
          h: scale * (.46 + lush*1.04),
          rot: a,
          c: rnd() > lush + .12 ? 0xf1c47a : lush > .6 ? 0xadd48c : 0xdde2b1,
        });
      }
    }
    // Field boundaries cross tile seams. Leave gates at roads, runs of
    // open ground and room around every potential unit position.
    const landTypes = new Map(points.map(({ t }) => [t.key, t.type]));
    for (const { t, x, z } of points) {
      seed = Math.floor(noise(t.q, t.r, 872) * 1e8);
      const forest = t.type === "forest";
      if (forest || t.type === "river" || t.type === "hills") {
        for (let j = 0; j < (forest ? 62 : 24); j++) {
          const a = rnd() * tau,
            r = 0.21 + rnd() * 0.92;
          const X = x + Math.cos(a) * r,
            Z = z + Math.sin(a) * r,
            y = height(X, Z);
          if (
            y < 0.119 ||
            v.landscape.nearRoute(X, Z, 0.22) ||
            v.landscape.nearLot(X, Z, 0.08)
          )
            continue;
          const s = 0.18 + .51 * rnd();
          ferns.push({
            x: X,
            z: Z,
            y: y - 0.003,
            rot: tau * rnd(),
            s,
            c: rnd() < 0.47 ? 0xbcc48a : 0xa6af72,
          });
        }
      }
      if (t.type !== "clear" || t.road || rnd() > 0.235) continue;
      const a = rnd() < 0.51 ? 0.24 : 1.811;
      const off = 0.77 + 0.24 * rnd();
      for (let j = -11; j <= 11; j++) {
        const d = j * 0.137;
        const w = off + Math.sin(d * 4) * 0.047 + rnd() * 0.09;
        const X = x + d * Math.cos(a) + w * Math.sin(a),
          Z = z - d * Math.sin(a) + w * Math.cos(a);
        const { q, r } = axial(X, Z);
        if (!["clear", "hills", "forest"].includes(landTypes.get(q + "," + r)))
          continue;
        const ctr = world(q, r);
        if (Math.hypot(X - ctr.x, Z - ctr.z) < 0.45 || rnd() < 0.12) continue;
        const tree = rnd() < 0.068;
        plant(
          X,
          Z,
          tree ? 0.45 + rnd() * 0.47 : 0.31 + rnd() * 0.37,
          false,
          !tree,
        );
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
    v.damage.register(oaks,"tree");
    v.damage.register(pines,"tree");
    v.damage.register(shrubs,"shrub");
    v.damage.register(fences,"fence");
    vegetation(
      v,
      { oaks, pines, shrubs, grass, reeds, ferns, grove: plants },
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
    );
    undergrowth(v, {
      Buffer,
      Attribute,
      noise,
      DoubleSide,
      Instanced,
      Color,
      handheld,
      nearestTile: (x, z) => axial(x, z),
    });
    if (plants) {
      const mat = v.material({
        map: texture(v, "rock_moss_set_01"),
        roughness: 1,
      });
      for (const [j, name] of ["rockA", "rockB"].entries())
        instances(
          v,
          plants.mesh(name),
          mat,
          stones.filter((s, i) => i % 2 === j),
        );
    } else {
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
    }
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
    if (tyre) {
      part.lathe(c.rubber,[[.57,-.41],[.7,-.54],[.84,-.54],[.946,-.44],
        [.992,-.31],[.992,.31],[.946,.44],[.84,.54],[.7,.54],[.57,.41]]
        .map(([radius,x])=>[radius*r,x*w]),0,0,0,24);
      part.geos.at(-1).rotateZ(PI/2);
    } else disk(c.rubber, r, w);
    disk(c.trim, r * (tyre ? .69 : .82), w + 0.009);
    disk(c.hull, r * (tyre ? .59 : .69), w + 0.018);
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
          w * 0.79,
          0.014,
          r * 0.15,
          0,
          r * Math.cos(a),
          r * Math.sin(a),
          a,
          j%2 ? .24 : -.24,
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
    // Keep the original geometry for scale fitting and asset fallback.
    // Record the ranges replaced by animated shoes and suspension trucks.
    const ranges = body.userData.runningGear = [];
    const vertexCount = () => n.geos.reduce((sum,g)=>sum+g.attributes.position.count,0);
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
      const beltStart = vertexCount();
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
      ranges.push([beltStart,vertexCount()]);
      n.box(c.hull, 0.21, 0.018, L * 0.94, X, H + 0.021, 0);
      n.box(c.trim, 0.014, 0.033, L * 0.94, X + s * 0.1, H + 0.017, 0);
      for (let j = 0; j < num; j++) {
        // Three paired bogies with daylight between adjacent trucks.
        const z = sherman
          ? ((Math.floor(j / 2) - 1) * (L - 0.22)) / 3 +
            (j % 2 ? 1 : -1) * 0.069
          : ((j - (num - 1) / 2) * (L - 0.22)) / num;
        const w = wheel(c, r, L === 1.4 ? 0.046 : 0.093, material);
        w.position.set(
          X + s * (L === 1.4 ? (j % 2 ? 0.012 : 0.074) : 0.042),
          r + 0.033,
          z,
        );
        body.add(w);
        wheels.push(w);
      }
      const gearStart = vertexCount();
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
      if (L !== 1.04) ranges.push([gearStart,vertexCount()]);
    }
  }
  const { crew, gunner, leg, infantry, rifle, fit, parcel, weatherSteel } = equipment({
    Cylinder,
    Vector,
    Box,
    texture,
  });
  function tankDetails(part, c, t) {
    fit(part, c, t);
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
      part.cyl(0x252521, 0.006, 0.009, 0.135, -0.184, 0.42, 0.597, PI / 2);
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
    crew(part, c, x, Y, z, axis);
    const g = 0.128;
    part.cyl(c.steel, 0.013, 0.016, 0.105, g, 0.301, 0.045);
    part.box(0x282c29, 0.05, 0.047, 0.165, g, 0.36, 0.076);
    part.box(0x777456, 0.064, 0.068, 0.089, g + 0.052, 0.355, 0.063);
    part.cyl(0x30322e, 0.009, 0.012, 0.252, g, 0.364, 0.281, PI / 2);
    part.cyl(0x151715, 0.012, 0.014, 0.026, g, 0.364, 0.41, PI / 2);
    for (let j = 0; j < 5; j++)
      part.box(0x756e5c, 0.027, 0.024, 0.007, g, 0.362, 0.165 + j * 0.012);
  }
  function scout(h, g, c, allied) {
    // Both scout hulls use the same local +Z forward axis. Keep fittings on
    // the chassis batch so articulation never drags the axles with the tyres.
    const rear=allied ? -.64 : -.62;
    const dark=0x252421;
    for (const z of (allied ? [-.42,0,.42] : [-.4,.4])) {
      h.cyl(c.steel,.036,.036,.82,0,.162,z,0,0,PI/2,8);
      h.cyl(c.trim,.073,.073,.13,0,.166,z,0,0,PI/2,8);
      for (const side of [-1,1])
        h.box(c.steel,.046,.04,.29,side*.26,.195,z);
    }
    // Recessed cooling panel with angled louvers and bolted rear access door.
    h.box(c.trim,.47,.184,.043,0,.352,rear+.007);
    h.box(dark,.407,.122,.02,0,.359,rear-.019);
    for(let i=0;i<5;i++)
      h.box(c.hull,.401,.013,.038,0,.307+i*.025,rear-.03,-.38);
    h.box(c.trim,.014,.133,.025,0,.36,rear-.042);
    for (const side of [-1,1]) {
      h.box(c.hub,.071,.021,.024,side*.158,.434,rear-.022);
      for(let j=0;j<3;j++)
        h.cyl(c.hub,.007,.007,.014,side*.217,.295+j*.06,rear-.017,PI/2,0,0,6);
      h.box(c.steel,.075,.062,.046,side*.292,.266,rear+.005);
      for(const s of [-1,1])
        h.box(c.trim,.014,.051,.064,side*.292+s*.022,.255,rear-.038);
      h.cyl(c.hub,.012,.012,.077,side*.292,.254,rear-.062,0,0,PI/2,8);
      // Blackout lamps and a folded guard on either end of the rear apron.
      h.box(c.steel,.078,.056,.038,side*.455,.347,-.666);
      h.box(0x76271a,.055,.013,.01,side*.455,.346,-.69);
      h.box(c.hull,.085,.01,.048,side*.455,.374,-.671);
      // Canvas roll tie-downs, clasps and fender stiffening flanges.
      h.cyl(c.trim,.038,.038,.014,side*.118,.59,-.44,0,0,PI/2,10);
      for(const j of [-1,1]) {
        h.box(c.hub,.022,.036,.019,side*.43,.527,-.251+j*.084);
        h.box(c.trim,.01,.03,.913,side*.43+j*.092,.39,-.005);
      }
    }
    h.cyl(0x544839,.032,.032,.27,.285,.401,rear+.086,PI/2,0,0,10);
    h.cyl(dark,.023,.023,.008,.285,.401,rear-.049,PI/2,0,0,10);

    for (const side of [-1, 1]) {
      const x = side * 0.43;
      h.box(c.trim,.099,.055,.198,side*.318,.354,.523);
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
      g.cyl(c.trim, 0.012, 0.012, 0.17, -0.15, 0.25, -0.073);
      g.box(c.steel, 0.04, 0.04, 0.12, -0.15, 0.332, -0.073);
      g.cyl(c.steel, 0.009, 0.01, 0.22, -0.15, 0.332, 0.076, PI / 2);
      g.box(c.cloth, 0.21, 0.125, 0.063, 0, 0.14, -0.225);
      // M8 ring mount, side lockers and fastened lid lips.
      g.lathe(c.trim,[[.213,0],[.213,.02],[.191,.02],[.191,0],[.213,0]],0,.216,0,24);
      for (const side of [-1,1]) {
        g.cyl(c.steel,.009,.011,.052,side*.196,.211,0);
        h.box(c.hull,.133,.096,.31,side*.437,.461,.168);
        h.box(c.trim,.145,.017,.32,side*.437,.516,.168);
        for(const z of [.068,.268])
          h.box(c.hub,.012,.048,.023,side*.508,.488,z);
      }
    } else {
      // Sd.Kfz. 222 split anti-grenade screens, raised either side of the gun.
      for (const side of [-1,1]) {
        const tilt=side*.89;
        for (let j=0;j<=8;j++) {
          const r=.022*j;
          const x=side*(.159-r*Math.cos(tilt)), y=.209+r*Math.sin(.89);
          const width=j===0 || j===8 ? .009 : .003;
          g.box(c.steel,width,width,.284,x,y,0);
        }
        for (let j=-6;j<=6;j++) {
          const width=Math.abs(j)===6 ? .009 : .003;
          g.box(c.trim,width,.176,width,side*.104,.277,j*.0235,0,0,tilt);
        }
      }
      h.cyl(c.rubber,.155,.155,.078,0,.43,-.684,PI/2,0,0,24);
      h.cyl(c.hull,.096,.096,.085,0,.43,-.684,PI/2,0,0,16);
      h.cyl(c.trim,.039,.039,.102,0,.43,-.684,PI/2);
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
    texture,
    crew,
    gunner,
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
    parcel,
    weatherSteel,
  };
}
