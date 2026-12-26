import { bridgeClear, worldMetre } from "./scale.js";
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
    // Three girder spans. Stations follow the common longitudinal axis.
    const half = 1.12,
      edge = bridgeClear / 2,
      outer = edge + 0.014;
    const board = (2 * half) / 160;
    for (let j = 0; j < 160; j++) {
      wood.box(
        j % 3 ? 0xd5c4ab : 0xedddc9,
        2 * outer,
        0.007,
        board - 0.00035,
        0,
        -0.0035,
        (j + 0.5) * board - half,
      );
      const uv = wood.geos.at(-1).attributes.uv;
      for (let k = 0; k < uv.count; k++)
        uv.setY(k, (uv.getY(k) + (j % 18)) / 18);
    }
    for (const sign of [-1, 1]) {
      const x = sign * (edge + 0.006);
      for (const z of [sign * 0.35, sign * 1.062]) {
        masonry.box(0xb4ad9f, outer * 2 + 0.045, 0.35, 0.078, 0, -0.244, z);
        masonry.box(0xe4daca, outer * 2 + 0.061, 0.018, 0.098, 0, -0.06, z);
        for (const girder of [-0.11, -0.037, 0.037, 0.11])
          iron.box(steel, 0.027, 0.009, 0.041, girder, -0.047, z);
      }
      masonry.box(0xafa79b, 0.034, 0.23, 0.186, x, -0.114, sign * 1.191);
      for (let k = 0; k < 4; k++)
        masonry.box(
          k % 2 ? 0xe2d5c0 : 0xccc0af,
          0.039,
          0.015,
          0.046,
          x,
          0.006,
          sign * (1.12 + 0.047 * k),
        );
      for (const g of [sign * 0.11, sign * 0.037]) {
        iron.box(steel, 0.003, 0.032, 2.17, g, -0.025, 0);
        for (const y of [-0.009, -0.041])
          iron.box(rim, 0.016, 0.004, 2.17, g, y, 0);
        for (let i = -9; i <= 9; i++)
          iron.box(rim, 0.012, 0.032, 0.002, g, -0.025, i * 0.117);
      }
      // Wheel curb, 150 mm posts and two rails, with splice joints.
      wood.box(0x968169, 0.012, 0.01, 2.24, x, 0.005, 0);
      const top = 1.1 * worldMetre;
      for (let k = -10; k <= 10; k++) {
        const z = k * 0.108;
        wood.box(0xe5d4ba, 0.009, top + 0.018, 0.009, x, top / 2 - 0.006, z);
        iron.box(rim, 0.011, 0.021, 0.012, x, -0.001, z);
        for (const y of [0.031, top - 0.004])
          iron.cyl(
            0x534f44,
            0.0014,
            0.0014,
            0.019,
            x,
            y,
            z,
            0,
            0,
            Math.PI / 2,
            6,
          );
      }
      for (const y of [0.031, top - 0.004])
        for (let i = -2; i <= 2; i++) {
          wood.box(
            i % 2 ? 0xe3d3bc : 0xffefd6,
            0.004,
            0.008,
            0.431,
            x + sign * 0.006,
            y,
            i * 0.432,
          );
          const uv = wood.geos.at(-1).attributes.uv;
          for (let k = 0; k < uv.count; k++)
            uv.setY(k, (uv.getY(k) + i + 4) / 13);
        }
    }
    for (let k = -9; k <= 9; k++)
      iron.box(rim, 0.28, 0.026, 0.008, 0, -0.022, k * 0.117);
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
