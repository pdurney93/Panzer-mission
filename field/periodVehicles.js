// Original meshes. Dimensions in metres, +Z forward, pivots in parent space.
// Bake into the game's model units before merging so wheels and recoil retain
// uniform scale in every pose.
import { vehicleFinish } from "./vehicleFinish.js";
import { metre } from "./scale.js";
const sides=[-1,1], half=Math.PI/2, tau=2*Math.PI;
const olive=0x53583d, edge=0x64674c, dark=0x303529, iron=0x393932,
  black=0x171a17, canvas=0x756847, rubber=0x272826, brass=0xa88a52;
function bake(parts,parent,material) {
  const mesh=parts.buildInto(parent,material);
  mesh.geometry.scale(metre,metre,metre);
  mesh.geometry.computeBoundingBox();
  return mesh;
}
function bolts(p,x,y,z,n,step) {
  for(let j=0;j<n;j++)
    p.cyl(edge,.023,.028,.024,x,y,z+j*step,0,0,half,6);
}
function lamp(p,x,y,z){
  p.cyl(dark,.086,.09,.124,x,y,z,half,0,0,14);
  p.cyl(0xc5b690,.068,.068,.01,x,y,z+.063,half,0,0,14);
  p.box(olive,.18,.015,.116,x,y+.078,z+.041);
}
function rim(p,x,y,z,r){
  p.lathe(iron,[[r-.011,-.011],[r+.011,-.011],[r+.011,.011],[r-.011,.011],[r-.011,-.011]],0,0,0,20);
  const ring=p.geos.at(-1);
  ring.rotateX(half);ring.translate(x,y,z);
  for(let i=0;i<3;i++){
    const a=i*tau/3;
    p.box(iron,.012,r,.012,x-r*.5*Math.sin(a),y+r*.5*Math.cos(a),z,0,0,a);
  }
}
function crew(p,field,c,x,y,z,kneel=false){
  const first=p.geos.length;
  if(kneel) field.gunner(p,c,false);
  else field.crew(p,c,0,0,0,false);
  for(const g of p.geos.slice(first)){
    g.scale(3.08,3.08,3.08);g.translate(x,y,z);
  }
}
function jeep({h,t,b,c,field,axle,pivot}){
  // TM 9-803 wheelbase 80 in, track 49 in. Narrowed bumper and no screen.
  for(const z of [-1.016,1.016]){
    axle(z,.6223,.355,.168);
    h.cyl(iron,.048,.048,1.21,0,.355,z,0,0,half);
    h.sphere(iron,.12,0,.355,z,1.1,.9,1);
  }
  h.box(olive,1.38,.081,1.95,0,.545,-.545);
  h.box(olive,1.39,.57,.057,0,.825,-1.5055);
  h.box(dark,1.29,.052,.652,0,.855,-1.143);
  h.box(olive,1.02,.492,1.127,0,.801,.966);
  h.profile(olive,[[.141,.55],[.527,.55],[.527,1.079],[.19,1.077],[.134,.961]],1.345);
  h.box(edge,1.072,.066,1.157,0,1.05,.982);
  h.box(dark,1.07,.449,.041,0,.812,1.542);
  for(let j=-4;j<=4;j++)
    h.box(black,.041,.36,.016,j*.073,.831,1.566);
  h.box(olive,1.21,.098,.107,0,.456,1.605);
  for(const s of sides){
    const x=s*.612;
    h.box(dark,.084,.102,3.06,s*.429,.45,.05);
    h.box(olive,.062,.55,.97,s*.665,.843,-1.029);
    h.box(olive,.28,.277,.821,s*.556,.711,-1.071);
    h.box(edge,.351,.042,1.05,x,.807,1.024);
    h.box(olive,.306,.038,.419,x,.682,.38,-.74);
    // Folded rear hood bows, rolled tub edge and a sloped cutaway at the step.
    h.profile(olive,[[-.618,.608],[-.376,.608],[-.559,1.108],[-.62,1.108]],.051,s*.667);
    h.box(edge,.069,.027,.99,s*.663,1.122,-1.031);
    for(const x0 of [.704,.723]) h.cyl(dark,.012,.012,.86,s*x0,1.054,-1.051,half);
    h.box(iron,.033,.154,.079,s*.706,1.008,-.669);
    for(let k=0;k<4;k++) h.box(0xb1ad8d,.008,.035,.025,s*.518,.944,.709+.048*k);
    field.parcel(h,canvas,s*.339,.68,-.257,.478,.121,.476,.054);
    field.parcel(h,canvas,s*.339,.908,-.476,.478,.53,.093,.042,-.136);
    h.box(edge,.05,.512,.41,s*.663,.812,.334);
    h.cyl(olive,.111,.111,.384,s*.338,.732,-.071,half);
    h.cyl(canvas,.081,.081,.269,s*.338,.671,.069);
    for(const z of [-1.13,-1.368]){
      if(s===1)h.cyl(canvas,.118,.118,1.039,0,1.006,z,0,0,half,12);
      h.cyl(dark,.122,.122,.045,s*.361,1.006,z,0,0,half,12);
    }

    lamp(h,s*.439,.908,1.534);
    for(const z of [.624,1.29])
      h.box(iron,.025,.123,.041,s*.534,.995,z);
    h.box(0x772c1c,.077,.057,.026,s*.531,.76,-1.5405);
    for(const z of [-1.02,1.02])
      for(let j=0;j<3;j++) h.box(iron,.064,.018,.82-.127*j,s*.461,.377+j*.019,z);
  }
  // Front spare, removable steering wheel and the relocated fuel cans.
  h.cyl(rubber,.348,.348,.165,0,.853,1.674,half,0,0,28);
  h.cyl(olive,.207,.207,.181,0,.853,1.674,half,0,0,18);
  h.cyl(iron,.066,.066,.205,0,.853,1.674,half);
  for(let j=0;j<28;j++){
    const a=j*tau/28;
    h.box(iron,.049,.019,.146,.349*Math.sin(a),.853+.349*Math.cos(a),1.674,0,0,-a);
  }
  for(const x of [-.217,.217]){
    h.box(olive,.298,.425,.161,x,.972,-.8);
    h.box(dark,.043,.443,.176,x,.972,-.8);
    h.box(edge,.166,.034,.06,x,1.211,-.8);
  }
  h.cyl(iron,.023,.023,.391,.335,.929,.052,-.88);
  rim(h,.335,1.056,-.096,.17);
  crew(h,field,c,.339,.766,-.324);
  crew(h,field,c,-.339,.766,-.324);
  // Passenger pintle with top-mounted Vickers K pan.
  h.cyl(iron,.024,.038,.709,-.415,.972,.104);
  pivot(-.415,1.317,.104,0,0,.57,.018,1.18,.019);
  t.box(iron,.079,.098,.326,0,0,-.068);
  t.cyl(black,.137,.14,.046,0,.075,-.041,0,0,0,22);
  t.cyl(iron,.049,.049,.02,0,.105,-.041);
  b.cyl(iron,.013,.029,.55,0,0,.275,half);
  b.cyl(black,.021,.016,.043,0,0,.5485,half);
}
function sixPounder({h,t,b,c,field,axle,pivot,plates}){
  axle(0,.755,.348,.181);
  h.cyl(iron,.063,.063,1.51,0,.348,0,0,0,half);
  h.box(olive,.64,.21,.54,0,.424,-.06);
  h.cyl(dark,.245,.272,.102,0,.56,0);
  for(const s of sides){
    // Split trails with hinged outer sections, pins and earth spades.
    const x=s*.32;
    for(const [z,len] of [[-.604,1.21],[-1.712,1.12]]){
      h.box(olive,.147,.128,len,x-s*z*.25,.347+.107*z,z,-.107,-s*.246);
    }
    h.cyl(edge,.055,.055,.21,s*.61,.224,-1.176,0,0,half);
    h.box(dark,.316,.227,.12,s*.876,.112,-2.23,-.34,-s*.246);
    h.box(olive,.29,.048,.284,s*.876,.037,-2.222);
    h.box(edge,.041,.044,.532,s*.718,.256,-1.58,-.1,-s*.246);
    crew(h,field,c,s*.384,0,s<0?-.84:-1.24,true);
  }
  pivot(0,.801,0,0,.201,2.32,.053,.47,.21);
  // Low shield, barrel opening, sight notch, return flanges.
  for(const s of sides){
    t.box(olive,.541,.598,.029,s*.402,.015,.266,-.119);
    t.box(olive,.21,.422,.025,s*.763,-.051,.189,-.119,s*.655);
    t.box(edge,.55,.039,.068,s*.402,.298,.227,-.119);
    t.box(olive,.267,.224,.029,s*.525,.374,.224,-.119);
    t.box(dark,.204,.041,.051,s*.412,.297,.248,-.119);
    t.box(olive,.201,.149,.032,s*.235,.377,.221,-.119);
    t.box(iron,.032,.531,.048,s*.627,0,.255,-.119);
    t.cyl(edge,.109,.109,.073,s*.186,-.013,0,0,0,half,16);
    t.box(olive,.074,.263,.603,s*.142,-.124,-.086);
    for(let j=0;j<4;j++)t.cyl(edge,.015,.015,.021,s*(.233+.111*j),.247,.25,half,0,0,6);
  }
  t.box(olive,1.202,.239,.028,0,-.407,.298,-.06);
  t.box(iron,.3,.228,.598,0,0,-.272);
  t.cyl(black,.044,.049,.394,.256,.187,-.062,half);
  rim(t,.258,-.055,-.404,.119);
  plates.gun(b,c,2.32,.053,1);
  b.cyl(dark,.056,.068,1.18,0,-.139,.366,half);
  b.box(olive,.211,.107,.73,0,-.104,.162);
}

