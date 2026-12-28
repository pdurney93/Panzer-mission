// Figures and equipment share the same mesh builder as the vehicle rigs.
// A surface tag travels in the unused U coordinate when the parts merge.
// Positions remain in joint space, including while a wheel or limb rotates.
export function equipment({ Cylinder, Vector, Box, texture }) {
  const pi = Math.PI,
    sides = [-1, 1];
  const PAINT = 0,
    CANVAS = 1,
    HIDE = 2,
    SKIN = 3,
    IRON = 4;
  function tag(p, first, kind) {
    for (let k = first; k < p.geos.length; k++) {
      const u = p.geos[k].attributes.uv;
      for (let i = 0; i < u.count; i++) u.setX(i, kind * 16);
    }
  }
  function along(p, col, start, end, r0, r1 = r0, n = 7, fold = false) {
    const a = new Vector(...start),
      b = new Vector(...end),
      d = b.clone().sub(a),
      h = d.length();
    const g = new Cylinder(r1, r0, h, n, fold ? 10 : 1, true);
    if (fold) {
      const xyz = g.attributes.position;
      for (let i = 0; i < xyz.count; i++) {
        const x = xyz.getX(i),
          z = xyz.getZ(i),
          u = xyz.getY(i) / h + 0.5;
        const wave = Math.atan2(x, z);
        const bunch = Math.cos(
          32 * u + 1.33 * Math.sin(wave * 2) + 0.65 * Math.cos(wave * 3),
        );
        const f =
          1 +
          0.055 * bunch +
          0.062 * Math.sin(wave * 4 - u * 5) +
          0.11 * Math.sin(u * pi);
        xyz.setXYZ(
          i,
          x * f,
          xyz.getY(i) + 0.002 * Math.cos(wave * 3 + u * 21),
          z * f,
        );
      }
      g.computeVertexNormals();
    }
    g.rotateX(Math.acos(d.y / h));
    g.rotateY(Math.atan2(d.x, d.z));
    a.lerp(b, 0.5);
    p.add(g, col, a.x, a.y, a.z);
  }
  function line(p, color, r, points) {
    for (let i = 1; i < points.length; i++)
      along(p, color, points[i - 1], points[i], r, r, 5);
  }
  // Cross sections describe height, half-width, depth and forward offset.
  function form(p, col, x, y, z, sections, n = 12, wrinkle = 0) {
    const g = new Cylinder(1, 1, 1, n, sections.length - 1, true),
      pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const j = sections.length - 1 - Math.floor(i / (n + 1));
      const [h, w, d, offset = 0] = sections[j];
      const a = ((i % (n + 1)) * 2 * pi) / n;
      const k =
        1 +
        wrinkle *
          (0.055 * Math.sin(a * 5 + j * 0.6) +
            0.06 * Math.sin(1.1 * j + 3 * Math.cos(a * 2)));
      pos.setXYZ(
        i,
        Math.sin(a) * w * k,
        h + 0.002 * wrinkle * Math.cos(a * 3 + j),
        offset + Math.cos(a) * d * k,
      );
    }
    g.computeVertexNormals();
    p.add(g, col, x, y, z);
  }
  function parcel(p, col, x, y, z, w, h, d, r, rot = 0) {
    const g = new Box(w, h, d, 4, 4, 4),
      pos = g.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const a = new Vector().fromBufferAttribute(pos, j);
      const b = a
        .clone()
        .clamp(
          new Vector(r - w / 2, r - h / 2, r - d / 2),
          new Vector(w / 2 - r, h / 2 - r, d / 2 - r),
        );
      const v = a.sub(b).normalize().multiplyScalar(r).add(b);
      pos.setXYZ(j, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    p.add(g, col, x, y, z, rot);
  }
  function face(p, c, x, y, z, axis, crew, variant) {
    const skin = [0xb98765, 0xc79270, 0xab7959, 0xc1906e][variant];
    let begin = p.geos.length;
    form(
      p,
      skin,
      x,
      y,
      z,
      [
        [-0.05, 0.003, 0.002, 0.023],
        [-0.047, 0.014, 0.018, 0.018],
        [-0.038, 0.025, 0.028, 0.012],
        [-0.025, 0.03, 0.036, 0.006],
        [-0.011, 0.034, 0.042, 0.003],
        [0.001, 0.034, 0.04, 0.002],
        [0.014, 0.035, 0.043],
        [0.033, 0.032, 0.036],
        [0.044, 0.006, 0.01],
      ],
      16,
    );
    p.cyl(0x956246, 0.024, 0.027, 0.058, x, y - 0.052, z - 0.021, 0.33);
    form(
      p,
      skin,
      x,
      y,
      z + 0.04,
      [
        [-0.019, 0.002, 0.002, 0.003],
        [-0.016, 0.008, 0.005, 0.006],
        [-0.012, 0.006, 0.007, 0.008],
        [0.008, 0.004, 0.004, 0.001],
      ],
      8,
    );
    for (const s of sides) {
      p.sphere(
        skin,
        0.008,
        x + s * 0.035,
        y - 0.01,
        z - 0.007,
        0.7,
        1.55,
        0.73,
      );
      p.sphere(
        0x8a5940,
        0.005,
        x + s * 0.038,
        y - 0.01,
        z - 0.006,
        0.56,
        1.5,
        0.75,
      );
      p.sphere(0x85533b, 0.0085, x + s * 0.015, y, z + 0.038, 1.11, 0.49, 0.47);
      p.box(
        0xb68662,
        0.013,
        0.0026,
        0.003,
        x + s * 0.015,
        y + 0.0003,
        z + 0.041,
        0,
        s * 0.28,
      );
      p.sphere(
        0x3c2e23,
        0.0023,
        x + s * 0.015,
        y + 0.0006,
        z + 0.043,
        1,
        0.86,
        0.74,
      );
      p.box(
        0x5c3a27,
        0.016,
        0.0023,
        0.005,
        x + s * 0.016,
        y + 0.005,
        z + 0.04,
        0,
        s * 0.37,
        s * 0.045,
      );
      p.sphere(0x392e22, 0.002, x + s * 0.004, y - 0.017, z + 0.049);
    }
    p.box(0x744433, 0.017, 0.0021, 0.003, x, y - 0.027, z + 0.042);
    p.sphere(0x3a2b20, 0.036, x, y - 0.005, z - 0.013, 1, 1.09, 0.89);
    tag(p, begin, SKIN);
    begin = p.geos.length;
    const tin = crew ? 0x645b40 : axis ? 0x54594b : 0x51553a;
    // Raise the brim over the eyes and taper down to protect the neck.
    const shell = p.geos.length;
    // Rolled rim with a deeper flare over the nape on the German helmet.
    form(
      p,
      tin,
      x,
      y,
      z - 0.005,
      [
        [-0.001, 0.051, 0.062],
        [0.003, 0.054, 0.064],
        [0.009, 0.049, 0.058],
        [0.033, 0.046, 0.052],
        [0.049, 0.036, 0.041],
        [0.057, 0.021, 0.027],
        [0.059, 0, 0],
      ],
      18,
    );
    if (axis) p.sphere(tin, 0.049, x, y + 0.009, z - 0.02, 1.036, 0.63, 0.88);
    form(
      p,
      crew ? 0x4d432f : 0x676441,
      x,
      y,
      z - 0.005,
      [
        [0.012, 0.05, 0.058],
        [0.021, 0.049, 0.056],
      ],
      18,
    );
    for (const s of sides) {
      p.box(0x94805e, 0.006, 0.006, 0.008, x + s * 0.049, y + 0.015, z + 0.002);
      line(p, 0x59462c, 0.0033, [
        [x + s * 0.046, y + 0.002, z + 0.002],
        [x + s * 0.032, y - 0.031, z + 0.014],
        [x + s * 0.021, y - 0.049, z + 0.022],
        [x, y - 0.051, z + 0.021],
      ]);
      if (crew) {
        p.cyl(
          0x322d23,
          0.022,
          0.023,
          0.018,
          x + s * 0.042,
          y - 0.012,
          z - 0.011,
          0,
          0,
          pi / 2,
          12,
        );
        p.cyl(
          0x655d47,
          0.015,
          0.015,
          0.02,
          x + s * 0.043,
          y - 0.012,
          z - 0.011,
          0,
          0,
          pi / 2,
          12,
        );
        line(p, 0x2a261d, 0.0025, [
          [x + s * 0.054, y - 0.013, z - 0.011],
          [x + s * 0.042, y - 0.044, z - 0.05],
          [x + s * 0.034, y - 0.079, z - 0.066],
        ]);
      }
    }
    // Cloth strips and foliage tucked into the helmet band.
    if (!crew && (variant===1 || variant===3)) {
      for (let j=0;j<12;j++) {
        const angle=j*2.4+variant;
        const r=.045+.004*Math.sin(11*j);
        p.box([0x454932,0x74704a,0x595836,0x464132][j%4],
          .009,.021+.018*Math.sin(2*j)**2,.004,
          x+r*Math.sin(angle),y+.036+.007*Math.cos(j),z-.005+1.15*r*Math.cos(angle),
          -.21,angle,.48*Math.cos(2*j));
      }
    }
    for (const g of p.geos.slice(shell, shell + (axis ? 3 : 2))) {
      const xyz = g.attributes.position;
      for (let i = 0; i < xyz.count; i++) {
        const f = (xyz.getZ(i) - z + 0.006) / 0.064;
        xyz.setY(
          i,
          xyz.getY(i) +
            (0.007 + 0.011 * f) * Math.max(0.24, 1 - (xyz.getY(i) - y) * 11),
        );
      }
      g.computeVertexNormals();
    }
    tag(p, begin, PAINT);
  }
  function arm(p, cloth, shoulder, elbow, hand, side) {
    const sleeve = p.geos.length;
    p.sphere(cloth, 0.034, ...shoulder, 0.97, 1.05, 1.08);
    along(p, cloth, shoulder, elbow, 0.034, 0.026, 10, true);
    p.sphere(cloth, 0.027, ...elbow, 1.06, 1.03, 1.09);
    const wrist = hand.map((v, i) => v * 0.82 + elbow[i] * 0.18);
    along(p, cloth, elbow, wrist, 0.027, 0.02, 10, true);
    along(p, 0x64583f, wrist, hand, 0.021, 0.016, 9);
    tag(p, sleeve, CANVAS);
    const start = p.geos.length;
    p.sphere(0xb88561, 0.016, ...hand, 1, 1.13, 1.33);
    for (let j = 0; j < 4; j++) {
      const [x, y, z] = hand;
      p.sphere(
        0xc59574,
        0.0049,
        x - side * 0.011,
        y + 0.013,
        z - 0.012 + j * 0.008,
        0.85,
        1.99,
        0.89,
      );
    }
    p.sphere(
      0xc0916b,
      0.006,
      hand[0] + side * 0.011,
      hand[1] + 0.013,
      hand[2],
      1,
      1.8,
      1.45,
    );
    tag(p, start, SKIN);
  }
  function crew(p, c, x, y, z, axis) {
    const cloth = axis ? 0x514e43 : 0x867655;
    const begin = p.geos.length;
    form(
      p,
      cloth,
      x,
      y,
      z,
      [
        [0, 0.065, 0.056],
        [0.027, 0.067, 0.06],
        [0.034, 0.074, 0.061],
        [0.05, 0.067, 0.059],
        [0.089, 0.085, 0.063, 0.004],
        [0.116, 0.083, 0.056, 0.012],
        [0.134, 0.068, 0.041, 0.017],
        [0.136, 0.033, 0.029, 0.023],
      ],
      14,
      1,
    );
    p.cyl(0x645641, 0.045, 0.05, 0.023, x, y + 0.131, z + 0.017, 0.28);
    for (const s of sides) {
      arm(
        p,
        cloth,
        [x + s * 0.074, y + 0.102, z + 0.005],
        [x + s * 0.102, y + 0.044, z + 0.043],
        [x + s * 0.063, y + 0.037, z + 0.113],
        s,
      );
      line(p, 0x594733, 0.005, [
        [x + s * 0.043, y + 0.034, z - 0.047],
        [x + s * 0.045, y + 0.085, z - 0.052],
        [x + s * 0.049, y + 0.135, z + 0.002],
        [x + s * 0.047, y + 0.107, z + 0.066],
      ]);
    }
    p.box(0x594732, 0.128, 0.013, 0.009, x, y + 0.045, z - 0.049);
    tag(p, begin, CANVAS);
    face(p, c, x, y + 0.175, z + 0.041, axis, true, 1);
  }
  function gunner(p, c, axis) {
    // One knee down, the other drawn up beside the breech.
    for (const side of sides) {
      const x = 0.046 * side,
        hip = [x, 0.132, 0],
        knee = [x * 1.38, side < 0 ? 0.026 : 0.121, 0.104];
      const ankle = [x * 1.41, 0.022, side < 0 ? -0.043 : 0.072];
      along(p, c.cloth, hip, knee, 0.04, 0.032, 11, true);
      along(p, c.cloth, knee, ankle, 0.032, 0.021, 10, true);
      p.sphere(
        c.rubber,
        0.025,
        ankle[0],
        0.015,
        ankle[2] + 0.015,
        1,
        0.73,
        1.7,
      );
    }
    crew(p, c, 0, 0.115, 0, axis);
  }
  function leg(p, c, side, i, lower, shoe) {
    const stride = side * (i % 2 ? 0.053 : -0.058);
    const knee = [0.014 * side, -0.139, stride * 0.5 + 0.036],
      ankle = [0.021 * side, -0.261, stride];
    along(p, 0x5d573c, [0, 0.004, 0], knee, 0.037, 0.031, 10, true);
    p.sphere(0x5b583e, 0.032, ...knee, 1, 1.07, 1.1);
    tag(p, 0, CANVAS);
    p = lower;
    along(p, 0x5d573c, knee, ankle, 0.032, 0.023, 9, true);
    const top = knee.map((x, i) => x * 0.48 + ankle[i] * 0.52);
    along(p, 0x736247, top, ankle, 0.031, 0.025, 10);
    for (let j = 0; j < 2; j++) {
      const a = top.map(
        (x, i) => x * (0.86 - 0.48 * j) + ankle[i] * (0.14 + 0.48 * j),
      );
      along(
        p,
        0x4c4231,
        a,
        [a[0], a[1] - 0.007, a[2] - 0.003],
        0.03 - j * 0.003,
      );
      p.box(
        0x938460,
        0.008,
        0.008,
        0.013,
        a[0] + side * (0.03 - j * 0.003),
        a[1] - 0.004,
        a[2],
      );
    }
    tag(p, 0, CANVAS);
    p = shoe;
    parcel(
      p,
      0x433329,
      ankle[0],
      -0.276,
      stride + 0.016,
      0.054,
      0.039,
      0.096,
      0.014,
    );
    p.box(0x27231d, 0.054, 0.011, 0.096, ankle[0], -0.294, stride + 0.016);
    p.box(0x352d23, 0.051, 0.009, 0.037, ankle[0], -0.297, stride - 0.014);
    for (let j = 0; j < 4; j++)
      p.box(
        0x72583c,
        0.026,
        0.004,
        0.005,
        ankle[0],
        -0.253 - 0.002 * j,
        stride + 0.014 + 0.007 * j,
      );
    tag(p, 0, HIDE);
    return { knee, ankle };
  }
  function infantry(p, c, axis, i, head, right, left, role) {
    const fabric = axis
        ? [0x646d62, 0x595f51, 0x626657, 0x697062]
        : [0x887655, 0x786849, 0x827455, 0x706047],
      cloth = fabric[i%4],
      web = axis ? 0x483a29 : 0x998354;
    form(
      p,
      cloth,
      0,
      0,
      0,
      [
        [-0.024, 0.089, 0.071],
        [-0.012, 0.089, 0.068],
        [0.022, 0.08, 0.063],
        [0.044, 0.075, 0.063, 0.003],
        [0.061, 0.073, 0.055, 0.004],
        [0.077, 0.081, 0.063, 0.009],
        [0.095, 0.075, 0.062, 0.01],
        [0.128, 0.083, 0.062, 0.015],
        [0.156, 0.09, 0.064, 0.022],
        [0.184, 0.088, 0.063, 0.03],
        [0.206, 0.078, 0.052, 0.033],
        [0.217, 0.039, 0.033, 0.037],
      ],
      14,
      1,
    );
    form(
      p,
      web,
      0,
      0,
      0.006,
      [
        [0.043, 0.081, 0.067],
        [0.069, 0.08, 0.065],
      ],
      16,
    );
    p.cyl(0x594c38, 0.041, 0.047, 0.025, 0, 0.212, 0.039, 0.3);
    for (const s of sides) {
      p.box(
        web,
        0.021,
        0.148,
        0.012,
        s * 0.051,
        0.145,
        0.074,
        -0.15,
        0,
        -s * 0.09,
      );
      p.box(web, 0.021, 0.024, 0.109, s * 0.045, 0.207, 0.032, 0.08);
      p.box(0x4a4031, 0.029, 0.024, 0.014, s * 0.05, 0.142, 0.082, -0.14);
      p.box(0xb1a077, 0.021, 0.012, 0.016, s * 0.05, 0.142, 0.083, -0.14);
      parcel(p, 0x615639, s * 0.045, 0.065, 0.074, 0.052, 0.055, 0.039, 0.009);
      p.box(web, 0.051, 0.022, 0.009, s * 0.045, 0.079, 0.095);
      p.box(0x463b2d, 0.008, 0.015, 0.005, s * 0.045, 0.067, 0.101);
      p.box(0xa89876, 0.005, 0.006, 0.006, s * 0.045, 0.069, 0.103);
      p.box(0x514b34, 0.015, 0.118, 0.016, s * 0.036, 0.13, -0.113, 0.11);
    }
    // Haversack, folded flap, blanket with binding straps, canteen and tool.
    parcel(
      p,
      axis ? 0x4a4d3c : 0x716343,
      0,
      0.13,
      -0.075,
      0.143,
      0.135,
      0.084,
      0.017,
      0.12,
    );
    parcel(
      p,
      axis ? 0x616452 : 0x8c7951,
      0,
      0.161,
      -0.11,
      0.143,
      0.058,
      0.027,
      0.009,
      0.18,
    );
    p.cyl(0x756749, 0.033, 0.03, 0.16, 0, 0.203, -0.075, 0, 0, pi / 2, 12);
    for (const s of sides) {
      p.box(web, 0.015, 0.125, 0.011, s * 0.042, 0.13, -0.125, 0.12);
      p.cyl(
        0x433728,
        0.034,
        0.034,
        0.013,
        s * 0.042,
        0.203,
        -0.075,
        0,
        0,
        pi / 2,
        12,
      );
      p.box(0xa18c62, 0.019, 0.011, 0.012, s * 0.042, 0.122, -0.129);
      p.box(0x584832, 0.011, 0.006, 0.014, s * 0.042, 0.122, -0.129);
    }
    p.sphere(0x626148, 0.034, 0.081, 0.037, -0.039, 0.9, 1.21, 1);
    p.cyl(0x403d31, 0.012, 0.013, 0.015, 0.081, 0.078, -0.039);
    p.box(web, 0.014, 0.069, 0.017, 0.08, 0.036, -0.067);
    along(p, 0x6b492f, [-0.07, 0.019, -0.107], [-0.064, 0.162, -0.115], 0.008);
    parcel(p, 0x494732, -0.067, 0.055, -0.111, 0.058, 0.067, 0.024, 0.008);
    // Load-bearing gear follows the saved roster, independent of uniform colour.
    if (role === "leader") {
      for (const sign of sides) {
        p.cyl(0x34342c,0.012,0.015,0.047,sign*0.014,0.116,0.093,0.16);
        along(p,0x413928,[sign*0.045,0.21,0.078],[sign*0.015,0.13,0.094],0.002);
      }
    } else if (role === "medic" || role === "bearer") {
      parcel(p,0x827352,-0.092,0.067,0.012,0.048,0.083,0.106,0.009);
      p.box(0xa79465,0.052,0.019,0.11,-0.092,0.098,0.012);
      along(p,0x746344,[0.054,0.198,0.093],[-0.09,0.08,0.064],0.006);
    } else if (role === "assistant" || role === "gunner") {
      parcel(p,0x54553b,-0.09,0.055,0.01,0.045,0.076,0.107,0.005);
      for (const z of [-0.024,0.044])
        p.box(0x363a2b,0.047,0.08,0.009,-0.09,0.055,z);
    }
    if (role === "radio") {
      parcel(p,0x4b503a,0,0.143,-0.143,0.124,0.159,0.048,0.008);
      p.cyl(0x242620,0.01,0.01,0.014,0.038,0.229,-0.141);
      along(
        p,
        0x393c33,
        [-0.046, 0.218, -0.141],
        [-0.052, 0.492, -0.153],
        0.003,
        0.0015,
      );
    }
    tag(p, 0, CANVAS);
    arm(
      right,
      cloth,
      [0.078, 0.179, 0.032],
      [0.123, 0.116 + i * 0.006, 0.094],
      [0.055, 0.179, 0.143],
      1,
    );
    arm(
      left,
      cloth,
      [-0.075, 0.181, 0.034],
      [-0.066, 0.119, 0.167],
      [0.033, 0.18, 0.255],
      -1,
    );
    face(head, c, 0.016, 0.251 + 0.003 * i, 0.086, axis, false, i%4);
  }
  function rifle(p, c, axis) {
    p.profile(
      0x654127,
      [
        [-0.139, -0.032],
        [-0.138, 0.018],
        [-0.058, 0.01],
        [-0.024, 0.019],
        [0.18, 0.014],
        [0.177, -0.007],
        [0.015, -0.009],
        [-0.034, -0.003],
      ],
      0.023,
    );
    p.box(0x272720, 0.025, 0.049, 0.005, 0, -0.006, -0.138);
    p.cyl(0x2c2e2a, 0.006, 0.007, 0.297, 0, 0.014, 0.144, pi / 2);
    p.box(0x34332b, 0.022, 0.018, 0.106, 0, 0.017, 0.007);
    p.box(0x4b321f, 0.021, 0.016, 0.113, 0, 0.012, 0.12);
    p.box(0x2a2924, 0.019, 0.027, 0.036, 0, -0.012, 0.014);
    for (const z of [0.06, 0.153, 0.173, 0.272])
      p.box(0x252620, 0.022, 0.029, 0.007, 0, 0.009, z);
    p.box(0x2e2f27, 0.006, 0.015, 0.005, 0, 0.028, 0.274);
    p.box(0x292921, 0.022, 0.009, 0.014, 0, 0.028, -0.024);
    p.cyl(0x49473e, 0.006, 0.005, 0.023, 0.014, 0.015, -0.012, 0, 0, pi / 2);
    p.sphere(0x21231e, 0.006, 0.027, 0.014, -0.012);
    line(p, 0x5d4630, 0.0035, [
      [0, -0.025, -0.12],
      [0, -0.051, -0.01],
      [0, -0.053, 0.096],
      [0, -0.007, 0.164],
    ]);
    tag(p, 0, HIDE);
  }
  // Rear decks, exhausts and tools use the dimensions of the vehicle kit.
  // The externally carried loads stay with the suspension as it pitches.
  function fit(p, c, t) {
    const L = t.trackLength,
      W = t.hullWidth * 0.5,
      deck = t.hullBaseY + t.hullProfile[4][1],
      rear = t.hullProfile[0][0];
    const sherman = L === 1.2,
      panzer = L === 1.22 && t.trackHeight === 0.34;
    if (!sherman && !panzer && L !== 1.4) return;
    const x = W - 0.054,
      y = deck,
      z = rear - 0.015;
    if (sherman || panzer) {
      // Louvered exhaust deflector, bumper, rear plate and hinge stops.
      p.box(c.hull, W * 1.97, 0.161, 0.038, 0, y - 0.161, z + 0.012);
      p.box(c.trim, 0.47, 0.142, 0.036, 0, y - 0.182, z - 0.024);
      p.box(0x28251f, 0.41, 0.116, 0.048, 0, y - 0.19, z - 0.028);
      for (let j = 0; j < 6; j++)
        p.box(
          0x655844,
          0.411,
          0.01,
          0.058,
          0,
          y - 0.139 - 0.019 * j,
          z - 0.062,
          0.49,
        );
      p.box(c.hull, 0.453, 0.02, 0.121, 0, y - 0.106, z - 0.054, -0.12);
      for (const s of sides) {
        p.box(c.trim, 0.018, 0.139, 0.099, s * 0.217, y - 0.175, z - 0.04);
        for (const Y of [-0.12, -0.222])
          p.cyl(
            c.hub,
            0.009,
            0.009,
            0.019,
            s * 0.211,
            y + Y,
            z - 0.094,
            pi / 2,
            0,
            0,
            6,
          );
        p.box(c.trim, 0.035, 0.06, 0.054, s * 0.285, 0.215, z - 0.013);
        p.cyl(
          c.steel,
          0.016,
          0.016,
          0.063,
          s * 0.285,
          0.215,
          z - 0.043,
          0,
          0,
          pi / 2,
          10,
        );
        for (let j = 0; j < 5; j++)
          p.cyl(
            c.hub,
            0.008,
            0.008,
            0.014,
            s * (0.04 + j * 0.072),
            y - 0.093,
            z - 0.014,
            pi / 2,
            0,
            0,
            6,
          );
        p.cyl(
          c.trim,
          0.013,
          0.013,
          0.087,
          s * 0.253,
          y - 0.049,
          z + 0.01,
          0,
          0,
          pi / 2,
        );
        p.box(c.trim, 0.061, 0.086, 0.027, s * x, y - 0.077, z);
        for (let j = 0; j < 2; j++) {
          p.cyl(
            0x282418,
            0.021,
            0.022,
            0.023,
            s * x,
            y - 0.058 - j * 0.034,
            z - 0.013,
            pi / 2,
          );
          p.cyl(
            j ? 0x9c6934 : 0x912b1d,
            0.014,
            0.014,
            0.026,
            s * x,
            y - 0.058 - j * 0.034,
            z - 0.015,
            pi / 2,
          );
        }
        line(p, c.trim, 0.005, [
          [s * (x - 0.033), y - 0.114, z],
          [s * (x - 0.033), y - 0.024, z - 0.025],
          [s * (x + 0.031), y - 0.024, z - 0.025],
          [s * (x + 0.031), y - 0.11, z],
        ]);
        // Cast ribs and flanged mudguards.
        p.box(
          c.hull,
          0.201,
          0.016,
          0.139,
          s * t.trackX,
          t.trackHeight - 0.009,
          -L * 0.499,
          -0.52,
        );
        for (let j = 0; j < 5; j++) {
          const Z = -0.488 + 0.23 * j;
          p.box(
            c.trim,
            0.015,
            0.062,
            0.012,
            s * (t.trackX + 0.11),
            t.trackHeight + 0.033,
            Z,
            0,
            0,
            s * 0.18,
          );
          p.box(
            c.hub,
            0.021,
            0.012,
            0.028,
            s * (t.trackX + 0.11),
            t.trackHeight + 0.052,
            Z,
          );
          p.cyl(
            c.trim,
            0.006,
            0.006,
            0.14,
            s * (W + 0.015),
            y - 0.018,
            Z,
            0,
            0,
            pi / 2,
            6,
          );
        }
        if (panzer)
          for (let j = 0; j < 3; j++) {
            p.box(
              c.trim,
              0.023,
              0.021,
              0.307,
              s * 0.545,
              0.478,
              0.38 * (j - 1),
            );
            for (let k of [-1, 1])
              p.cyl(
                c.hub,
                0.01,
                0.01,
                0.028,
                s * 0.55,
                0.446,
                0.38 * (j - 1) + k * 0.107,
                0,
                0,
                pi / 2,
                6,
              );
          }
      }
      if (panzer) {
        p.cyl(
          0x564234,
          0.063,
          0.061,
          0.396,
          0,
          0.277,
          z - 0.108,
          0,
          0,
          pi / 2,
          16,
        );
        for (let s of sides)
          p.cyl(
            c.trim,
            0.067,
            0.067,
            0.019,
            s * 0.139,
            0.277,
            z - 0.108,
            0,
            0,
            pi / 2,
            16,
          );
        along(
          p,
          0x342b20,
          [0.142, 0.277, z - 0.13],
          [0.142, 0.305, z - 0.204],
          0.018,
        );
      }
    }
    for (const side of sides) {
      const X = side * (W + 0.008),
        Y = y - 0.081;
      const chain = [];
      for (let j = 0; j < 12; j++)
        chain.push([
          X + side * 0.012,
          Y + 0.054 * (j / 5.5 - 1) ** 2,
          -0.5 + j * 0.086,
        ]);
      line(p, 0x83745a, 0.007, chain);
      for (let k of [0, 5, 11]) p.box(c.trim, 0.035, 0.043, 0.018, ...chain[k]);
      along(p, 0x806341, [X, Y + 0.042, 0.27], [X, Y + 0.042, 0.02], 0.011);
      p.box(0x483d30, 0.02, 0.051, 0.067, X, Y + 0.042, 0.26);
    }
    // Tied roll, seam, web straps, buckle tongues and slatted ammunition case.
    const roll = p.geos.length;
    along(
      p,
      panzer ? 0x726245 : 0x726b4b,
      [-0.266, y + 0.06, -0.548],
      [0.147, y + 0.06, -0.548],
      0.057,
      0.051,
      14,
      true,
    );
    for (let s of sides) {
      const X = s < 0 ? -0.267 : 0.148;
      p.sphere(0x695e40, 0.052, X, y + 0.06, -0.548, 0.29, 1, 1);
      p.cyl(
        0x4a3f2f,
        0.033,
        0.033,
        0.005,
        X + s * 0.013,
        y + 0.06,
        -0.548,
        0,
        0,
        pi / 2,
        12,
      );
      p.cyl(
        0x827556,
        0.023,
        0.023,
        0.008,
        X + s * 0.014,
        y + 0.06,
        -0.548,
        0,
        0,
        pi / 2,
        12,
      );
    }
    for (let X of [-0.198, 0.078]) {
      p.cyl(
        0x42362a,
        0.064,
        0.064,
        0.019,
        X,
        y + 0.06,
        -0.548,
        0,
        0,
        pi / 2,
        14,
      );
      p.box(0x9c8668, 0.026, 0.019, 0.009, X, y + 0.063, -0.611);
      p.box(0x423a2a, 0.017, 0.011, 0.01, X, y + 0.063, -0.612);
    }
    tag(p, roll, CANVAS);
    const crate = p.geos.length;
    const q = 0.272;
    p.box(0x775438, 0.177, 0.102, 0.122, q, y + 0.049, -0.54);
    for (const s of sides) {
      for (let k = 0; k < 3; k++)
        p.box(
          k === 1 ? 0x997551 : 0x936f48,
          0.178,
          0.013,
          0.04,
          q,
          y + 0.104,
          -0.54 + k * 0.041,
        );
      p.box(0x544938, 0.012, 0.125, 0.13, q + s * 0.062, y + 0.052, -0.54);
      p.box(0x403831, 0.015, 0.016, 0.014, q + s * 0.062, y + 0.067, -0.611);
    }
    tag(p, crate, HIDE);
  }
  function weatherSteel(v, mat, uniform) {
    const paint = texture(v, "rusty_metal_05_diff", true),
      grit = texture(v, "forest_leaves_04_diff", true);
    function finish(m) {
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, {
          coat: { value: paint },
          grime: { value: grit },
        });
        const fields =
          "varying vec3 localP,localN;varying float surfaceKind;\n";
        shader.vertexShader =
          fields +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `
         #include <begin_vertex>
         localP=position;localN=normal;surfaceKind=floor(uv.x/16.+.5);
       `,
          );
        shader.fragmentShader =
          fields +
          "uniform sampler2D coat,grime;\n" +
          shader.fragmentShader
            .replace(
              "#include <color_fragment>",
              `
         #include <color_fragment>
         vec3 N=abs(localN);
         vec3 P=localP;
         // Object space mapping keeps the dirt in place through suspension,
         // turret traversal, walking and replay seeks.
         vec2 uvw=P.xy+P.z*vec2(.68,.71)+vec2(.138,.27);
         vec2 sheet=N.y>max(N.x,N.z)?P.xz:(N.x>N.z?P.zy:P.xy);
         vec3 steel=texture2D(coat,sheet*.59).rgb;
         vec3 oxide=texture2D(grime,uvw*.77).rgb;
         float dust=texture2D(grime,sheet*2.82).r;
         float pepper=texture2D(coat,uvw*3.9).r;
         float fabric=1.-step(.4,abs(surfaceKind-1.));
         float skin=1.-step(.4,abs(surfaceKind-3.));
         float hide=1.-step(.4,abs(surfaceKind-2.));
         float paint=1.-min(1.,fabric+skin+hide);
         float wet=clamp((.33-P.y)*2.65+2.68*(oxide.r-.5)+1.95*(dust-.5),0.,.95);
         float scuff=smoothstep(.49,.61,steel.r+pepper*.23-.09+(.5-dust)*.18);
         vec3 base=diffuseColor.rgb;
         if(surfaceKind==5.){
           vec2 q=P.zy+P.x*vec2(.52,.16);
           float band=sin(q.x*28.+1.67*sin(q.y*17.+q.x*7.)+oxide.r*.72);
           base=mix(base*.78,vec3(.076,.092,.041),smoothstep(.38,.69,band));
           base=mix(base,vec3(.149,.07,.032),smoothstep(.62,.96,-band));
         }
         float l=dot(base,vec3(.32,.54,.14));
         vec3 plate=mix(base,vec3(l),.23)*vec3(.92,.99,.91);
         plate*=clamp(1.+(steel.r-.39)*1.23+(oxide.r-.51)*.72+(dust-.51)*.83,.46,1.56);
         plate=mix(plate,vec3(.17,.114,.063)*(.49+dust),.17*smoothstep(.43,.61,oxide.r)*(.6+localN.y*.33));
         plate=mix(plate,vec3(.058,.037,.02)*(.21+dust*1.6),wet*.77);
         plate=mix(plate,vec3(.32,.29,.23),scuff*.29);
         vec3 textile=base*clamp(.97+1.21*(dust-.5)+1.01*(oxide.r-.51)+.54*(pepper-.39),.53,1.55);
         textile=mix(textile,vec3(.085,.052,.025),.18*wet);
         vec3 flesh=base*vec3(.91,.84,.77)*clamp(.67+.46*dust+.22*oxide.g,.51,1.1);
         flesh*=mix(.66,1.,smoothstep(-.5,.05,localN.y));
         if(surfaceKind==1.) {
           float seams=pow(1.-abs(localN.y),3.);
           textile*=.86+.29*max(localN.y,0.)+.14*seams*pepper;
           textile=mix(textile,vec3(.145,.105,.067),wet*.22);
         }
         diffuseColor.rgb=mix(mix(textile,flesh,skin),plate,paint);
       `,
            )
            .replace(
              "#include <roughnessmap_fragment>",
              `
         #include <roughnessmap_fragment>
         roughnessFactor=clamp(mix(.94-.25*hide-.29*skin,.69+.13*wet-.37*scuff+.13*(dust-.51),paint),.31,1.);
       `,
            )
            .replace(
              "#include <metalnessmap_fragment>",
              `
         #include <metalnessmap_fragment>
         metalnessFactor=paint*(.18+.55*scuff)*(1.-.8*wet);
       `,
            )
            .replace(
              "#include <normal_fragment_maps>",
              `
         vec3 dPdx=dFdx(-vViewPosition),dPdy=dFdy(-vViewPosition);
         vec3 R1=cross(dPdy,normal),R2=cross(normal,dPdx);
         float det=dot(dPdx,R1);
         float height=(.47*dust+.29*steel.r+.24*pepper)*(.00019+.00088*paint)*(1.-.74*skin);
         vec3 grad=sign(det)*(dFdx(height)*R1+dFdy(height)*R2);
         normal=normalize(normal-clamp(grad/max(abs(det),1.e-12),vec3(-.46),vec3(.46)));
       `,
            )
            .replace(
              "#include <emissivemap_fragment>",
              `
         #include <emissivemap_fragment>
         totalEmissiveRadiance+=diffuseColor.rgb*(.061*skin+.045*fabric);
       `,
            );
      };
    }
    finish(mat);
    finish(uniform);
    return { paint, grit };
  }
  return { crew, gunner, leg, infantry, rifle, fit, weatherSteel };
}

