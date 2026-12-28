// Historical equipment for the 1944 missions. See docs/1944-forces.md for
// sources, conversions, tactical estimates and the limits of the model.
const tank=["commander","driver","gunner","loader","radio"];
const gunTeam=["commander","gunner","loader","assistant","ammunition"];
const medium={front:91,side:38,rear:38};

// Normalize test plate thickness to a line-of-sight rating once. Ranges
// are metres. The three abstract bands sample the same curve.
const oblique30=(points)=>points.map(([d,mm])=>[d,Math.round(mm/Math.cos(Math.PI/6))]);
const yards=(ratings)=>oblique30(ratings.map((v,i)=>[(i+1)*457.2,v]));
const seventeen=yards([140,130,120,111]);
const seventyFive=yards([66.04,60.96,55.88,50.8]);
const specs={
  airborneJeep:{
    name:"Airborne reconnaissance Jeep",shortName:"Jeep",cls:"recon",method:"wheel",
    maxMovement:8,maxAmmo:10,spotting:6,range:2,initiative:7,
    hardAttack:0,softAttack:6,defense:1,closeDefense:2,
    dimensions:[3.33,1.575,3.33,1.08],tonnes:1.4,march:10,
    crew:["driver","gunner"],direct:400,velocity:744,
    penetration:[[0,0],[400,0]],
  },
  daimler:{
    name:"Daimler armoured car",shortName:"Daimler",cls:"recon",method:"wheel",
    maxMovement:7,maxAmmo:7,spotting:6,range:3,initiative:7,
    hardAttack:4,softAttack:4,defense:3,closeDefense:3,
    dimensions:[3.96,2.69,3.96,1.51],tonnes:7.63,march:9,
    crew:["commander","driver","gunner"],direct:700,velocity:808,ap:.8,
    armour:{front:16,side:12,rear:8},penetration:yards([51,42,33]),
  },
  sixPounder:{
    name:"Airborne QF 6-pounder",shortName:"6-pdr",cls:"antiTank",method:"leg",
    maxMovement:2,maxAmmo:10,spotting:4,range:4,initiative:6,
    hardAttack:10,softAttack:3,defense:4,closeDefense:5,
    dimensions:[4.89,1.85,4.89,.8],tonnes:1.14,march:1.65,
    crew:gunTeam,direct:1000,velocity:821,ap:.8,penetration:yards([85,74,63]),
  },
  seventeenPounder:{
    name:"Airlanding QF 17-pounder",shortName:"17-pdr",cls:"antiTank",method:"leg",
    maxMovement:1,maxAmmo:9,spotting:4,range:6,initiative:5,
    hardAttack:15,softAttack:4,defense:4,closeDefense:4,
    dimensions:[7.1,2.2,7.1,1.1],tonnes:2.1,march:1,
    crew:[...gunTeam,"assistant"],direct:1600,velocity:884,ap:.8,penetration:seventeen,
  },
  cromwell:{
    name:"Cromwell IV",shortName:"Cromwell",cls:"tank",method:"track",
    maxMovement:6,maxAmmo:9,spotting:4,range:4,initiative:7,
    hardAttack:8,softAttack:7,defense:6,closeDefense:5,
    dimensions:[6.35,2.91,6.42,1.67],tonnes:28,march:8,
    crew:tank,direct:1100,velocity:619,ap:.45,
    armour:{front:62,side:32,rear:32},penetration:seventyFive,
  },
  shermanUK:{
    name:"Sherman 75 mm",shortName:"Sherman",cls:"tank",method:"track",
    maxMovement:5,maxAmmo:12,spotting:4,range:4,initiative:6,
    hardAttack:8,softAttack:7,defense:7,closeDefense:5,
    dimensions:[6.274,2.667,6.274,1.82],tonnes:32,march:6.5,
    crew:tank,direct:1100,velocity:619,ap:.45,armour:medium,penetration:seventyFive,
  },
  firefly:{
    name:"Sherman Firefly",shortName:"Firefly",cls:"tank",method:"track",
    maxMovement:5,maxAmmo:10,spotting:4,range:6,initiative:6,
    hardAttack:15,softAttack:5,defense:7,closeDefense:4,
    dimensions:[6.45,2.667,7.849,1.82],tonnes:32.7,march:6.2,
    crew:["commander","driver","gunner","loader"],direct:1600,velocity:884,ap:.7,
    armour:medium,penetration:seventeen,
  },
  sexton:{
    name:"Sexton 25-pounder",shortName:"Sexton",cls:"artillery",method:"track",
    maxMovement:4,maxAmmo:11,spotting:1,range:8,initiative:2,
    hardAttack:4,softAttack:9,defense:2,closeDefense:2,
    dimensions:[5.78,2.715,5.865,1.49],tonnes:25.86,march:6,
    crew:[...gunTeam,"driver"],velocity:518,ap:0,
    armour:{front:19,side:13,rear:13},penetration:[[0,0],[1000,0]],
  },
  tiger:{
    name:"Tiger I",shortName:"Tiger",cls:"tank",method:"track",
    maxMovement:4,maxAmmo:12,spotting:4,range:6,initiative:6,
    hardAttack:13,softAttack:9,defense:11,closeDefense:5,
    dimensions:[6.316,3.72,8.45,1.78],tonnes:57,march:5,
    crew:tank,direct:1500,velocity:773,ap:.5,
    armour:{front:101,side:80,rear:80},
    penetration:oblique30([[100,120],[500,110],[1000,100],[1500,91],[2000,84]]),
  },
};
export const periodUnits=Object.fromEntries(Object.entries(specs).map(([key,s])=>[key,{key,...s}]));
export function periodValues(field){
  return Object.fromEntries(Object.entries(specs).filter(([,s])=>s[field]!==undefined)
    .map(([key,s])=>[key,s[field]]));
}