function runningGear(ctx,cromwell){
  const {h,axle}=ctx;
  const gauge=cromwell?1.207:1.101;
  const r=cromwell ? .397:.289;
  const stations=cromwell?[-1.82,-.91,0,.91,1.82]:[-1.79,-1.17,-.41,.21,1,1.62];
  const ends=cromwell?[[.718,-2.625,.357],[.669,2.63,.322]]:[[.66,-2.39,.354],[.713,2.376,.386]];
  const road=stations.map(z=>[r+.037,z,r]);
  ctx.drive={pattern:cromwell?"cromwell":"sexton",points:[...road,...ends]};
  for(const [,z] of road) axle(z,gauge,r,.282,r+.037);
  for(const s of sides){
    const x=s*gauge;
    for(const [y,z,radius] of ends){
      h.cyl(iron,radius,radius,.27,x,y,z,0,0,half,22);
      h.cyl(edge,radius*.76,radius*.76,.324,x,y,z,0,0,half,16);
      h.cyl(dark,.097,.119,.371,x,y,z,0,0,half,10);
      for(let j=0;j<10;j++){
        const a=j*tau/10;
        h.cyl(black,.042,.042,.015,x+s*.164,y+.185*Math.sin(a),z+.185*Math.cos(a),0,0,half,8);
      }
    }
    if(!cromwell)for(const z of [-1.48,-.1,1.31]){
      h.profile(olive,[[-.281,.328],[-.145,.851],[.135,.851],[.284,.328],[.123,.46],[-.123,.46]],.27,x,0,z);
      h.cyl(iron,.102,.102,.285,x,.948,z-.147,0,0,half);
      h.box(edge,.176,.131,.267,x+s*.091,.717,z);
    }
  }
}