// Late M10 open fighting compartment. The rear counterweights rotate with
// the turret. Deck tools and the spare shoes remain fixed to the hull.
export function wolverineTurret(parts, c) {
  const steel = 0x585442, shadow = 0x26251f;
  // Sloped M10 mantlet, trunnion covers and a recessed gunner's optic.
  parts.profile(c.turret, [[.19,.012],[.294,.036],[.257,.214],[.173,.237]],.374);
  for (const side of [-1,1]) {
    parts.cyl(steel,.061,.065,.035,side*.187,.118,.21,0,0,Math.PI/2,16);
    parts.cyl(c.hub,.026,.027,.042,side*.187,.118,.21,0,0,Math.PI/2,8);
    for (let j=0;j<4;j++)
      parts.cyl(c.hub,.007,.007,.014,side*.154,.055+j*.042,.294-j*.009,Math.PI/2,0,0,6);
  }
  parts.box(shadow,.06,.037,.019,-.108,.169,.269,-.21);
  parts.box(steel,.076,.011,.045,-.108,.194,.269,-.21);
  parts.box(shadow, .46, .02, .34, 0, .035, -.05);
  for (const side of [-1, 1]) {
    const x = side * .186;
    parts.profile(c.turret, [
      [-.466, .128], [-.442, .059], [-.29, .048],
      [-.264, .243], [-.428, .207],
    ], .181, x);
    parts.box(steel, .175, .014, .15, x, .227, -.35, -.21);
    for (const z of [-.39, -.313])
      parts.cyl(c.trim, .009, .009, .014, x + side * .09, .143, z, 0, 0, Math.PI/2, 6);
    // Tapered attachment bosses for add-on armour, hex fasteners and
    // the welded lower seam follow the two angles of the cheek plate.
    for (const [y,z] of [[.058,-.215],[.206,-.18],[.074,.117],[.21,.128]]) {
      const face = side*(.311-(z+.04)*.224+(y-.13)*.06);
      parts.cyl(0x49483a,.013,.021,.018,face,y,z,0,-side*.22,-side*Math.PI/2,12);
      parts.cyl(0x807960,.008,.009,.009,face+side*.012,y,z,0,-side*.22,-side*Math.PI/2,6);
    }
    parts.box(steel,.011,.012,.431,side*.305,.031,-.04,0,-side*.22);
    // Two grab handles with round stock and welded ends.
    for (const z of [-.212,.046]) {
      const xh = side*(.33-(z+.04)*.224);
      for (const end of [-1,1])
        parts.cyl(steel,.004,.004,.042,xh-side*end*.008,.232,z+end*.035,0,0,Math.PI/2,9);
      parts.cyl(0x85816c,.004,.004,.077,xh+side*.02,.232,z,Math.PI/2,0,side*.22,9);
    }
    // Seats, stowed rounds, rim reinforcement and lifting eyes.
    parts.cyl(0x493721, .062, .059, .024, x, .106, -.12);
    parts.cyl(steel, .012, .012, .08, x, .068, -.12);
    for (let j = 0; j < 4; j++)
      parts.cyl(0x806331, .014, .017, .121, side * (.088 + j * .034), .115, -.22);
    for (const z of [-.19, .09]) {
      const edge = side * (.276 - (z + .04) * .22);
      parts.box(c.trim, .017, .042, .013, edge, .282, z);
      parts.box(c.trim, .017, .042, .013, edge, .282, z + .04);
      parts.box(steel, .017, .01, .05, edge, .304, z + .02);
    }
    parts.box(c.turret, .106, .17, .066, .095*side, .123, .247, -.2);
    parts.cyl(steel, .024, .029, .014, .095*side, .123, .287, Math.PI/2);
  }
  // Rear pintle, yoke, receiver, perforated jacket, spade grips and
  // ammunition box. Everything slews with the open fighting compartment.
  const blued = 0x373832;
  parts.cyl(steel,.016,.026,.119,0,.297,-.264,0,0,0,14);
  parts.cyl(blued,.025,.025,.014,0,.348,-.264);
  parts.box(blued,.041,.046,.148,0,.385,-.252);
  parts.box(0x58584b,.045,.009,.135,0,.410,-.251);
  parts.cyl(blued,.011,.013,.097,0,.387,-.135,Math.PI/2,0,0,14);
  for (let j=0;j<6;j++)
    parts.cyl(0x191b18,.0039,.0039,.024,0,.388,-.166+j*.013,0,0,Math.PI/2,7);
  parts.cyl(blued,.0058,.008,.193,0,.387,.007,Math.PI/2,0,0,12);
  parts.cyl(steel,.008,.008,.014,0,.387,.103,Math.PI/2);
  parts.box(0x615f3f,.057,.052,.081,-.057,.37,-.231);
  parts.box(0x494933,.062,.008,.084,-.057,.398,-.231);
  parts.box(steel,.081,.011,.009,0,.385,-.328);
  for(const d of [-1,1]) {
    parts.box(steel,.009,.043,.029,d*.024,.359,-.25);
    parts.cyl(0x503523,.006,.006,.041,d*.035,.384,-.331);
  }
  parts.box(c.trim, .131, .135, .098, 0, .11, .212, -.18);
  parts.box(steel, .16, .035, .14, 0, .185, .186, -.18);
}

