// Pigment laid down in terrain coordinates. Fade fine marks before a pixel
// covers a whole stroke, particularly on hills viewed from a low angle.
export const strokes = `
uniform float illustrated;
float dabSeed(vec2 cell){
  vec3 a=fract(cell.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
// Continuous colour washes beneath individual strokes.
float washNoise(vec2 p){
  vec2 cell=floor(p);
  vec2 q=fract(p);
  q=q*q*(3.-2.*q);
  return mix(mix(dabSeed(cell),dabSeed(cell+vec2(1.,0.)),q.x),
             mix(dabSeed(cell+vec2(0.,1.)),dabSeed(cell+1.),q.x),q.y);
}
float brokenStroke(vec2 coord){
  float footprint=max(length(dFdx(coord)),length(dFdy(coord)));
  coord.x+=floor(coord.y)*.618;
  vec2 q=fract(coord)*2.-1.;
  float seed=dabSeed(floor(coord));
  q.y+=.19*sin(q.x*3.+seed*9.);
  float taper=1.-smoothstep(.25,1.,dot(q,q));
  return (seed-.47)*taper*(1.-smoothstep(.36,1.1,footprint));
}
`;

// Water and ground share a grid. Interpolate distance to the bed on
// that grid so the shallows follow actual bends and bridge approaches.
export const channel = strokes + `
vec3 riverPaint(vec3 lit,vec2 p,float depth,float grazing){
  vec2 uv=mat2(.97,.24,-.24,.97)*p;
  float drift=washNoise(uv*vec2(.8,1.65));
  vec2 current=uv+vec2(.16,.12)*drift;
  float sweep=washNoise(current*vec2(2.2,6.2));
  float channel=smoothstep(.018,.164,depth+.025*(sweep-.5));
  float bank=1.-smoothstep(.002,.038,depth);
  vec3 shallow=mix(vec3(.088,.103,.059),vec3(.061,.134,.108),sweep);
  vec3 pool=mix(vec3(.026,.064,.078),vec3(.096,.182,.203),drift);
  vec3 pigment=mix(shallow,pool,channel)*(1.-.32*bank);
  vec2 rake=current+vec2(.0,.034*sweep);
  float light=brokenStroke(rake*vec2(3.,26.));
  // Wider, less frequent catches of sky remain legible from map height.
  float fleck=brokenStroke(rake*vec2(2.2,10.));
  float glint=brokenStroke(mat2(8.,-4.,1.,65.)*rake);
  float brightness=.19+.81*smoothstep(.35,.88,sweep);
  vec3 water=mix(lit,pigment,.73-.51*grazing);
  water+=vec3(.31,.37,.39)*brightness*(light*.64+.6*max(0.,glint)+.68*max(0.,fleck));
  return max(vec3(.004),water);
}
`;

export const pasture = strokes + `
vec3 landscapePaint(vec3 base,vec2 xz,float woods,float stone,float bare,float strip){
  vec2 uv=mat2(.94,.342,-.342,.94)*xz;
  uv+=.11*sin(uv.yx*1.7)+.24*sin(uv.yx*.59);
  // Vary parcel widths and row direction by field. Compute the filter
  // width before crossing a plot boundary so the seam stays continuous.
  vec2 plot=uv*vec2(.32,.53);
  float row=dabSeed(vec2(floor(plot.y),18.));
  float width=.73+.57*row;
  plot.x=plot.x*width+row*1.74;
  float crop=dabSeed(floor(plot));
  vec2 margin=.5-abs(fract(plot)-.5);
  vec2 texel=fwidth(uv);
  vec2 aa=max(texel*vec2(.32*width,.53),vec2(.008));
  float verge=1.-smoothstep(.0,.022+max(aa.x,aa.y),min(margin.x,margin.y));
  float straw=smoothstep(.33,.81,crop*.76+strip*.24);
  vec3 wash=mix(vec3(.103,.148,.046),vec3(.294,.204,.074),straw);
  // Alternating cuts in dry stubble. Use the pixel footprint to drop
  // the fine rows at distance without softening the rest of the scene.
  vec2 along=crop>.72 ? uv.yx : uv;
  vec2 footprint=crop>.72 ? texel.yx : texel;
  float drift=.021*sin(3.4*along.x+crop*11.);
  float rowPhase=(along.y+drift)*6.283*(5.+2.*row);
  float resolved=1.-smoothstep(.023,.087,footprint.y+.08*footprint.x);
  float furrow=sin(rowPhase)*.078+.042*sin(rowPhase*.5+1.37);
  wash*=1.+straw*resolved*furrow;
  float edgeCover=.33+.53*washNoise(uv*5.);
  wash=mix(wash,vec3(.039,.077,.043),verge*edgeCover);
  wash=mix(wash,vec3(.156,.124,.093),stone);
  wash=mix(wash,vec3(.054,.072,.034),woods);
  wash=mix(wash,vec3(.26,.174,.103),bare);
  vec2 rake=uv+vec2(0.,.022*sin(uv.x*5.+uv.y));
  float paint=brokenStroke(rake*vec2(3.,16.));
  paint+=.67*brokenStroke(mat2(9.,-10.,3.,36.)*rake);
  paint+=.52*brokenStroke(rake*vec2(31.,122.));
  float light=dot(base,vec3(.27,.62,.11));
  vec3 tint=mix(base,wash*clamp(.44+light*4.,.35,1.38),.62-.28*bare);
  return tint*(1.+paint*vec3(.73,.62,.41));
}
`;