function cromwell(ctx){
  const {h,t,b,c,plates,pivot,field}=ctx;
  runningGear(ctx,true);
  h.profile(dark,[[-3,.522],[-2.482,.41],[2.57,.41],[3.175,.741],
    [3.055,.997],[-2.961,1.12]],1.984);
  h.profile(olive,[[-3.058,.943],[3.094,.936],[2.848,1.159],[2.013,1.266],
    [1.925,1.673],[-1.406,1.673],[-1.555,1.547],[-3.058,1.522]],2.104);
  for(const s of sides){
    const x=s*1.19;
    h.profile(edge,[[-3.175,1.024],[-2.787,1.203],[2.732,1.203],[3.105,1.02],
      [3.09,.972],[2.716,1.142],[-2.786,1.142],[-3.175,.978]],.53,x);
    for(const z of [-2.216,-1.069,.077,1.229]){
      field.parcel(h,olive,x,1.342,z,.344,.288,1.121,.024);
      h.box(dark,.014,.024,1.096,s*1.363,1.46,z);
      for (const d of [-.39,.39])
        h.cyl(iron,.017,.017,.136,s*1.358,1.48,z+d,half);
      h.box(edge,.354,.035,1.128,x,1.49,z);
      for(const d of [-.37,.37]) h.box(iron,.04,.127,.056,s*1.369,1.411,z+d);
    }
    // The external tow rope drops between the stowage bin brackets.
    for(let j=0;j<12;j++){
      const y=k=>1.365-.086*Math.sin(k*Math.PI/12);
      h.cyl(iron,.02,.02,.34,s*1.393,(y(j)+y(j+1))/2,-2.32+.33*j,
        half-Math.atan((y(j+1)-y(j))/.33));
      if(j%5===0) h.box(dark,.055,.093,.039,s*1.391,y(j),-2.32+.33*j);
    }
    lamp(h,s*.923,1.288,2.391);
    h.box(dark,.255,.096,.221,s*.92,1.181,2.38);
    for(const d of [-.118,.118]) h.box(iron,.019,.249,.022,s*.92+d,1.307,2.4);
    h.box(iron,.256,.019,.022,s*.92,1.429,2.4);
    for(let j=0;j<5;j++){
      h.box(iron,.276,.05,.12,s*.375,1.211+.017*j,2.799-j*.128,.124);
      h.box(edge,.204,.03,.026,s*.375,1.249+.017*j,2.799-j*.128,.124);
    }
    h.box(olive,.274,.216,.035,s*1.182,1.312,1.814);
    h.box(s>0?0x2e5369:0x823d34,.225,.16,.011,s*1.182,1.32,1.843);
    h.box(0xd1cab1,.126,.044,.013,s*1.182,1.32,1.854);
    h.box(iron,.153,.151,.274,s*.781,.777,3.038);
    // Towing eyes, glacis edge seam and a row of fasteners.
    for(const d of [-.071,.071]){
      h.cyl(edge,.108,.108,.028,s*.781+d,.812,3.054,0,0,half,16);
      h.cyl(dark,.059,.059,.033,s*.781+d,.812,3.054,0,0,half,12);
    }
    h.box(edge,.94,.024,.043,s*.485,.979,3.042,-.15);
    for(let j=0;j<6;j++)
      h.cyl(iron,.021,.019,.029,s*(.088+j*.154),1.046,2.985,half-.73,0,0,6);
    // Spare links have separate pins and guide teeth.
    for(let j=0;j<5;j++){
      const z=2.805-j*.128,y=1.261+j*.017;
      h.cyl(iron,.018,.018,.321,s*.375,y-.027,z+.05,0,0,half,8);
      h.profile(dark,[[-.042,0],[.042,0],[.021,.081],[-.014,.081]],.055,s*.375,y,z);
    }
    for(let j=0;j<10;j++) h.box(dark,.739,.055,.046,s*.487,1.572,-2.877+j*.113,-.29);
    h.box(edge,.892,.077,.142,s*.492,1.591,-1.749);
  }
  h.box(edge,.621,.307,.073,-.535,1.467,1.992,-.198);
  h.box(black,.332,.049,.052,-.535,1.504,2.035,-.198);
  h.sphere(dark,.183,.546,1.453,1.994,1,.91,.85);
  h.cyl(iron,.028,.041,.455,.546,1.453,2.302,half);
  pivot(0,1.672,.178,.364,.923,2.144,.067,tau,.188);
  t.cyl(dark,.913,.917,.097,0,.044,0,0,0,0,28);
  // Bolted side plates, external mantlet, top hatches and rear turret bin.
  t.profile(olive,[[-1.109,.077],[.99,.077],[.99,.627],[.854,.734],
    [-.919,.734],[-1.109,.52]],1.855);
  field.parcel(t,dark,0,.344,-1.208,1.325,.351,.326,.032);
  field.parcel(t,canvas,0,.663,-1.18,1.19,.219,.326,.095);
  for(const s of sides) t.box(iron,.062,.23,.335,s*.372,.663,-1.18);
  t.box(edge,1.352,.047,.34,0,.527,-1.208);
  for(const s of sides){
    t.box(olive,.137,.56,1.73,s*.947,.388,-.034);
    for(const y of [.165,.606]) bolts(t,s*1.021,y,-.784,8,.214);
    t.box(edge,.102,.381,.641,s*.984,.365,-.051);
    t.box(olive,.053,.322,.58,s*1.04,.365,-.051);
    for(const d of [-1,1]){
      t.box(0x466d94,.016,.302,.042,s*1.071,.365,-.051+d*.165);
      t.box(0x466d94,.016,.042,.363,s*1.071,.365+d*.13,-.051);
    }
    for(const z of [-.709,.584]){
      t.cyl(iron,.036,.036,.108,s*.857,.775,z,0,0,half);
      t.box(edge,.067,.078,.097,s*.857,.748,z);
    }
    t.cyl(edge,.187,.187,.121,s*.451,.371,.998,0,0,half,20);
    t.cyl(iron,.081,.081,.043,s*.518,.371,.998,0,0,half,12);
    t.cyl(dark,.26,.27,.04,s*.474,.748,-.352,0,0,0,18);
    t.cyl(olive,.24,.25,.034,s*.474,.783,-.352,0,0,0,18);
    // Grab handles stand clear of the hatch covers.
    for (const z of [-.436,-.272])
      t.cyl(iron,.014,.014,.055,s*.433,.828,z);
    t.cyl(iron,.013,.013,.186,s*.433,.854,-.354,half);
    for(let j=0;j<8;j++){
      const a=tau*j/8;
      t.cyl(edge,.021,.021,.022,s*.474+.21*Math.sin(a),.807,-.352+.21*Math.cos(a),0,0,0,6);
    }
    for(const y of [.156,.581]) for(const x of [.503,.679,.854])
      t.cyl(edge,.031,.036,.037,s*x,y,1.002,half,0,0,6);
    t.box(edge,.211,.083,.138,s*.583,.756,.476);
    t.box(black,.17,.034,.02,s*.583,.761,.551);
  }
  t.box(dark,.866,.492,.202,0,.361,.998);
  t.cyl(olive,.266,.266,.792,0,.361,1.011,0,0,half,24);
  for(let j=0;j<8;j++){
    const a=tau*j/8;
    t.cyl(iron,.021,.023,.057,.177*Math.cos(a),.364+.177*Math.sin(a),1.253,half,0,0,6);
  }
  t.cyl(olive,.177,.228,.312,0,.364,1.201,half,0,0,20);
  t.cyl(iron,.023,.024,.646,.655,.366,1.283,half);
  t.cyl(iron,.007,.012,1.443,-.74,1.41,-.735);
  plates.gun(b,c,2.144,.067,1);
}