export function wolverineHull(parts, c) {
  // Spare track links strapped across the glacis.
  for (let j=-3;j<=3;j++) {
    const x=j*.065;
    parts.box(c.track,.062,.018,.102,x,.355,.539,.86);
    parts.box(0x34332c,.053,.02,.026,x,.366,.551,.86);
    parts.cyl(c.hub,.009,.009,.064,x,.323,.581,0,0,Math.PI/2,7);
  }
  for (const side of [-1, 1]) {
    for (let j = 0; j < 7; j++)
      parts.box(0x39372b, .156, .018, .014, side * .123, .512, -.545 + j*.027, .21);
    for (let j = 0; j < 3; j++) {
      const z = -.178 + .206*j;
      parts.box(0x403c31, .024, .072, .09, side*.404, .435, z);
      parts.box(c.trim, .028, .022, .088, side*.419, .447, z);
      parts.cyl(0x857961, .009, .009, .034, side*.427, .428, z, 0, 0, Math.PI/2, 6);
    }
    // Tool brackets and tie-down loops along the raised deck edge.
    for (let j=0; j<5; j++) {
      const z = -.415 + j*.15;
      parts.cyl(c.hub,.0065,.0065,.018,side*.407,.481,z,0,0,Math.PI/2,6);
      parts.box(0x37372d,.009,.014,.04,side*.411,.449,z);
    }
    const rack = side*.344;
    parts.box(0x38352e,.101,.017,.303,rack,.508,-.383);
    // A rolled canvas shelter with folds, two webbing straps and buckles.
    for(let j=0;j<23;j++){
      const bulge=.054+.004*Math.sin(j*.93)+.002*Math.cos(j*2.1);
      parts.cyl(0x817051,bulge,bulge+.001,.013,rack,.554+.004*Math.sin(j*.38),
        -.516+j*.012,Math.PI/2,0,0,18);
    }
    for (const z of [-.462,-.308]) {
      parts.cyl(0x514a35,.06,.06,.014,rack,.554,z,Math.PI/2,0,0,18);
      parts.box(c.hub,.008,.018,.018,side*.402,.555,z);
    }
    // Front crew hatch with offset periscope and protective hood.
    const x = side*.212;
    parts.cyl(c.trim, .092, .096, .025, x, .483, .306, 0, 0, 0, 16);
    parts.box(c.hull, .082, .042, .061, x, .513, .33, -.14);
    parts.box(0x202720, .062, .016, .012, x, .515, .36);
    parts.box(c.trim, .034, .039, .034, x, .498, .232);
  }
}