// Keep the source pixel in focus. Neighbours control only the pigment
// strength, never the colour of small details like a rifle or lettering.
export const plate = `
vec3 illustrate(vec3 c,float surround){
  float y=luma(c);
  float detail=y-surround;
  // Taper the adjustment on hard edges to avoid bright sharpening halos.
  float relief=.18*detail*(1.-smoothstep(.045,.16,abs(detail)));
  float ink=smoothstep(.038,.23,-detail);
  float glint=smoothstep(.07,.35,detail);
  vec3 shade=vec3(.062,.109,.146);
  vec3 paper=vec3(1.,.934,.779);
  vec3 tone=mix(shade,paper,smoothstep(.035,.94,y));
  c=mix(vec3(y),c,1.43);
  c=mix(c,tone,.34)+vec3(.022,.017,.004);
  c=mix(c,shade,ink*.31);
  c+=paper*glint*.038+vec3(relief);
  return c;
}
`;

// A light-facing plane picks up warm pigment, while the silhouette
// catches a sliver of cool skylight. Keep cavities dark and avoid a
// uniform contour around the unit. Both armour pipelines call this.
export const figurePaint = strokes + `
vec3 figureLight(vec3 rgb,vec3 albedo,vec3 n,vec3 eye,vec2 sheet,float hard){
  float rim=1.-clamp(abs(dot(n,normalize(eye))),0.,1.);
  vec3 up=mat3(viewMatrix)*vec3(0.,1.,0.);
  float sky=smoothstep(-.32,.81,dot(n,up));
  float mark=brokenStroke(mat2(7.,-5.,1.4,27.)*sheet);
  float value=dot(rgb,vec3(.28,.57,.15));
  float retain=1.-smoothstep(.18,.56,value);
  vec3 lift=albedo*(vec3(.061,.077,.094)+sky*vec3(.26,.211,.139));
  vec3 glint=vec3(.077,.091,.101)*rim*rim*rim*(.13+.87*sky)*(.33+.67*hard);
  return rgb+(lift+glint)*retain*(1.+.52*mark);
}
`;

// The dome follows the eye. Use direction without camera translation
// so a pan or replay seek never drags clouds along with the terrain.
export const skyWash = strokes + `
varying vec3 skyRay;
uniform float sunshine;
vec3 cloudPaint(vec3 photo,vec3 fogColour){
  vec3 ray=normalize(skyRay);
  float altitude=max(0.,ray.y);
  vec2 p=ray.xz/(altitude+.24);
  p=mat2(.78,.37,-.41,1.15)*p;
  float mass=washNoise(p*1.44);
  float curl=washNoise(p*4.6+mass);
  float edge=washNoise(p*vec2(9.,16.)+curl);
  float cover=mass*.59+curl*.28+edge*.13;
  float light=smoothstep(.31,.74,cover);
  float sunward=max(dot(ray,normalize(vec3(-.82,.64,-.41))),0.);
  float stroke=brokenStroke(p*vec2(13.,71.));
  vec3 cloud=mix(vec3(.195,.248,.31),vec3(.71,.714,.65),light);
  vec3 blue=mix(vec3(.195,.317,.456),vec3(.054,.158,.32),smoothstep(.0,.54,altitude));
  float opening=smoothstep(.51,.72,1.-cover)*sunshine;
  vec3 sky=mix(cloud,blue,opening);
  sky+=vec3(.21,.16,.077)*pow(sunward,5.);
  sky+=vec3(.07,.065,.061)*stroke;
  sky=mix(sky,photo,.22+.18*sunshine);
  return mix(fogColour,sky,smoothstep(.006,.155,altitude));
}
`;