function sexton(ctx){
  const {h,t,b,c,plates,pivot,field}=ctx;
  runningGear(ctx,false);
  h.profile(olive,[[-2.93,.74],[-2.48,.414],[2.313,.414],[2.77,.626],
    [2.85,.811],[2.729,1.066],[1.93,1.498],[-2.774,1.498]],1.84);
  h.box(dark,2.417,.103,3.546,0,1.438,.257);
  h.box(olive,2.515,.311,1.482,0,1.393,-2.062);
  for(let i=0;i<9;i++)
    h.box(dark,1.785,.049,.051,0,1.566,-2.653+i*.121,-.31);
  h.box(olive,2.412,.815,.078,0,1.902,-1.432);
  for(const s of sides){
    const x=s*1.189;
    h.profile(edge,[[-2.87,1.095],[-2.64,1.216],[2.241,1.216],[2.85,.989],
      [2.826,.913],[2.221,1.148],[-2.674,1.148],[-2.88,1.029]],.483,s*1.116);
    h.profile(olive,[[-1.52,1.193],[2.11,1.193],[1.942,2.383],
      [-.826,2.383],[-1.52,2.171]],.085,x);
    h.box(edge,.103,.042,2.788,x,2.389,.556);
    h.box(olive,.782,1.005,.087,s*.803,1.901,2.002,-.135);
    h.box(olive,.582,.325,1.261,s*.812,1.672,-.677);
    h.box(edge,.598,.037,1.268,s*.812,1.845,-.677);
    h.box(olive,.209,.34,.887,s*1.244,1.456,-1.751);
    h.box(olive,.412,.255,.584,s*1.118,1.34,2.003);
    h.box(edge,.447,.032,.611,s*1.118,1.479,2.003);
    h.box(s>0?0x3d5068:0x803e31,.322,.159,.024,s*1.118,1.337,2.31);
    h.box(0xd5ceb4,.211,.03,.028,s*1.118,1.337,2.317);
    h.cyl(dark,.047,.047,3.007,s*1.27,2.146,.523,half);
    for(const z of [-.774,.185,1.118,1.821])
      h.box(edge,.084,.151,.087,s*1.241,2.151,z);
    field.parcel(h,canvas,s*1.278,1.854,-.371,.116,.162,1.086,.054);
    for(const z of [.59,1.137]){
      field.parcel(h,canvas,s*1.28,1.89,z,.145,.308,.502,.062);
      field.parcel(h,0x8a805a,s*1.33,1.97,z,.048,.124,.479,.022);
      for (const d of [-.14,.14])
        h.box(dark,.02,.212,.034,s*1.345,1.91,z+d);
    }
    h.cyl(iron,.019,.019,1.32,s*1.254,2.276,.251,half);
    for(const z of [-.39,.897]) h.box(dark,.065,.07,.053,s*1.25,2.276,z);
    for(const z of [-.754,-.053])h.box(dark,.128,.184,.053,s*1.279,1.854,z);
    bolts(h,s*1.237,1.569,-.965,12,.234);
    lamp(h,s*.76,1.241,2.41);
    for(let j=0;j<7;j++){
      h.box(iron,.67,.037,.038,s*.395,1.569,-2.582+.113*j);
      h.cyl(brass,.05,.05,.345,s*.87,1.99,-1.069+.132*j);
    }
    for(let j=0;j<4;j++)h.box(iron,.369,.047,.106,s*.224,1.147+j*.067,2.646-j*.126,.47);
  }
  h.box(black,.464,.177,.065,.744,1.719,2.073);
  h.box(edge,.501,.047,.209,.744,1.848,2.141,.24);
  h.cyl(iron,.008,.019,1.801,-1.139,2.968,-1.327);
  crew(h,field,c,-.771,1.83,.721);
  pivot(0,1.822,1.336,.225,.382,1.217,.085,.37,.204);
  t.box(dark,.521,.361,1.144,0,.167,-.256);
  t.box(dark,.862,.632,.109,0,.202,.637,-.081);
  for(const s of sides) {
    t.profile(olive,[[.547,-.12],[.762,-.12],[.711,.302],[.584,.521],[.529,.51]],.174,s*.338);
    t.cyl(edge,.062,.064,.139,s*.283,.359,.66,half);
  }
  t.cyl(iron,.117,.117,.521,0,.089,.855,half);
  rim(t,.39,.059,-.416,.171);
  plates.gun(b,c,1.217,.085,1);
}