// Model-local fittings are merged into their parent mesh before fitRig.
// The cradle follows traverse while the barrel keeps its own recoil pivot.
export function gunCradle(parts, c) {
  const x = .116;
  for (const side of [-1, 1]) {
    parts.profile(c.hull, [[-.14,-.08],[.15,-.08],[.15,.09],[.01,.1]],
      .032, side*x);
    parts.cyl(c.trim,.046,.046,.05,side*x,.015,.06,0,0,Math.PI/2,16);
    parts.cyl(c.hub,.018,.019,.058,side*x,.015,.06,0,0,Math.PI/2,8);
    parts.cyl(c.steel,.017,.022,.27,side*.052,.103,.005,Math.PI/2);
  }
  // Elevation handwheel with a recessed hub and offset winding handle.
  parts.cyl(c.steel,.009,.009,.09,-x-.038,.002,-.072,0,0,Math.PI/2);
  for (let i=0;i<12;i++) {
    const angle=i*Math.PI/6;
    parts.box(c.trim,.011,.009,.031,-x-.073,.002+.054*Math.cos(angle),
      -.072+.054*Math.sin(angle),angle);
    if (i%4===0)
      parts.box(c.hub,.008,.054,.007,-x-.073,.002+.027*Math.cos(angle),
        -.072+.027*Math.sin(angle),angle);
  }
  parts.cyl(c.wood,.007,.007,.034,-x-.089,.056,-.072,0,0,Math.PI/2);
  parts.box(0x26251f,.14,.1,.032,0,.016,-.155);
  parts.box(c.steel,.09,.065,.02,0,.012,-.174);
}

