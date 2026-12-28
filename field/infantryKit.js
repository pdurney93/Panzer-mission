// Cosmetic only. Use the force represented on screen, including when
// viewing Allied defenders from the German side of a campaign.
const airborne = new Set([
  "wolfheze-landing","arnhem-bridge","oosterbeek-perimeter","driel-linkup",
  "arnhem-ss-counterstroke","oosterbeek-reduction",
]);
const commonwealth = new Set([
  "carpiquet-airfield","villers-bocage","goodwood-bourguebus","mont-ormel-pocket",
]);
export function infantryKit(mission,faction) {
  if(faction==="axis")return "german";
  if(airborne.has(mission))return "airlanding";
  return commonwealth.has(mission) ? "commonwealth" : "us";
}

// No. 4 silhouette in the rifle joint's coordinates. Preserve the existing
// shoulder, grip, forehand and muzzle points as the soldier moves.
export function enfield(p) {
  const walnut=0x684029, dark=0x37281d, metal=0x32332f, blued=0x222421;
  const half=Math.PI/2;
  p.profile(walnut,[
    [-.139,-.033],[-.139,.014],[-.091,.013],[-.052,.003],
    [-.036,.013],[-.026,.009],[-.03,-.003],[-.057,-.013],
  ],.018);
  p.box(0x95805b,.019,.047,.003,0,-.009,-.139);
  p.cyl(blued,.011,.011,.009,0,.005,-.031,half);
  p.profile(walnut,[[-.029,-.005],[-.028,.013],[.267,.012],
    [.267,.002],[.142,-.001],[.068,-.007],[.006,-.01]],.019);
  p.cyl(metal,.004,.006,.243,0,.012,.1785,half,0,0,12);
  p.cyl(walnut,.009,.011,.196,0,.011,.161,half,0,0,12);
  p.box(blued,.018,.014,.084,0,.012,.012);
  p.cyl(metal,.006,.006,.072,0,.019,.011,half);
  p.box(metal,.003,.022,.013,0,.025,-.022);
  p.profile(blued,[[.002,-.007],[.042,-.006],[.037,-.03],[.007,-.024]],.015);
  p.box(metal,.004,.015,.004,0,-.012,-.015);
  p.box(blued,.005,.003,.027,0,-.019,-.011);
  p.cyl(metal,.002,.002,.019,.015,.012,-.015,0,0,half);
  p.sphere(blued,.005,.024,.011,-.015);
  for(const z of [.109,.223,.258])p.cyl(metal,.012,.012,.007,0,.008,z,half);
  for(const x of [-.006,.006])p.box(metal,.002,.012,.009,x,.021,.269);
  p.box(dark,.006,.006,.011,0,.017,.269);
  for(let j=0;j<12;j++){
    const sag=f=>-.021+.016*f-.048*Math.sin(Math.PI*f);
    const a=sag(j/12),b=sag((j+1)/12);
    p.box(0x766846,.008,.0018,Math.hypot(.026,b-a),0,(a+b)/2,
      -.09+.026*(j+.5),-Math.atan2(b-a,.026));
  }
}
