// Armour sections in rig coordinates (+Z forward, Y up). Emit separate
// triangles for hard edges. The existing Parts batch handles paint and wear.
export function platework(Geometry, Attribute) {
  function skin(parts, color, rings, caps = false, gap = -1, ends = null) {
    const xyz = [];
    const triangle = (a,b,c) => xyz.push(...a,...b,...c);
    const count = rings[0].length;
    for (let i=0; i<count; i++) {
      const j = (i+1)%count;
      if (ends && i === gap) {
        const [outer,top]=rings, [inner,bottom]=ends;
        triangle(outer[i],bottom[i],inner[i]);
        triangle(outer[i],inner[i],top[i]);
        triangle(outer[j],top[j],inner[j]);
        triangle(outer[j],inner[j],bottom[j]);
      }
      for (let k=1; k<rings.length; k++) {
        if (i===gap) continue;
        const a=rings[k-1], b=rings[k];
        triangle(a[i],b[i],b[j]);
        triangle(a[i],b[j],a[j]);
      }
      if (caps && i>0 && j!==0) {
        const a=rings[0], b=rings.at(-1);
        triangle(a[0],a[i],a[j]);
        triangle(b[0],b[j],b[i]);
      }
    }
    const mesh=new Geometry();
    mesh.setAttribute("position",new Attribute(new Float32Array(xyz),3));
    mesh.setAttribute("uv",new Attribute(new Float32Array(xyz.length/3*2),2));
    mesh.computeVertexNormals();
    parts.add(mesh,color);
  }

  // Horizontal section with independently clipped bow and stern corners.
  function section(y,w,rear,nose,stern,bow) {
    return [[-w+stern,y,rear],[w-stern,y,rear],[w,y,rear+stern],
      [w,y,nose-bow],[w-bow,y,nose],[-w+bow,y,nose],
      [-w,y,nose-bow],[-w,y,rear+stern]];
  }
  function inset(ring, amount, rise) {
    const mid=(ring[0][2]+ring[4][2])/2;
    return ring.map(([x,y,z])=>[x-Math.sign(x)*amount,y+rise,z-Math.sign(z-mid)*amount]);
  }
  function open(parts,c,base,top,gap=-1) {
    const inside=inset(top,.023,0);
    const floor=inset(base,.023,0);
    skin(parts,c.hull,[base,top],false,gap,[inside,floor]);
    skin(parts,c.trim,[top,inset(top,.005,.009),inside],false,gap);
    skin(parts,0x494938,[inside,floor],false,gap);
  }

  function scout(h,g,c,m8) {
    const deck=m8 ? .49:.55;
    skin(h,c.hull,[
      section(.195,.265,-.54,.53,.056,.087),
      section(.33,.375,-.642,.675,.063,.102),
      section(.405,.383,-.592,.55,.064,.094),
      section(deck,m8 ? .335:.294,-.50,m8 ? .382:.292,.051,.078)
    ],true);
    const base=section(.012,.238,-.232,.212,.073,.101);
    const top=section(m8 ? .198:.21,m8 ? .202:.166,-.19,.165,.065,.062);
    g.cyl(c.trim,.22,.22,.024,0,.012,0,0,0,0,24);
    open(g,c,base,top);
    g.cyl(0x282720,.176,.18,.014,0,.03,0,0,0,0,20);
    g.profile(c.turret,[[.135,.035],[.235,.052],[.226,.137],[.148,.181]],.19);
    g.box(c.steel,.092,.074,.203,0,.091,.057);
    for (const s of [-1,1]) {
      g.cyl(c.trim,.043,.046,.024,s*.098,.092,.188,0,0,Math.PI/2,14);
      g.cyl(0x594731,.05,.054,.021,s*.096,.069,-.072);
      g.cyl(c.steel,.012,.016,.051,s*.096,.048,-.072);
      h.box(c.trim,.029,.023,.285,s*.309,deck-.012,-.268);
    }
  }

  function finalDrive(h,c,halfWidth) {
    // Join the floor and the bogie backplates inside the track runs.
    h.profile(c.trim,[[-.54,.173],[-.487,.093],[.459,.093],[.589,.185],
      [.52,.264],[-.52,.26]],halfWidth*2);
    for(const side of [-1,1])
      for(const z of [-.324,0,.324])
        h.profile(c.steel,[[z-.084,.124],[z+.083,.124],[z+.109,.254],
          [z-.108,.254]],.092,side*halfWidth);
  }

  function destroyer(h,c) {
    finalDrive(h,c,.331);
    skin(h,c.hull,[
      section(.18,.318,-.62,.603,.034,.042),
      section(.282,.421,-.645,.664,.039,.05),
      section(.36,.427,-.617,.566,.047,.063),
      section(.495,.366,-.56,.397,.057,.073)
    ],true);
  }
  function destroyerTurret(g,c) {
    g.cyl(c.trim,.268,.28,.032,0,.016,0,0,0,0,24);
    open(g,c,section(.023,.345,-.306,.254,.05,.133),
      section(.258,.306,-.276,.208,.042,.113),4);
  }

  function howitzer(h,c,priest) {
    const w=priest ? .407:.35, deck=priest ? .478:.434;
    const rear=priest?-.645:-.55, nose=priest ? .67:.58;
    if (priest) finalDrive(h,c,.329);
    // Cast final drive housing, sloping glacis and raised sponsons.
    skin(h,c.hull,[
      section(.145,w-.092,rear+.052,nose-.088,.035,.047),
      section(.203,w-.061,rear,nose-.019,.031,.052),
      section(.256,w-.053,rear+.006,nose,.032,.043),
      section(.303,w-.044,rear+.018,nose-.013,.036,.042),
      section(deck-.091,w+.02,rear+.036,nose-.129,.039,.055),
      section(deck,w,rear+.057,nose-.282,.041,.078)
    ],true);
    const foot=section(deck-.024,w,rear+.047,priest ? .375:.252,.048,priest ? .195:.23);
    const rim=section(priest ? .756:.711,priest ? .386:.302,rear+.087,
      priest ? .285:.158,.052,priest ? .174:.182);
    // A lowered rear loading gate and a clear opening around the gun.
    for (const i of [0,1]) rim[i][1]-=priest ? .063:.133;
    if (priest) {
      for (const i of [4,5]) {
        foot[i][0]+=.06;
        rim[i][0]+=.06;
      }
    }
    open(h,c,foot,rim,4);
    h.box(0x38372d,w*1.47,.013,.55,0,deck,-.201);
    for (const s of [-1,1]) {
      const x=s*(w+.035);
      h.profile(c.trim,[[rear,.318],[rear+.065,.35],[nose-.105,.35],
        [nose-.028,.318],[nose-.03,.339],[nose-.104,.372],
        [rear+.064,.372],[rear,.341]],.165,x,priest ? .022:0);
      h.cyl(c.trim,.043,.046,.055,s*(w-.09),.392,nose-.154,Math.PI/2);
      h.cyl(0xe1c68c,.032,.032,.012,s*(w-.09),.392,nose-.123,Math.PI/2);
      h.box(c.steel,.056,.056,.11,s*.226,.224,nose-.008);
      h.cyl(c.hub,.014,.014,.071,s*.226,.223,nose+.021,0,0,Math.PI/2);
      for(let i=0;i<5;i++)
        h.cyl(c.hub,.009,.009,.025,s*(.033+i*.051),.29,nose-.004,Math.PI/2,0,0,6);
      // Two spare links with pins on each fender.
      for (const z of [-.039,.029]) {
        h.box(c.track,.113,.023,.063,x,priest ? .409:.387,z);
        h.box(c.hub,.099,.013,.018,x,priest ? .424:.402,z);
      }
      h.box(c.trim,.044,.094,.029,s*.19,rim[0][1]-.082,rear+.067);
    }
    if(priest) {
      for (const side of [-1,1]) {
        h.star(c.insignia,.073,side*.399,.584,-.089,side*Math.PI/2);
        h.geos.at(-1).rotateZ(-side*.067);
        h.geos.at(-1).translate(-side*.039,.028,0);
      }
      h.profile(c.hull,[[.032,.471],[.46,.467],[.35,.698],[.278,.752],[.036,.752]],.255,-.245);
      h.box(c.trim,.26,.021,.22,-.245,.762,.158);
      h.box(0x182324,.157,.033,.018,-.245,.645,.383,-.439);
      h.box(c.trim,.178,.018,.052,-.245,.672,.375,-.439);
      h.cyl(c.trim,.013,.019,.09,-.32,.765,-.05);
    }
  }

  // Spaced shield sheets with swept wings and a stepped gun aperture.
  function shield(h,c) {
    for(const s of [-1,1]) {
      for (const offset of [0,.026]) {
        const edge=[[.366,.188],[.366,.46],[.311,.53],
          [.094,.53],[.094,.412],[.062,.403],[.062,.188]];
        const face=dz=>edge.map(([x,y])=>[s*x,y,.224+offset+dz-(y-.19)*.21]);
        // Fan from below the aperture step, winding reversed on port side.
        const a=face(0),b=face(.009);
        skin(h,c.hull,s<0 ? [a,b] : [b,a],true);
      }
      h.box(c.hull,.155,.251,.022,s*.428,.32,.181,-.21,s*.67,0);
      h.box(c.trim,.156,.016,.031,s*.428,.447,.155,-.21,s*.67,0);
      h.profile(c.hull,[[-.855,.012],[-.731,.027],[-.127,.093],
        [-.057,.173],[-.217,.18],[-.817,.083]],.071);
      const trail=h.geos.at(-1);
      trail.rotateY(-s*.34);
      trail.translate(s*.167,0,0);
    }
    h.box(c.hull,.135,.081,.038,0,.224,.231,-.21);
  }
  // Concentric throat and tapered jacket with an actual recessed bore.
  // Keep the end of the crown at the muzzle datum used by fitRig.
  function gun(p,c,length,r,ports=0) {
    const tube=(color,profile)=>{
      p.lathe(color,profile.map(([x,z])=>[x*r,z*length]),0,0,0,24);
      p.geos.at(-1).rotateX(Math.PI/2);
    };
    tube(c.turret,[[0,0],[1.48,0],[1.48,.145],[1.24,.18],
      [1.21,.29],[1.09,.318],[.96,.962],[1.045,.966],[1.045,1],[.61,1]]);
    tube(0x111513,[[.61,1],[.61,.8],[0,.8]]);
    tube(c.trim,[[1.46,.052],[1.59,.061],[1.59,.083],[1.46,.092]]);
    if (ports) {
      for(let i=0;i<=ports;i++) {
        const z=1-.072*(ports-i);
        tube(c.trim,[[.96,z-.032],[1.57,z-.026],[1.57,z-.006],[1.36,z],[.99,z]]);
      }
      for(const side of [-1,1])
        p.box(c.trim,r*1.66,r*.32,length*.072*ports,0,side*r*1.14,length*(.985-.036*ports));
    }
  }
  return {skin,section,scout,destroyer,destroyerTurret,howitzer,shield,gun};
}