export function howitzerHull(parts, c, priest) {
  const sideX=priest ? .38 : .33;
  const deck=priest ? .48 : .44;
  const rear=priest ? -.58 : -.4;
  const top=priest ? .765 : .715;
  for (const side of [-1,1]) {
    const x=side*sideX;
    const lipX=side*(priest?.386:.302);
    parts.box(c.trim,.034,.016,priest ? .54 : .29,lipX,top,priest ? -.233 : -.26);
    // Shell rack behind the breech, with exposed brass cases and tapered noses.
    const rackX=x-side*.082;
    parts.box(c.trim,.094,.11,.255,rackX,deck+.05,rear+.184);
    for(let i=0;i<5;i++) {
      const z=rear+.086+i*.049;
      parts.cyl(0xa4884d,.02,.021,.133,rackX,deck+.092,z);
      parts.cyl(0x454630,.006,.019,.062,rackX,deck+.189,z);
    }
    parts.box(c.steel,.098,.012,.266,rackX,deck+.104,rear+.184);
    // Hinged stowage bins, straps and handles along the outer sponsons.
    parts.box(c.hull,.076,.105,.285,x+side*.058,deck+.09,rear+.204);
    parts.box(c.trim,.084,.014,.295,x+side*.058,deck+.147,rear+.204);
    for(const dz of [-.093,.093]) {
      parts.box(c.steel,.009,.097,.019,x+side*.099,deck+.1,rear+.204+dz);
      parts.box(c.hub,.013,.022,.025,x+side*.103,deck+.123,rear+.204+dz);
    }
    for(let i=0;i<8;i++)
      parts.cyl(c.hub,.006,.006,.016,lipX+side*.008,top-.046,rear+.157+i*(priest?.065:.039),0,0,Math.PI/2,6);
  }
  if (priest) {
    // Raised circular pulpit, rolled rim and a pintle-mounted receiver.
    parts.lathe(c.hull,[[.133,0],[.133,.176],[.121,.176],[.121,0],[.133,0]],.285,.696,.228,24);
    parts.lathe(c.trim,[[.139,0],[.139,.018],[.117,.018],[.117,0],[.139,0]],.285,.861,.228,24);
    parts.cyl(c.steel,.014,.021,.087,.285,.906,.352);
    parts.box(0x292c26,.044,.053,.165,.285,.958,.351);
    parts.box(c.trim,.075,.071,.092,.226,.942,.37);
    parts.cyl(c.steel,.009,.015,.225,.285,.961,.541,Math.PI/2);
    parts.cyl(0x282923,.006,.008,.052,.285,.961,.674,Math.PI/2);
  } else {
    // Sloping driver's hood, armoured slit and transverse engine louvers.
    parts.profile(c.hull,[[.174,0],[.47,0],[.38,.152],[.204,.152]],.211,-.219,.424);
    parts.box(0x1e2524,.134,.027,.022,-.219,.529,.418,-.52);
    parts.box(c.trim,.156,.017,.042,-.219,.551,.405,-.52);
    for(let i=0;i<8;i++)
      parts.box(c.trim,.166,.016,.022,.19,.444,.269+i*.026,-.32);
    parts.cyl(0x554439,.035,.035,.38,0,.31,-.542,0,0,Math.PI/2);
    for(const x of [-.13,.13])
      parts.cyl(c.trim,.039,.039,.018,x,.31,-.542,0,0,Math.PI/2);
  }
}

export function fieldGunShield(parts,c) {
  // Separate lower apron, sight aperture and folding outer plates.
  parts.box(c.hull,.68,.127,.018,0,.124,.257,-.22);
  parts.box(0x252722,.103,.055,.013,-.198,.434,.22);
  parts.box(c.trim,.122,.013,.053,-.198,.47,.23,-.19);
  for(const side of [-1,1]) {
    parts.cyl(c.trim,.014,.014,.29,side*.361,.344,.218,.14);
    for(const y of [.23,.43])
      parts.cyl(c.hub,.019,.019,.049,side*.361,y,.218,.14);
    for(let i=0;i<6;i++)
      parts.cyl(c.hub,.007,.008,.012,side*(.115+.042*i),.496,.216,Math.PI/2,0,0,6);
    parts.profile(c.steel,[[-.9,0],[-.74,.025],[-.78,.092],[-.886,.12]],.139,side*.45);
    parts.cyl(c.wood,.012,.012,.42,side*.331,.109,-.47,Math.PI/2,0,side*.34);
  }
}
