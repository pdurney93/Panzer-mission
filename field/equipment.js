import { figurePaint } from "./illustration.js";
import { enfield } from "./infantryKit.js";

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
    IRON = 4,
    SMOCK = 6;
  function tag(p, first, kind, end=p.geos.length) {
    for (let k = first; k < end; k++) {
      const u = p.geos[k].attributes.uv;
      for (let i = 0; i < u.count; i++) u.setX(i, kind * 16);
    }
  }
  function shadedRings(p, g, col, n, folds, x=0, y=0, z=0) {
    g.computeVertexNormals();
    const normal=g.attributes.normal;
    for(let i=0;i<normal.count;i+=n+1) {
      const seam=new Vector().fromBufferAttribute(normal,i)
        .add(new Vector().fromBufferAttribute(normal,i+n)).normalize();
      normal.setXYZ(i,seam.x,seam.y,seam.z);
      normal.setXYZ(i+n,seam.x,seam.y,seam.z);
    }
    p.add(g,col,x,y,z);
    const {color}=p.geos.at(-1).attributes;
    const index=g.index.array;
    for(let j=0;j<color.count;j++){
      const shade=folds[index[j]];
      color.setXYZ(j,color.getX(j)*shade,color.getY(j)*shade,color.getZ(j)*shade);
    }
  }
  function along(p, col, start, end, r0, r1 = r0, n = 7, fold = false) {
    const a = new Vector(...start),
      b = new Vector(...end),
      d = b.clone().sub(a),
      h = d.length();
    const g = new Cylinder(r1, r0, h, n, fold ? 10 : 1, true);
    const folds=[];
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
          0.095 * bunch +
          0.062 * Math.sin(wave * 4 - u * 5) +
          0.11 * Math.sin(u * pi);
        folds.push(.81+.19*bunch);
        xyz.setXYZ(
          i,
          x * f,
          xyz.getY(i) + 0.002 * Math.cos(wave * 3 + u * 21),
          z * f,
        );
      }
    }
    g.rotateX(Math.acos(d.y / h));
    g.rotateY(Math.atan2(d.x, d.z));
    a.lerp(b, 0.5);
    if(fold) shadedRings(p,g,col,n,folds,a.x,a.y,a.z);
    else p.add(g, col, a.x, a.y, a.z);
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
    // Move intermediate rows to the seam instead of rounding only the
    // corners of the original box. Analytic normals meet across face splits.
    const g = new Box(w,h,d,4,4,4);
    const {position,normal}=g.attributes;
    const half=new Vector(w/2,h/2,d/2);
    const point=new Vector(), outward=new Vector();
    for(let j=0;j<position.count;j++){
      point.fromBufferAttribute(position,j);
      for(const axis of ["x","y","z"]){
        const sign=Math.sign(point[axis]);
        outward[axis]=Math.abs(point[axis])>half[axis]*.8 ? sign : 0;
        point[axis]=sign*(half[axis]-r);
      }
      outward.normalize();
      point.addScaledVector(outward,r);
      position.setXYZ(j,point.x,point.y,point.z);
      normal.setXYZ(j,outward.x,outward.y,outward.z);
    }
    p.add(g,col,x,y,z,rot);
  }
  function face(p, c, x, y, z, axis, crew, variant, kit) {
    const skin = [0xb98765, 0xc79270, 0xab7959, 0xc1906e][variant];
    let begin = p.geos.length;
    // A single skin surface joins the jaw, cheeks, bridge and brow. Pack
    // more samples around the eyes and lips than at the back of the skull.
    const jaw=[1,.91,1.08,.96][variant];
    const nose=[1,1.12,.91,1.04][variant];
    const profile=[
      [-.050,.002,.003,.024],[-.047,.013*jaw,.016,.022],
      [-.043,.019*jaw,.022,.019],[-.037,.024*jaw,.027,.014],
      [-.033,.027*jaw,.031,.009],[-.029,.028*jaw,.034,.008],
      [-.026,.029*jaw,.035,.007],[-.022,.030,.035,.006],
      [-.018,.031,.036,.005],[-.016,.032,.037,.004],
      [-.013,.033,.038,.004],[-.009,.034,.039,.004],
      [-.005,.035,.039,.003],[0,.035,.039,.002],
      [.004,.035,.040,.002],[.008,.035,.042,.002],
      [.014,.035,.043,0],[.031,.032,.038,0],[.044,.007,.008,0],
    ];
    const segments=32;
    const skull=new Cylinder(1,1,1,segments,profile.length-1,true);
    const pos=skull.attributes.position,shades=[];
    const falloff=t=>Math.exp(-t*t);
    for(let i=0;i<pos.count;i++){
      const [h,w,d,offset]=profile[profile.length-1-Math.floor(i/(segments+1))];
      const u=2*(i%(segments+1))/segments-1;
      const angle=pi*u*(.36+.64*u*u);
      const px=w*Math.sin(angle),side=Math.abs(px),front=Math.max(0,Math.cos(angle));
      const socket=falloff((side-.014)/.008)*falloff(h/.0045);
      const cheek=falloff((side-.018)/.010)*falloff((h+.011)/.007);
      const brow=falloff((side-.013)/.012)*falloff((h-.005)/.003);
      const bridge=falloff(px/.0047)*falloff((h+.007)/.012);
      const tip=falloff(px/.0068)*falloff((h+.014)/.004);
      const wing=falloff((side-.005)/.003)*falloff((h+.016)/.003);
      const relief=.004*cheek-.003*socket+.002*brow+
        nose*(.007*bridge+.006*tip+.004*wing);
      pos.setXYZ(i,px,h,offset+d*Math.cos(angle)+front*relief);
      const beard=Math.min(1,Math.max(0,(-h-.019)*62))*[.22,.11,.32,.16][variant];
      const brim=Math.max(0,Math.min(1,(h+.013)/.025));
      shades.push(1-beard-.31*brim-front*(.27*socket+.17*wing-.08*cheek));
    }
    shadedRings(p,skull,skin,segments,shades,x,y,z);
    p.cyl(0x956246,.024,.027,.058,x,y-.052,z-.021,.33);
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
      // Recess the eye under the lid, following the curve of the cheek.
      const lid=[[.007,.0001,.039],[.013,.0018,.038],[.020,.0002,.034]];
      line(p,0x603f31,.00085,lid.map(([dx,dy,dz])=>[x+s*dx,y+dy,z+dz]));
      const eye=x+s*.014;
      p.sphere(0x97775d,.0058,eye,y,z+.0357,1,.31,.45);
      p.sphere(0x382c22,.0019,eye,y,z+.038,1,.88,.5);
      along(p,0x593827,[x+s*.006,y+.004,z+.042],
        [x+s*.023,y+.005,z+.035],.0019,.001,6);
      p.sphere(0x56372a,.0016,x+s*.004,y-.017,z+.047,.96,.51,.72);
    }
    line(p,0x693f31,.0009,[[-.009,-.028,.040],[0,-.027,.043],[.009,-.028,.040]]
      .map(([dx,dy,dz])=>[x+dx,y+dy,z+dz]));
    p.sphere(0xae7056,.005,x,y-.029,z+.041,1.3,.38,.58);
    p.sphere(0x3a2b20, 0.036, x, y - 0.005, z - 0.013, 1, 1.09, 0.89);
    tag(p, begin, SKIN);
    begin = p.geos.length;
    const tin = crew ? 0x645b40 : axis ? 0x54594b : 0x51553a;
    // Raise the brim over the eyes and taper down to protect the neck.
    const shell = p.geos.length;
    const brim=kit==="commonwealth", para=kit==="airlanding";
    // Rolled rim with a deeper flare over the nape on the German helmet.
    form(
      p,
      tin,
      x,
      y,
      z - 0.005,
      brim ? [
        [.002,.044,.052],[.001,.064,.072],[.004,.064,.072],
        [.013,.049,.056],[.03,.042,.048],[.044,.029,.035],
        [.049,.018,.021],[.05,0,0],
      ] : para ? [
        [-.003,.048,.055],[.002,.049,.057],[.023,.047,.053],
        [.039,.042,.045],[.05,.032,.037],[.056,.018,.02],[.058,0,0],
      ] : [
        [-0.001, 0.051, 0.062],
        [0.003, 0.052, 0.063],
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
        [x + s * 0.046, y + 0.015, z + 0.002],
        [x + s * 0.029, y - 0.031, z + 0.014],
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
    if (!crew && (para || variant===1 || variant===3)) {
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
      const normals=g.attributes.normal;
      for(let i=0;i<normals.count;i++){
        const ny=normals.getY(i);
        const lift=Math.max(.24,1-(xyz.getY(i)-y)*11);
        normals.setZ(i,normals.getZ(i)-ny*.172*lift);
      }
      g.normalizeNormals();
    }
    tag(p, begin, PAINT);
  }
  function arm(p, cloth, shoulder, elbow, hand, side, fabric=CANVAS) {
    const sleeve = p.geos.length;
    const wrist = hand.map((v, i) => v * 0.82 + elbow[i] * 0.18);
    const a=new Vector(...shoulder), b=new Vector(...elbow), c=new Vector(...wrist);
    const upper=b.clone().sub(a).normalize(), lower=c.clone().sub(b).normalize();
    const across=upper.clone().cross(lower).normalize();
    const rings=[
      [a.clone().addScaledVector(upper,-.026),.006,0],
      [a.clone().addScaledVector(upper,-.016),.024,0],
      [a,.032,0], [a.clone().lerp(b,.29),.033,0],
      [a.clone().lerp(b,.51),.029,0], [a.clone().lerp(b,.65),.032,.08],
      [a.clone().lerp(b,.8),.027,.25], [b,.029,.5],
      [b.clone().lerp(c,.19),.025,.76], [b.clone().lerp(c,.32),.029,.94],
      [b.clone().lerp(c,.48),.026,1], [b.clone().lerp(c,.63),.023,1],
      [b.clone().lerp(c,.78),.026,1], [c,.019,1],
    ];
    const n=12, g=new Cylinder(1,1,1,n,rings.length-1,true), shade=[];
    for(let j=0;j<rings.length;j++){
      const [center,r,f]=rings[j];
      const tangent=upper.clone().lerp(lower,f).normalize();
      const out=across.clone().cross(tangent);
      for(let k=0;k<=n;k++){
        const angle=k*2*pi/n;
        const crease=Math.sin(j*2.9+1.42*Math.sin(angle*2+side)+.5*Math.cos(3*angle));
        const radius=r*(1+.094*crease);
        const point=center.clone().addScaledVector(across,radius*Math.sin(angle))
          .addScaledVector(out,radius*Math.cos(angle))
          .addScaledVector(tangent,.003*Math.sin(angle*3+j*.55));
        const idx=(rings.length-1-j)*(n+1)+k;
        g.attributes.position.setXYZ(idx,point.x,point.y,point.z);
        shade[idx]=.82+.18*crease;
      }
    }
    shadedRings(p,g,cloth,n,shade);
    along(p, 0x64583f, wrist, hand, 0.021, 0.016, 9);
    tag(p, sleeve, fabric);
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
    const stride = side * [-.045,.056,-.061,.039,-.036][i%5];
    const knee = [.009*side,-.139,stride*.5+.026+.008*(i%3)],
      ankle = [.014*side,-.261,stride];
    const wool=[0x585138,0x534d3c,0x635841][i%3];
    along(p,wool,[0,.005,0],knee,.036,.029,12,true);
    form(p,wool,knee[0],knee[1],knee[2],[
      [-.022,.022,.021,-.006],[-.01,.03,.028], [.004,.031,.032],
      [.013,.031,.029,-.002],[.024,.023,.024,-.005]],12,.84);
    tag(p,0,CANVAS);
    p=lower;
    const top=knee.map((x,i)=>x*.47+ankle[i]*.53);
    const cuff=top.map((v,i)=>v*.8+ankle[i]*.2);
    along(p,wool,knee,cuff,.029,.023,12,true);
    along(p,0x63573e,top,ankle,.03,.022,12);
    p.sphere(wool,.029,...top,1,.7,1);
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
    form(p,0x33271f,ankle[0],-.3,stride,[
      [.006,.021,.043,.015],[.012,.022,.047,.015],
      [.021,.022,.045,.014],[.028,.02,.038,.009],
      [.036,.019,.028,.005],[.047,.021,.024,0]],14);
    form(p,0x201d19,ankle[0],-.3,stride,[
      [0,0,0,.016],[0,.022,.048,.016],[.009,.023,.049,.016],
      [.012,.021,.045,.016]],16);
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
  function infantry(p, c, axis, i, head, right, left, role, kit) {
    const airborne=kit==="airlanding", british=airborne || kit==="commonwealth";
    const jacket=airborne ? SMOCK : CANVAS;
    // A continuous seat under the jacket covers the hip pivots during a stride.
    p.sphere(0x585138,.071,0,.002,0,1.06,.41,.69);
    const fabric = axis
        ? [0x646d62, 0x595f51, 0x626657, 0x697062]
        : [0x887655, 0x786849, 0x827455, 0x706047],
      cloth = airborne ? 0x99815b : british ? [0x78694e,0x776444,0x706449,0x726144][i%4] : fabric[i%4],
      web = axis ? 0x483a29 : 0x998354;
    const torso=p.geos.length;
    form(
      p,
      cloth,
      0,
      0,
      0,
      [
        [-.019,.078,.059],[-.013,.081,.061],[.007,.079,.059],
        [.019,.072,.054],[.029,.077,.06],[.035,.071,.055],
        [0.044, 0.075, 0.063, 0.003],
        [0.061, 0.073, 0.055, 0.004],
        [0.077, 0.081, 0.063, 0.009],
        [.084,.079,.061,.01],[.092,.071,.055,.012],
        [.1,.079,.061,.011],[.111,.075,.058,.013],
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
      if(!british){
        parcel(p, 0x615639, s * 0.045, 0.065, 0.074, 0.052, 0.055, 0.039, 0.009);
        p.box(web, 0.051, 0.022, 0.009, s * 0.045, 0.079, 0.095);
        p.box(0x463b2d, 0.008, 0.015, 0.005, s * 0.045, 0.067, 0.101);
        p.box(0xa89876, 0.005, 0.006, 0.006, s * 0.045, 0.069, 0.103);
      }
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
    const roll=i%2 && role!=="radio";
    if(roll) {
      along(p,0x736548,[-.084,.198,-.075],[.084,.207,-.075],.026,.024,14,true);
      for(const s of sides) {
        for(let j=0;j<3;j++)
          p.cyl(j===1?0x473b2a:0x766547,.025-j*.007,.025-j*.007,.003,
            s*(.083+j*.001),.202+s*.0045,-.075,0,0,pi/2,14);
      }
    }
    for (const s of sides) {
      p.box(web, 0.015, 0.125, 0.011, s * 0.042, 0.13, -0.125, 0.12);
      if(roll) p.cyl(
        0x433728,
        0.029,
        0.029,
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
    tag(p,0,CANVAS);
    if(airborne)tag(p,torso,SMOCK,torso+1);
    if(british){
      const first=p.geos.length;
      // Tall canvas basic pouches, folded flaps and individual closures.
      for(const s of sides){
        parcel(p,web,.057*s,.097,.071,.046,.092,.04,.009,-.13);
        parcel(p,0x867857,.057*s,.132,.091,.048,.025,.011,.005,-.13);
        p.box(0x52492f,.01,.036,.004,.057*s,.116,.096,-.13);
        p.cyl(0x9c875b,.003,.003,.004,.057*s,.109,.1,pi/2);
      }
      tag(p,first,CANVAS);
    }
    arm(
      right,
      cloth,
      [0.078, 0.179, 0.032],
      [.105+.004*i, .1+i*.006, .098],
      [0.055, 0.179, 0.143],
      1,jacket,
    );
    arm(
      left,
      cloth,
      [-0.075, 0.181, 0.034],
      [-0.066, 0.119, 0.167],
      [0.033, 0.18, 0.255],
      -1,jacket,
    );
    face(head,c,.021,.242+.003*i,.09,axis,false,i%4,kit);
  }
  function rifle(p, c, axis) {
    if (!axis) {
      enfield(p);
      tag(p, 0, HIDE);
      return;
    }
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
          illustrated: v.terrainStyle,
          grime: { value: grit },
        });
        const fields =
          "varying vec3 localP,localN;varying float surfaceKind,bindHeight;\n";
        shader.vertexShader =
          fields +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `
         #include <begin_vertex>
         localP=position;localN=normal;bindHeight=uv.y;surfaceKind=floor(uv.x/16.+.5);
       `,
          );
        shader.fragmentShader = figurePaint +
          fields +
          "uniform sampler2D coat,grime;\n" +
          shader.fragmentShader
            .replace("#include <opaque_fragment>", `
      if(illustrated>.5)
        outgoingLight=figureLight(outgoingLight,diffuseColor.rgb,normal,vViewPosition,sheet*4.,paint);
      #include <opaque_fragment>
    `)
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
         float smock=1.-step(.4,abs(surfaceKind-6.));
         float fabric=smock+1.-step(.4,abs(surfaceKind-1.));
         float skin=1.-step(.4,abs(surfaceKind-3.));
         float hide=1.-step(.4,abs(surfaceKind-2.));
         float paint=1.-min(1.,fabric+skin+hide);
         float mounted=1.-step(-8.,bindHeight);
         float altitude=mix(P.y*4.,-10.-bindHeight,mounted);
         float wet=clamp((1.32-altitude)*.6625+2.68*(oxide.r-.5)+1.95*(dust-.5),0.,.95);
         // Dried splash on the lower hull, narrow runoff on upright plates.
         vec2 wall=vec2(N.x>N.z?P.z:P.x,altitude*.25);
         float streak=texture2D(grime,wall*vec2(5.9,.54)).r;
         float rimDirt=smoothstep(.37,.72,streak+.28*(pepper-.4))*(1.-N.y);
         float splash=smoothstep(.39,.67,dust*.45+pepper*.39+streak*.24)
           *(1.-smoothstep(.58,1.44,altitude));
         float scuff=smoothstep(.49,.61,steel.r+pepper*.23-.09+(.5-dust)*.18);
         vec3 base=diffuseColor.rgb;
         if(abs(surfaceKind-5.)<.4){
           vec2 q=P.zy+P.x*vec2(.52,.16);
           float band=sin(q.x*21.+2.15*sin(q.y*19.+q.x*7.)+oxide.r*1.8
             +.84*cos(q.x*29.-q.y*14.))*.73+.38*cos(q.y*26.+q.x*9.);
           base=mix(base*.78,vec3(.076,.092,.041),smoothstep(.1,.39,band));
           base=mix(base,vec3(.149,.07,.032),smoothstep(.35,.65,-band));
         }
         if(smock>.5){
           // Two overlapping brush directions, anchored to each cloth panel.
           vec2 q=vec2(P.x+.63*P.z,P.y-.26*P.z);
           float dry=.34*(pepper-.39)+.46*(dust-.5);
           float green=sin(83.*q.x+38.*q.y+1.6*sin(48.*q.y)+dry);
           float brown=sin(71.*q.y-55.*q.x+1.7*cos(34.*q.x)+dry);
           base*=mix(vec3(1.),vec3(.39,.63,.49),smoothstep(.07,.38,green+dry));
           base*=mix(vec3(1.),vec3(.64,.41,.34),smoothstep(.38,.58,brown-dry));
         }
         float l=dot(base,vec3(.32,.54,.14));
         vec3 plate=mix(base,vec3(l),.23)*vec3(.92,.99,.91);
         plate*=clamp(1.+(steel.r-.39)*1.23+(oxide.r-.51)*.72+(dust-.51)*.83,.46,1.56);
         plate=mix(plate,vec3(.17,.114,.063)*(.49+dust),.17*smoothstep(.43,.61,oxide.r)*(.6+localN.y*.33));
         plate=mix(plate,vec3(.058,.037,.02)*(.21+dust*1.6),wet*.77);
         plate=mix(plate,vec3(.32,.29,.23),scuff*.18);
         plate*=.81+.16*localN.y;
         plate*=1.-mounted*rimDirt*.38;
         plate=mix(plate,vec3(.132,.092,.049)*(.35+dust),.72*splash*mounted);
         vec3 textile=base*clamp(.97+1.21*(dust-.5)+1.01*(oxide.r-.51)+.54*(pepper-.39),.53,1.55);
         textile=mix(textile,vec3(.085,.052,.025),.18*wet);
         vec3 flesh=base*vec3(.91,.84,.77)*clamp(.67+.46*dust+.22*oxide.g,.51,1.1);
         flesh*=mix(.66,1.,smoothstep(-.5,.05,localN.y));
         if(fabric>.5) {
           float seams=pow(max(0.,1.-abs(localN.y)),3.);
           textile*=.66+.22*localN.y+.13*seams*pepper;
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
  return { crew, gunner, leg, infantry, rifle, fit, weatherSteel, parcel };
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