export function periodRig(model,{Group,Parts,Point,material,field,plates,c}){
  const build={airborneJeep:jeep,sixPounder,seventeenPounder,daimler,cromwell,sexton,tiger}[model];
  if(!build) return;
  const body=new Group(),suspension=new Group(),turret=new Group(),gun=new Group(),
    recoilSlide=new Group(),muzzle=new Point();
  body.add(suspension); suspension.add(turret); turret.add(gun);
  gun.add(recoilSlide); recoilSlide.add(muzzle);
  const rig={body,suspension,turret,gun,recoilSlide,muzzle,muzzles:[muzzle],
    wheels:[],soldiers:[],baseSuspensionY:0,labelHeight:1.46,model};
  const ctx={field,plates,c:{...c,hull:olive,turret:olive,trim:dark},h:new Parts(),t:new Parts(),b:new Parts(),
    pivot(x,y,z,rise,ahead,length,bore,yaw,kick){
      turret.position.set(x*metre,y*metre,z*metre);
      gun.position.set(0,rise*metre,ahead*metre);
      muzzle.position.z=length*metre;
      Object.assign(rig,{turretRestY:y*metre,maxTurretYaw:yaw,maxRecoil:kick*metre,
        barrelLength:length*metre,boreRadius:bore*metre});
    },
    axle(z,gauge,r,w,y=r){
      rig.wheelRadius=r*metre;
      const layer=rig.wheels.length%4===0 ? .086 : -.086;
      for(const side of sides){
        if(model==="tiger"){
          const discs=new Parts(),wheel=new Group();
          for(const d of [-.168,.168]){
            const x=side*(layer+d);
            discs.cyl(iron,.4,.4,.077,x,0,0,0,0,half,24);
            discs.cyl(0x857452,.367,.367,.088,x,0,0,0,0,half,24);
            discs.cyl(dark,.286,.286,.096,x,0,0,0,0,half,20);
            discs.cyl(0x827458,.177,.177,.121,x,0,0,0,0,half,16);
            discs.cyl(iron,.091,.091,.15,x,0,0,0,0,half,12);
            for(let j=0;j<10;j++) discs.cyl(edge,.018,.018,.025,x+side*.048,
                .238*Math.cos(tau*j/10),.238*Math.sin(tau*j/10),0,0,half,6);
          }
          bake(discs,wheel,material);
          wheel.position.set(side*gauge*metre,y*metre,z*metre);
          suspension.add(wheel);
          rig.wheels.push(wheel);
          continue;
        }
        const wheel=field.wheel(ctx.c,r*metre,w*metre,material,!ctx.drive);
      if(ctx.drive){
        // A raised rim around the dished hub, with a recessed bolt circle.
        const face=new Parts();
        const x=side*(w/2+.045);
        face.lathe(edge,[[.69,-.014],[.76,-.014],[.76,.014],[.69,.014],[.69,-.014]]
          .map(([a,b])=>[a*r,b]),0,0,0,24);
        face.geos.at(-1).rotateZ(half);
        face.geos.at(-1).translate(x,0,0);
        for(let i=0;i<8;i++){
          const a=(i+.5)*tau/8;
          face.cyl(black,r*.082,r*.082,.018,x,r*.512*Math.cos(a),r*.512*Math.sin(a),0,0,half,8);
        }
        bake(face,wheel,material);
      }
        wheel.position.set(side*gauge*metre,y*metre,z*metre);
        suspension.add(wheel);
        rig.wheels.push(wheel);
      }
    }
  };
  if(model==="tiger") {
    const points=Array.from({length:8},(_,i)=>[.437,(i-3.5)*.514,.4]);
    points.push([.726,-2.525,.389],[.778,2.529,.417]);
    ctx.drive={pattern:"tiger",points};
  }
  build(ctx);
  if(ctx.drive){
    rig.drive=ctx.drive;
    rig.wheels.sort((a,b)=>a.position.x-b.position.x);
  }
  const mount=turret.position.clone().multiplyScalar(1/metre);
  const breech=gun.position.clone().multiplyScalar(1/metre).add(mount);
  vehicleFinish([[ctx.h,[0,0,0]],[ctx.t,mount.toArray()],[ctx.b,breech.toArray()]]);
  bake(ctx.h,suspension,material);
  bake(ctx.t,turret,material);
  bake(ctx.b,recoilSlide,material);
  return rig;
}

