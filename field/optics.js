import { plate } from "./illustration.js";

// High-quality path only. All filters are spatial: the same frame must
// render identically even after a seek in the opposite direction.
const vertexShader = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
export const lens = {
  uniforms: {
    tDiffuse: { value: null },
    desktop: { value: 0 },
    illustrated: { value: 0 },
    zBuffer: { value: null },
    near: { value: 0.055 },
    far: { value: 175 },
    focus: { value: 0 },
    closeBlend: { value: 0 },
    directed: { value: 0 },
    lensScale: { value: 1.5 },
  },
  vertexShader,
  fragmentShader: `
 varying vec2 vUv;
 uniform float near,far,focus,lensScale,directed,closeBlend,desktop,illustrated;
 uniform sampler2D tDiffuse,zBuffer;
 float linearDepth(vec2 uv){
   float z=texture2D(zBuffer,uv).r;
   return near*far/(far-z*(far-near));
 }
 // Look for valleys in opposing depth samples. The tangent terms cancel
 // on slopes. Discontinuities well outside the physical radius are ignored.
 float horizon(vec2 d,float z,float span,float radius){
   float a=z-linearDepth(vUv+d),b=z-linearDepth(vUv-d);
   float slope=a*inversesqrt(a*a+span*span)+b*inversesqrt(b*b+span*span);
   return max(0.,slope-.065)*(1.-smoothstep(radius*.29,radius,max(abs(a),abs(b))));
 }
 void main(){
   vec2 size=vec2(textureSize(tDiffuse,0));
   float z=linearDepth(vUv);
   vec3 rgb=texture2D(tDiffuse,vUv).rgb;
   if(focus>0.){
     float random=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
     float angle=random*6.283;
     vec2 axis=vec2(cos(angle),sin(angle));
     mat2 rotate=mat2(-.73737,.67549,-.67549,-.73737);
     float unit=z/(size.y*lensScale);
     float span=mix(.065,.38,desktop*(1.-closeBlend));
     float radius=clamp(span/unit,4.,42.);
     float contact=0.;
     for(int j=0;j<9;j++){
       float t=(float(j)+.7)/9.;
       float px=1.35+radius*t*t;
       contact+=horizon(px*axis/size,z,px*unit,span*1.7);
       axis=rotate*axis;
     }
     float blur=0.;
     if(illustrated<.5 && (directed>.5 || desktop*closeBlend>.8)){
       // Leave the depth of the vehicle sharp, including the gun and nearest track.
       float circle=clamp(abs(1.-focus/z)-.39,0.,1.);
       blur=min(1.5+desktop*1.1,circle*size.y*(.0018+desktop*.0014));
     }
     if(blur>.28){
       vec3 sum=rgb;
       float weight=1.;
       for(int j=0;j<16;j++){
         vec2 p=vUv+axis*sqrt((float(j)+.6)/16.)*blur/size;
         float sampleZ=linearDepth(p);
         float w=max(smoothstep(.68,.97,sampleZ/z),desktop*smoothstep(focus*2.,focus*4.,sampleZ));
         // A thin branch should not borrow the full brightness of the sky.
         // Only reject much more distant samples on the far side of focus.
         float background=smoothstep(1.3,2.3,z/max(focus,.001));
         w*=1.-.94*background*smoothstep(1.6,3.5,sampleZ/z);
         sum+=texture2D(tDiffuse,p).rgb*w;
         weight+=w;
         axis=rotate*axis;
       }
       rgb=sum/weight;
     }
     float strength=mix(.095*closeBlend*(1.-smoothstep(1.6,3.9,z)),.102+.029*closeBlend,desktop);
     rgb*=max(.43,1.-strength*contact);
     // Haze belongs in scene fog. A depth overlay here would also
     // tint transparent smoke the colour of the distant trees behind it.
     rgb+=closeBlend*vec3(.005,.005,.004)*smoothstep(0.,3.,z);
   }
   // Keep a non-finite sample at the edge of a subpixel branch from
   // propagating to neighbouring pixels through the bloom pyramid.
   if(any(isnan(rgb))||any(isinf(rgb))) rgb=vec3(.032,.029,.018);
   rgb=clamp(rgb,vec3(0.),vec3(16.));
   gl_FragColor=vec4(rgb,1.);
 }
 `,
};
export const finish = {
  uniforms: {
    tDiffuse: { value: null },
    desktop: { value: 0 },
    film: { value: 0 },
    illustrated: { value: 0 },
    acrylic: { value: 0 },
    clock: { value: 0 },
  },
  vertexShader,
  fragmentShader: `
 varying vec2 vUv;
 uniform sampler2D tDiffuse;
 uniform float film,clock,desktop,acrylic,illustrated;
 float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
 ${plate}
 // An elongated four-sector Kuwahara filter. Choose the quiet side
 // of a contour to carry the colour without smearing a gun into the sky.
 vec3 paint(vec3 centre, vec2 px, vec2 edge) {
   vec2 p=gl_FragCoord.xy;
   float grain=fract(52.982*fract(dot(floor(p),vec2(.06711,.005837))));
   float fibre=sin(p.x*2.25+.4*sin(p.y*.5))*sin(p.y*2.13);
   float drag=sin(p.x*.074+p.y*.135+sin(p.y*.27)+3.*sin(p.x*.032+p.y*.041))
             *cos(p.y*.094-p.x*.049+1.7*cos(p.y*.13));
   float angle=.48+.43*drag+.15*sin(p.x*.38-p.y*.28);
   vec2 axis=vec2(cos(angle),sin(angle));
   if(length(edge)>.08) axis=normalize(edge);
   vec2 span=px*clamp(.00235/px.y,1.3,3.8);
   mat2 brush=mat2(span*axis*1.55,span*vec2(-axis.y,axis.x)*.84);
   vec3 pigment=vec3(0.);
   float total=0.;
   for(int k=0;k<4;k++){
     vec2 signDir=vec2(k<2?-1.:1.,(k==0||k==2)?-1.:1.);
     vec3 sum=centre;
     float square=dot(centre,centre);
     for(int j=1;j<9;j++){
       vec2 offset=vec2(j%3,j/3)*signDir;
       vec3 sampleRGB=texture2D(tDiffuse,vUv+brush*offset).rgb;
       sum+=sampleRGB;
       square+=dot(sampleRGB,sampleRGB);
     }
     sum/=9.;
     float variance=max(0.,square/9.-dot(sum,sum));
     float w=1./(1.+145.*variance);
     pigment+=sum*w*w;
     total+=w*w;
   }
   vec3 c=mix(pigment/total,centre,.13+.25*smoothstep(.26,.71,length(edge)));
   float l=luma(c);
   vec3 cool=vec3(.072,.108,.149),warm=vec3(1.,.918,.754);
   vec3 glaze=mix(cool,warm,smoothstep(.06,.9,l));
   c=mix(vec3(l),c,1.44);
   c=mix(c,glaze,.24)+vec3(.015,.008,-.003);
   c+=.013*drag+.013*fibre+.037*(grain-.5);
   return c;
 }
 void main(){
   vec2 px=1./vec2(textureSize(tDiffuse,0));
   vec3 c=texture2D(tDiffuse,vUv).rgb;
   vec3 a=texture2D(tDiffuse,vUv+px*vec2(-1.,-1.)).rgb;
   vec3 b=texture2D(tDiffuse,vUv+px*vec2( 1.,-1.)).rgb;
   vec3 d=texture2D(tDiffuse,vUv+px*vec2(-1., 1.)).rgb;
   vec3 e=texture2D(tDiffuse,vUv+px).rgb;
   vec2 edge=vec2(luma(d+e-a-b),luma(a+d-b-e));
   if(illustrated>.5){
     c=illustrate(c,luma(.25*(a+b+d+e)));
   }else{
     vec2 tangent=px*clamp(edge/(min(abs(edge.x),abs(edge.y))+.055),-4.,4.);
     vec3 mid=(texture2D(tDiffuse,vUv+tangent*.28).rgb+texture2D(tDiffuse,vUv-tangent*.28).rgb)*.5;
     float mask=smoothstep(.115,.32,length(edge));
     c=mix(c,mid,mask*.68)+(c-.25*(a+b+d+e))*(film>0.5 ? .029 : .105)*(1.-mask);
   }
   float l=luma(c);
   if(desktop>.5){
     float close=clamp(film,0.,1.);
     // Compress the shoulder gently, preserve dark painted steel and tint
     // indirect light with the sky. No temporal grain on fine foliage.
     if(acrylic>.5 && illustrated<.5) {c=paint(c,px,edge);l=luma(c);}
     c=mix(vec3(l),c,.96);
     c+=vec3(-.012,.004,.018)*(1.-smoothstep(.14,.54,l))*close;
     c+=vec3(.021,.004,-.015)*smoothstep(.49,.97,l)*close;
     // Ease the toe in close views so shaded fabric and bark retain detail.
     c=(c-.39)*(1.074-.049*close)+.405;
     c+=vec3(.012,.014,.017)*close*(1.-smoothstep(.025,.22,l));
     c-=.095*smoothstep(.79,1.18,c)*close;
     vec2 q=vUv-.5;
     c*=1.-(.06+.16*close)*smoothstep(.04,.57,dot(q,q));
     gl_FragColor=vec4(clamp(c,0.,1.),1.);
     return;
   }
   if(film>1.5){
     // Grade the exposed frame. Keep colour in flames and bare metal,
     // cool the toe of the curve and roll off the bright sky.
     float warm=smoothstep(.13,.55,c.r-c.b);
     c=mix(vec3(l),c,.76+.27*warm);
     c=(c-.37)*1.13+.371;
     c+=vec3(-.015,.011,.035)*(1.-smoothstep(.19,.62,l));
     c+=vec3(.037,.014,-.027)*smoothstep(.46,.97,l);
     c=.038+.942*clamp(c,0.,1.);
     vec2 q=vUv-.5;
     c*=1.-.29*smoothstep(.06,.57,dot(q,q));
     float n=fract(52.982*fract(dot(gl_FragCoord.xy+floor(clock*24.),vec2(.06711,.005837))));
     gl_FragColor=vec4(c+(n-.5)*.014,1.);
     return;
   }
   c=mix(vec3(l),c,.94-.09*film);
   c=clamp((c-.35)*1.065+.35,0.,1.);
   c+=vec3(.015,.012,.012)+vec3(.003,.002,-.001)*l;
   float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
   vec2 r=vUv-.5;
   c*=1.-(.11+.11*film)*smoothstep(.12,.58,dot(r,r));
   gl_FragColor=vec4(c+(noise-.5)*.012*film,1.);
 }
 `,
};
