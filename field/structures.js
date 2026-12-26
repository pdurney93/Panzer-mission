// Local +Z is the house front and the bridge's longitudinal axis.
// Build each kit once per map, then instance it at every selected site.
export function structures(v, { Parts, merge, texture, instances, shade }) {
  const { lots, crossings } = v.landscape;
  const materials = new Map(),
    stains = texture(v, "bark_willow_diff", true);
  function material(map, normal) {
    if (!materials.has(map)) {
      const m = v.material({
        vertexColors: true,
        roughness: 0.87,
        ...(map ? { map: texture(v, map) } : {}),
        ...(normal ? { normalMap: texture(v, normal, true) } : {}),
      });
      m.normalScale.set(0.55, 0.55);
      m.onBeforeCompile = (shader) => {
        shader.uniforms.stains = { value: stains };
        shader.vertexShader =
          "varying vec3 wallPos;\n" +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nwallPos=position;",
          );
        shader.fragmentShader =
          "varying vec3 wallPos;uniform sampler2D stains;\n" +
          shader.fragmentShader.replace(
            "#include <color_fragment>",
            `
          #include <color_fragment>
          vec2 tc=wallPos.xy+wallPos.z*vec2(.78,.53);
          vec3 grain=texture2D(stains,tc*vec2(3.4,1.92)).rgb;
          float patina=texture2D(stains,tc*.64).r;
          diffuseColor.rgb*=clamp(.14+grain.r*1.45+patina*.81,.46,1.81);
          diffuseColor.rgb*=.66+.46*smoothstep(-.18,.13,wallPos.y+.2*(grain.r-.5));
          diffuseColor.rgb+=grain.g*.042;
        `,
          );
      };
      materials.set(map, m);
    }
    return materials.get(map);
  }
  function put(parts, sites, map, normal, cut = true) {
    if (!sites.length || !parts.geos.length) return;
    instances(
      v,
      merge(parts.geos, false),
      material(map, normal),
      sites,
      true,
      cut,
    );
  }
  const timber = "weathered_brown_planks_diff",
    stone = "old_stone_wall_02_diff";
  if (crossings.length) {
    const wood = new Parts(),
      masonry = new Parts(),
      iron = new Parts();
    const steel = 0x443931,
      rim = 0x625043;
    // Deck planks are above the longitudinal beams. Each board samples a
    // different narrow strip of grain, with small expansion joints.
    for (let j = 0; j < 32; j++) {
      wood.box(
        j % 3 ? 0xe8d5b9 : 0xffecd6,
        0.618,
        0.031,
        0.069,
        0,
        -0.0155,
        (j - 15.5) * 0.07,
      );
      const uv = wood.geos.at(-1).attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setY(k, (uv.getY(k) + (j % 9)) / 9);
    }
    for (const sign of [-1, 1]) {
      masonry.box(0xaca59b, 0.79, 0.34, 0.224, 0, -0.228, sign * 1.014);
      masonry.box(0xdbd2bc, 0.825, 0.052, 0.235, 0, -0.032, sign * 1.014);
      for (const x of [-0.34, 0.34]) {
        masonry.box(0x736c5f, 0.102, 0.48, 0.415, x, -0.235, sign * 1.221);
        for (let k = 0; k < 4; k++)
          masonry.box(
            k % 2 ? 0xb7ab9b : 0xc8b5a2,
            0.115,
            0.029,
            0.105,
            x,
            0.019,
            sign * (1.06 + 0.109 * k),
          );
        for (let k = 0; k < 5; k++)
          masonry.box(
            k % 2 ? 0xb3a694 : 0x9d8f7e,
            0.018,
            0.092,
            0.086,
            x + Math.sign(x) * 0.048,
            -0.039,
            sign * (1.05 + 0.09 * k),
          );
      }
      const x = sign * 0.285;
      iron.box(steel, 0.033, 0.098, 2.02, x, -0.083, 0);
      for (const y of [-0.033, -0.134])
        iron.box(rim, 0.056, 0.009, 2.05, x, y, 0);
      for (let k = -5; k <= 5; k++) {
        const z = k * 0.207;
        iron.box(rim, 0.043, 0.101, 0.018, x, -0.082, z);
        wood.box(
          k % 3 === 0 ? 0xffedd0 : 0xe7d5b8,
          0.024,
          0.162,
          0.023,
          x,
          0.077,
          z,
        );
        wood.box(0xdacbb7, 0.027, 0.005, 0.027, x, 0.158, z);
        for (const y of [0.058, 0.131])
          iron.cyl(
            0x564c41,
            0.004,
            0.004,
            0.032,
            x,
            y,
            z,
            0,
            0,
            Math.PI / 2,
            7,
          );
        iron.box(steel, 0.033, 0.042, 0.038, x, 0.015, z);
        for (const y of [-0.055, -0.111])
          iron.cyl(
            0x938473,
            0.005,
            0.005,
            0.012,
            x + sign * 0.023,
            y,
            z,
            0,
            0,
            Math.PI / 2,
            6,
          );
      }
      for (const y of [0.061, 0.137])
        for (let i = -1; i <= 1; i++) {
          wood.box(
            i ? 0xe8d7c0 : 0xffeed9,
            0.016,
            0.019,
            0.728,
            x - sign * 0.009,
            y,
            0.731 * i,
          );
          const uv = wood.geos.at(-1).attributes.uv;
          for (let t = 0; t < uv.count; t++)
            uv.setY(t, (uv.getY(t) + i + 3) / 9);
        }
    }
    put(masonry, crossings, stone, null, false);
    put(wood, crossings, timber, null, false);
    put(iron, crossings, null, null, false);
  }
  for (const site of lots) shade(site.x, site.z, 0.69, 0.87, 0.036);
  for (let kind = 0; kind < 3; kind++) {
    const sites = lots.filter((a) => a.kind === kind);
    if (!sites.length) continue;
    const barn = kind === 2,
      brick = kind === 1;
    const [w, h, d, rise] = [
      [0.584, 0.274, 0.381, 0.187],
      [0.492, 0.473, 0.37, 0.156],
      [0.583, 0.278, 0.414, 0.236],
    ][kind];
    const wall = new Parts(),
      roof = new Parts(),
      trim = new Parts(),
      base = new Parts();
    const white = brick ? 0xdac5a2 : 0xe0dbca,
      frame = barn ? 0x423023 : 0x50473a;
    base.box(0x938574, w + 0.027, 0.202, d + 0.03, 0, -0.073, 0);
    wall.box(
      brick ? 0xd9c3b4 : barn ? 0x95836b : 0xfff1da,
      w,
      h - 0.02,
      d,
      0,
      h / 2 + 0.01,
      0,
    );
    const run = d / 2 + 0.039,
      slope = Math.atan2(rise, d / 2),
      length = run / Math.cos(slope);
    for (const side of [-1, 1]) {
      const z = side * d * 0.5;
      wall.profile(
        barn ? 0xa08d71 : 0xdcd0bb,
        [
          [-d / 2, 0],
          [d / 2, 0],
          [0, rise],
        ],
        0.014,
        side * (w / 2 - 0.008),
        h,
        0,
      );
      roof.box(
        brick ? 0x888685 : barn ? 0xb49781 : 0xf3d4b3,
        w + 0.058,
        0.016,
        length,
        0,
        h + rise - (run * Math.tan(slope)) / 2,
        (side * run) / 2,
        side * slope,
      );
      trim.box(frame, w + 0.066, 0.017, 0.019, 0, h - 0.036, side * run);
      for (const end of [-1, 1]) {
        trim.box(
          frame,
          0.012,
          0.024,
          length,
          end * (w / 2 + 0.026),
          h + rise - (run * Math.tan(slope)) / 2,
          (side * run) / 2,
          side * slope,
        );
        trim.box(frame, 0.014, h, 0.014, end * (w / 2 - 0.009), h / 2, z);
      }
      const pane = (x, y, rot) => {
        const dx = Math.cos(rot),
          dz = -Math.sin(rot);
        const box = (c, W, H, D, X, Y, Z) =>
          trim.box(
            c,
            W,
            H,
            D,
            x + dx * X - dz * Z,
            y + Y,
            (rot === 0 ? z : 0) + dz * X + dx * Z,
            0,
            rot,
          );
        const out = rot === 0 ? side : Math.sign(x);
        box(frame, 0.1, 0.141, 0.009, 0, 0, out * 0.004);
        box(0x202526, 0.076, 0.117, 0.012, 0, 0, out * 0.005);
        for (const X of [-0.042, 0, 0.042])
          box(white, 0.005, 0.125, 0.008, X, 0, out * 0.011);
        box(white, 0.088, 0.006, 0.009, 0, 0.013, out * 0.011);
        box(0xb6a58c, 0.11, 0.012, 0.026, 0, -0.066, out * 0.011);
        box(0x907e6a, 0.108, 0.011, 0.016, 0, 0.066, out * 0.01);
      };
      if (!barn) {
        for (const level of brick ? [0.13, 0.333] : [0.131]) {
          for (const x of [-w * 0.318, w * 0.318]) pane(x, level, 0);
          if (level > 0.2) pane(0, level, 0);
          pane((side * w) / 2, level, Math.PI / 2);
        }
        for (const x of [-0.17, 0.17])
          if (!brick) {
            trim.box(
              0x49553d,
              0.038,
              0.13,
              0.014,
              x + Math.sign(x) * 0.093,
              0.132,
              z + side * 0.01,
            );
          }
        pane((side * w) / 2, h + 0.056, Math.PI / 2);
      } else {
        for (let j = -10; j <= 10; j++)
          trim.box(0x574130, 0.006, h - 0.025, 0.012, j * 0.028, h / 2, z);
        for (const y of [0.04, h - 0.043])
          trim.box(frame, w, 0.018, 0.017, 0, y, z);
      }
      const door = barn ? 0.248 : 0.103,
        top = barn ? 0.213 : 0.187;
      trim.box(
        frame,
        door + 0.026,
        top + 0.012,
        0.026,
        0,
        top / 2,
        z + side * 0.006,
      );
      for (let j = 0; j < 8; j++)
        trim.box(
          j % 3 ? 0x634937 : 0x564439,
          door / 8 - 0.001,
          top,
          0.016,
          ((j - 3.5) * door) / 8,
          top / 2,
          z + side * 0.017,
        );
      if (barn)
        for (const e of [-1, 1])
          trim.box(
            0x886f54,
            0.014,
            0.215,
            0.016,
            e * 0.064,
            0.109,
            z + side * 0.031,
            0,
            0,
            -e * 0.53,
          );
      else trim.box(0x262f32, 0.066, 0.041, 0.01, 0, 0.145, z + side * 0.022);
      base.box(0xada599, door + 0.038, 0.04, 0.05, 0, 0.012, z + side * 0.039);
    }
    trim.box(0x76503d, w + 0.065, 0.018, 0.029, 0, h + rise + 0.007, 0);
    if (!barn)
      for (const x of brick ? [-0.18, 0.18] : [0.15]) {
        trim.box(0x89533e, 0.047, 0.194, 0.052, x, h + rise - 0.013, -0.042);
        trim.box(0x54433b, 0.059, 0.018, 0.066, x, h + rise + 0.083, -0.042);
      }
    put(base, sites, stone);
    put(
      wall,
      sites,
      barn
        ? timber
        : brick
          ? "medieval_red_brick_diff"
          : "rough_plaster_brick_02_diff",
      kind === 0 ? "rough_plaster_brick_02_nor_gl" : null,
    );
    put(trim, sites);
    put(roof, sites, "clay_roof_tiles_02_diff", "clay_roof_tiles_02_nor_gl");
  }
}