// Keep the game's detailed Sherman casting, replacing the short tube on
// the original recoil slide. The radio box must traverse with the turret.
export function firefly(rig,Parts,plates,c,material){
  const {turret,gun,recoilSlide,muzzle,detail}=rig;
  const old=detail?.full[2] ?? recoilSlide.children.find(m=>m.isMesh);
  const h=new Parts(),t=new Parts(),b=new Parts();
  t.box(olive,1.27,.507,.572,0,.367,-1.145);
  t.box(edge,1.311,.037,.59,0,.631,-1.145);
  t.box(dark,1.086,.378,.033,0,.38,-1.441);
  for(const s of sides){
    t.box(edge,.063,.37,.047,s*.416,.378,-1.47);
    t.cyl(iron,.009,.014,1.55,s*.512,1.412,-1.222);
    t.box(olive,.121,.221,.251,s*.354,.831,-.153);
    t.box(dark,.161,.037,.27,s*.354,.956,-.153);
    h.box(iron,.061,.32,.068,s*.173,1.837,-2.156);
  }
  h.box(edge,.374,.061,.085,0,1.973,-2.156);
  const rear=rig.suspension.children.find(o=>o.isMesh).geometry.boundingBox.min.z;
  const length=(rear+7.849*metre-turret.position.z-gun.position.z)/metre;
  plates.gun(b,{...c,turret:olive},length,.077,1);
  b.cyl(dark,.118,.147,.419,0,0,.223,half,0,0,22);
  const mount=turret.position.clone().multiplyScalar(1/metre);
  const breech=gun.position.clone().multiplyScalar(1/metre).add(mount);
  vehicleFinish([[h,[0,0,0]],[t,mount.toArray()],[b,breech.toArray()]]);
  bake(h,rig.suspension,material);
  bake(t,turret,material);
  const tube=bake(b,recoilSlide,material);
  if(detail){
    detail.proxy.push(old);
    detail.full[2]=tube;
  }
  old.visible=false;
  muzzle.position.z=rig.barrelLength=length*metre;
  rig.boreRadius=.077*metre;
}

