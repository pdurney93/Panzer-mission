// Build a single instanced shell for each residential type. Coordinates are
// local to the lot, matching the existing roof, door and foundation kit.
export function houseShell(wall,trim,w,h,d,brick,pigment) {
  const thickness=.018, halfOpening=.042;
  const levels=brick ? [.13,.333] : [.131];
  for (const sign of [-1,1]) {
    for (const gable of [false,true]) {
      const span=gable ? d-2*thickness : w;
      function panel(a,b,bottom,top) {
        if (b<=a || top<=bottom) return;
        const centre=(a+b)/2, high=(bottom+top)/2;
        if(gable) wall.box(pigment,thickness,top-bottom,b-a,sign*(w-thickness)/2,high,centre);
        else wall.box(pigment,b-a,top-bottom,thickness,centre,high,sign*(d-thickness)/2);
      }
      let sill=.02;
      for(const y of levels) {
        const bottom=y-.06, top=y+.06;
        panel(-span/2,span/2,sill,bottom);
        const centres=gable ? [0] : y>.2 ? [-w*.318,0,w*.318] : [-w*.318,w*.318];
        let edge=-span/2;
        for(const x of centres) {
          panel(edge,x-halfOpening,bottom,top);
          edge=x+halfOpening;
        }
        panel(edge,span/2,bottom,top);
        sill=top;
      }
      panel(-span/2,span/2,sill,h);
    }
  }
  const wood=0x514234, plaster=0x7e7361;
  // Floor joists, ceiling and a staggered doorway leave a view into the
  // adjoining room without a straight sightline through opposite windows.
  for (const level of levels) {
    const base=level-.1, width=w-2*thickness, depth=d-2*thickness;
    trim.box(wood,width,.011,depth,0,base-.0055,0);
    trim.box(0x62594c,width,.008,depth,0,base+.183,0);
    trim.box(plaster,width*.61,.18,.009,-width*.195,base+.09,-.043);
    trim.box(plaster,width*.22,.18,.009,width*.39,base+.09,-.043);
    trim.box(wood,width*.17,.04,.009,width*.195,base+.16,-.043);
    trim.box(0x685949,.008,.18,depth*.48,-.068,base+.09,depth*.255);
    // Sideboard and iron stove with flue, visible through the front rooms.
    trim.box(0x483426,.101,.059,.035,-width*.316,base+.03,-.019);
    trim.box(0x89694a,.109,.005,.04,-width*.316,base+.062,-.019);
    trim.box(0x292821,.047,.072,.04,width*.34,base+.036,.014);
    trim.cyl(0x2c2925,.004,.004,.11,width*.34,base+.127,.014);
  }
}

// Project across the entire facade so opening a window doesn't reset the
// texture scale or interrupt courses on the surviving wall.
export function alignMasonry(parts,w,h,d) {
  for (const geo of parts.geos) {
    const {position,normal,uv}=geo.attributes;
    for(let i=0;i<position.count;i++) {
      const side=Math.abs(normal.getX(i))>.5;
      const u=side ? position.getZ(i)/d : position.getX(i)/w;
      const v=Math.abs(normal.getY(i))>.5 ? position.getZ(i)/d+.5 :
        (position.getY(i)-.02)/(h-.02);
      uv.setXY(i,u+.5,v);
    }
  }
}

export function houseTrim(trim,w,h,d,side,brick) {
  const z=d/2*side, iron=0x333536, pipe=0x57574e;
  // Iron strap hinges, latch, and a divided light over the door.
  for (const y of [.046,.115]) {
    trim.box(iron,.031,.003,.003,-.04,y,z+side*.026);
    trim.cyl(iron,.002,.002,.014,-.052,y,z+side*.027);
  }
  trim.box(iron,.007,.018,.002,.041,.081,z+side*.026);
  trim.box(0x987447,.014,.003,.006,.038,.085,z+side*.029);
  for(const x of [-.033,-.011,.011,.033])
    trim.box(0x745d45,.003,.044,.003,x,.145,z+side*.028);
  trim.box(0x765d45,.067,.003,.003,0,.145,z+side*.028);
  // Rainwater fittings along the eave and a jog in towards the wall.
  const x=side*(w*.5-.021), eave=h-.045;
  trim.cyl(pipe,.005,.005,w+.052,0,eave,z+side*.04,0,0,Math.PI/2,8);
  trim.cyl(pipe,.0036,.0036,.045,x,eave-.016,z+side*.024,side*Math.PI/4,0,0,8);
  trim.cyl(pipe,.0036,.0036,eave-.028,x,(eave-.036)/2,z+side*.008,0,0,0,8);
  for(const y of [.059,eave-.06])
    trim.box(iron,.013,.004,.012,x,y,z+side*.006);
  if (!brick) for(const sign of [-1,1]) {
    const shutter=sign*.263;
    for(const y of [.084,.177])
      trim.box(iron,.034,.004,.005,shutter,y,z+side*.018);
    for(const dx of [-.006,.006])
      trim.box(0x29372b,.001,.122,.001,shutter+dx,.132,z+side*.017);
  }
}

// Hinges pivot at the outer posts of each leaf. Rails and braces sit in
// the same plane, with the lower end of each brace at the hinge side.
export function barnTrim(trim,w,h,d,side) {
  const z=side*d*.5, iron=0x333233, beam=0x74563c;
  const railZ=z+side*.029;
  trim.box(0x423628,.005,.204,.008,0,.108,railZ);
  for (const hand of [-1,1]) {
    const x=hand*.062;
    for (const y of [.044,.177]) {
      trim.box(beam,.118,.012,.009,x,y,railZ);
      trim.box(iron,.052,.004,.004,hand*.102,y,z+side*.035);
      trim.cyl(iron,.003,.003,.019,hand*.13,y,z+side*.033,0,0,0,6);
    }
    trim.box(0x805f43,.011,.149,.008,x,.11,railZ,0,0,hand*.62);
    trim.box(iron,.009,.021,.003,hand*.014,.105,z+side*.036);
  }
  trim.box(0x564d3d,.048,.005,.008,0,.109,z+side*.04);
  // Louvered hayloft opening on the gable end.
  const x=w*.5*side;
  trim.box(0x231e1b,.007,.077,.093,x,h+.083,0);
  for(const dz of [-.05,.05])
    trim.box(beam,.013,.091,.008,x,h+.083,dz);
  for(let i=0;i<5;i++)
    trim.box(0x6d543f,.015,.006,.094,x+side*.008,h+.052+i*.015,0,0,0,-side*.36);
  trim.box(beam,.018,.009,.121,x,h+.04,0);
}
