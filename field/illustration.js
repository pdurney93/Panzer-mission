// Pigment laid down in terrain coordinates. Fade fine marks before a pixel
// covers a whole stroke, particularly on hills viewed from a low angle.
export const strokes = `
uniform float illustrated;
float dabSeed(vec2 cell){
  vec3 a=fract(cell.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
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

export const pasture = strokes + `
vec3 landscapePaint(vec3 base,vec2 xz,float woods,float stone,float bare,float strip){
  vec2 uv=mat2(.94,.342,-.342,.94)*xz;
  uv+=.11*sin(uv.yx*1.7)+.24*sin(uv.yx*.59);
  vec2 plot=uv*vec2(.32,.53);
  plot.x+=floor(plot.y)*.41;
  float crop=dabSeed(floor(plot));
  vec2 margin=.5-abs(fract(plot)-.5);
  vec2 aa=max(fwidth(uv)*vec2(.32,.53),vec2(.008));
  float verge=1.-smoothstep(.0,.022+max(aa.x,aa.y),min(margin.x,margin.y));
  float straw=smoothstep(.33,.81,crop*.76+strip*.24);
  vec3 wash=mix(vec3(.103,.148,.046),vec3(.294,.204,.074),straw);
  wash=mix(wash,vec3(.039,.077,.043),verge*.65);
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