// Late production Tiger I. Two steel discs per suspension arm, alternating
// offsets keep neighbouring 800 mm wheels interleaved on each side.
function tiger({h,t,b,plates,pivot,c,drive,axle,field}){
  const sand=0xa18b61, rim=0x827458;
  for(let j=0;j<8;j++) axle((j-3.5)*.514,1.494,.4,.073,.437);
  h.profile(dark,[[-2.808,.475],[2.791,.475],[3.158,.992],[2.951,1.19],
    [-2.946,1.19]],2.212);
  h.profile(sand,[[-2.961,1.044],[3.116,1.044],[2.865,1.198],
    [2.147,1.344],[2.062,1.778],[-2.959,1.778]],3.11);
  for(const s of sides){
    for(const [y,z,r] of drive.points.slice(-2)){
      const x=s*1.49;
      h.cyl(rim,r,r,.54,x,y,z,0,0,half,29);
      h.cyl(dark,r*.784,r*.784,.553,x,y,z,0,0,half,22);
      h.cyl(sand,r*.379,r*.379,.592,x,y,z,0,0,half,16);
      for(let j=0;j<8;j++){
        const a=tau*j/8;
        h.box(rim,.045,r*.57,.066,s*1.77,y+.53*r*Math.cos(a),z+.53*r*Math.sin(a),a);
      }
    }
    for(let j=0;j<4;j++){
      const z=-2.196+j*1.464, y=1.065+.041*j;
      h.box(sand,.464,.041,1.45,s*1.6276,y,z,0,0,-s*.156);
      for(const d of [-.543,.543]) h.box(rim,.082,.085,.105,s*1.608,y+.032,z+d);
    }
    h.box(sand,.742,.066,.752,s*1.452,1.112,2.746,.201);
    h.box(rim,.349,.196,.182,s*.846,.87,3.051);
    h.cyl(iron,.139,.141,.889,s*.638,1.356,-3.006,0,0,0,16);
    h.cyl(rim,.152,.17,.642,s*.638,1.241,-2.988,0,0,0,20);
    h.cyl(black,.115,.115,.044,s*.638,1.784,-3.006);
    for(const z of [-2.297,-1.456]){
      h.box(dark,.962,.047,.742,s*.889,1.79,z);
      for(let j=-5;j<=5;j++)h.box(rim,.946,.034,.024,s*.889,1.822,z+j*.062);
    }
    h.cyl(sand,.261,.281,.073,s*.682,1.816,1.658,0,0,0,20);
    h.box(iron,.164,.081,.098,s*.682,1.875,1.748);
    h.cyl(iron,.034,.034,3.79,s*1.595,1.408,-.187,half);
    for(const z of [-1.77,-.956,1.261])h.box(rim,.115,.222,.074,s*1.581,1.422,z);
    for(const [height,width] of [[.421,.114],[.114,.421]]){
      h.box(0xe3d9b7,.016,height,width,s*1.561,1.546,.43);
      h.box(black,.019,height-.057,width-.057,s*1.565,1.546,.43);
    }
  }
  h.sphere(rim,.189,.746,1.553,2.132);
  h.cyl(iron,.026,.041,.431,.746,1.553,2.458,half);
  h.box(rim,.498,.241,.139,-.744,1.542,2.172,-.131);
  h.box(black,.329,.045,.038,-.744,1.542,2.247,-.131);
  lamp(h,0,1.418,2.509);
  pivot(0,1.78,.168,.479,1.109,4.015,.094,tau,.32);
  t.cyl(dark,1.063,1.091,.127,0,.064,0,0,0,0,32);
  t.lathe(sand,[[.01,.096],[1.111,.096],[1.127,.143],[1.127,.92],
    [1.071,.963],[0,.963]],0,0,-.156,36,1.086);
  field.parcel(t,sand,0,.628,-1.378,1.618,.505,.47,.043);
  for(const s of sides){
    t.box(rim,.078,.336,.052,s*.633,.712,-1.616);
    t.cyl(iron,.015,.015,.38,s*.58,1.036,.391,half);
    for(const z of [.212,.57]) t.cyl(iron,.018,.018,.09,s*.58,.994,z);
    // Spare track shoes along the front of the lower hull.
    for(let j=0;j<6;j++){
      const x=s*(.08+j*.161);
      h.box(iron,.146,.366,.07,x,.778,3.015,.62);
      h.box(rim,.044,.344,.093,x,.776,3.019,.62);
    }
  }
  t.box(rim,1.65,.054,.495,0,.9,-1.382);
  t.box(sand,1.711,.794,.571,0,.508,.659);
  t.cyl(rim,.393,.393,1.561,0,.489,.967,0,0,half,22);
  t.cyl(sand,.254,.299,.562,0,.479,1.322,half,0,0,24);
  for(const s of sides){
    for(let j=-2;j<=2;j++){
      const a=j*.174;
      t.box(iron,.117,.616,.165,s*1.161*Math.cos(a),.52,1.189*Math.sin(a)-.154,0,-s*a);
      t.box(rim,.142,.239,.064,s*1.194*Math.cos(a),.54,1.223*Math.sin(a)-.154,0,-s*a);
    }
    t.cyl(black,.041,.041,.077,s*.519,.506,1.341,half);
  }
  t.cyl(sand,.336,.381,.219,-.533,1.067,-.473,0,0,0,24);
  for(let j=0;j<7;j++){
    const a=j*tau/7;
    t.box(iron,.137,.061,.083,-.533+.341*Math.sin(a),1.111,-.473+.341*Math.cos(a),0,a);
  }
  t.cyl(rim,.311,.338,.05,-.533,1.196,-.473,0,0,0,22);
  t.cyl(rim,.308,.32,.059,.526,.979,-.14,0,0,0,22);
  plates.gun(b,{...c,turret:sand,trim:rim},4.015,.094,2);
  // Tag painted steel only. Optical glass, tyres and markings stay distinct.
  for(const p of [h,t,b])for(const g of p.geos){
    const {color,uv}=g.attributes;
    if(color.getX(0)>.32 && color.getX(0)<.4)
      for(let i=0;i<uv.count;i++)uv.setX(i,80);
  }
}

// Household Cavalry reconnaissance at Driel. A short four-wheel chassis,
// high mudguards and the boxed 2-pounder mantlet of the Mk II.
function daimler({h,t,b,axle,pivot,plates,c,field}){
  for(const z of [-1.26,1.26]){
    axle(z,1.086,.493,.286);
    h.cyl(iron,.092,.092,2.15,0,.493,z,0,0,half,14);
    for(const side of sides){
      const x=side*1.084;
      h.profile(olive,[[-.714,.784],[-.421,1.049],[.462,1.049],[.726,.776],
        [.703,.728],[.429,.993],[-.398,.993],[-.687,.741]],.522,x,0,z);
      h.box(dark,.144,.091,.233,side*.881,.681,z);
    }
  }
  const {skin,section}=plates;
  skin(h,olive,[section(.334,.609,-1.542,1.476,.122,.191),
    section(.845,.901,-1.872,1.951,.21,.44),
    section(1.109,.972,-1.718,1.526,.24,.318),
    section(1.507,.764,-1.196,.815,.228,.235)],true);
  h.box(olive,.683,.217,.507,0,1.363,1.091,.47);
  h.box(black,.364,.076,.061,0,1.344,1.369,.47);
  h.box(edge,.425,.047,.175,0,1.409,1.346,.47);
  for(const s of sides){
    const x=s*.975;
    field.parcel(h,olive,x,.937,-.042,.223,.502,.874,.026);
    h.box(edge,.246,.041,.902,x,1.204,-.042);
    h.box(dark,.045,.136,.06,s*1.097,1.122,-.042);
    lamp(h,s*1.047,1.126,1.568);
    bolts(h,x,1.056,-.689,7,.218);
  }
  for(let j=0;j<8;j++) h.box(dark,.958,.095,.041,0,1.439-j*.043,-1.316-j*.058,-.68);
  pivot(0,1.507,-.143,.314,.615,1.236,.042,tau,.121);
  t.cyl(dark,.641,.664,.08,0,.04,0,0,0,0,24);
  skin(t,olive,[section(.067,.678,-.69,.677,.256,.279),
    section(.626,.531,-.601,.519,.176,.209)],true);
  t.box(edge,.671,.412,.298,0,.337,.614,-.101);
  t.box(dark,.259,.221,.164,0,.311,.777);
  t.cyl(iron,.034,.041,.446,.199,.324,.924,half);
  t.cyl(edge,.253,.273,.044,-.166,.648,-.128,0,0,0,18);
  t.box(dark,.158,.091,.102,-.166,.682,.069);
  t.cyl(iron,.007,.014,1.375,.361,1.276,-.36);
  plates.gun(b,c,1.236,.042);
}

// The 17-pounder has its own long carriage, deep shield and recoil housing.
function seventeenPounder({h,t,b,axle,pivot,plates,c,field}){
  axle(0,.911,.428,.209);
  h.cyl(iron,.087,.087,1.867,0,.428,0,0,0,half);
  h.box(olive,.848,.327,.781,0,.558,-.088);
  h.cyl(edge,.354,.402,.117,0,.768,-.061,0,0,0,22);
  for(const s of sides){
    h.box(olive,.19,.183,3.278,s*.819,.313,-1.534,-.128,-s*.287);
    h.box(dark,.443,.305,.138,s*1.267,.147,-3.093,-.312,-s*.287);
    h.box(iron,.343,.051,.461,s*1.267,.047,-3.009);
    h.cyl(edge,.126,.126,.247,s*.397,.521,-.191);
    for(let j=0;j<4;j++)
      h.box(edge,.208,.202,.049,s*(.57+.16*j),.424-j*.071,-.712-.546*j,-.128,-s*.287);
    crew(h,field,c,s*.472,0,s<0?-1.051:-1.417,true);
  }
  pivot(0,1.113,-.061,0,.184,3.73,.077,.52,.38);
  for(const s of sides){
    t.box(olive,.622,.967,.035,s*.48,-.05,.334,-.231);
    t.box(olive,.356,.782,.032,s*.932,-.113,.236,-.231,s*.597);
    t.box(edge,.646,.052,.084,s*.479,.421,.225,-.231);
    t.box(dark,.062,.713,.07,s*.786,-.072,.348,-.231);
    t.cyl(olive,.157,.157,.138,s*.196,-.062,.032,0,0,half,18);
    t.box(olive,.115,.321,.754,s*.209,-.134,-.192);
    for(let j=0;j<6;j++) t.cyl(edge,.017,.019,.035,s*(.206+j*.108),.344,.279,half,0,0,6);
  }
  t.box(olive,1.53,.316,.034,0,-.605,.429,.127);
  t.box(iron,.356,.329,.741,0,0,-.359);
  t.cyl(dark,.062,.066,.394,.376,.206,-.188,half);
  rim(t,.33,-.097,-.627,.166);
  plates.gun(b,c,3.73,.077,1);
  b.box(olive,.281,.153,1.293,0,-.146,.362);
  b.cyl(iron,.085,.094,1.416,0,-.174,.524,half);
}
