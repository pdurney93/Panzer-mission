// High-quality path only. All filters are spatial: the same frame must
// render identically even after a seek in the opposite direction.
const vertexShader = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
export const lens = {
  uniforms: {
    tDiffuse: { value: null },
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
 uniform float near,far,focus,lensScale,directed,closeBlend;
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
     float radius=clamp(.065/unit,5.,34.);
     float contact=0.;
     for(int j=0;j<9;j++){
       float t=(float(j)+.7)/9.;
       float px=1.35+radius*t*t;
       contact+=horizon(px*axis/size,z,px*unit,.095);
       axis=rotate*axis;
     }
     float blur=0.;
     if(directed>.5){
       // Leave the depth of the vehicle sharp, including the gun and nearest track.
       float circle=clamp(abs(1.-focus/z)-.38,0.,1.);
       blur=min(1.5,circle*size.y*.0018);
     }
     if(blur>.28){
       vec3 sum=rgb;
       float weight=1.;
       for(int j=0;j<10;j++){
         vec2 p=vUv+axis*sqrt((float(j)+.6)*.1)*blur/size;
         float w=smoothstep(.68,.97,linearDepth(p)/z);
         sum+=texture2D(tDiffuse,p).rgb*w;
         weight+=w;
         axis=rotate*axis;
       }
       rgb=sum/weight;
     }
     rgb*=max(.45,1.-.095*closeBlend*contact*(1.-smoothstep(1.6,3.9,z)));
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
    film: { value: 0 },
    clock: { value: 0 },
  },
  vertexShader,
  fragmentShader: `
 varying vec2 vUv;
 uniform sampler2D tDiffuse;
 uniform float film,clock;
 float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
 void main(){
   vec2 px=1./vec2(textureSize(tDiffuse,0));
   vec3 c=texture2D(tDiffuse,vUv).rgb;
   vec3 a=texture2D(tDiffuse,vUv+px*vec2(-1.,-1.)).rgb;
   vec3 b=texture2D(tDiffuse,vUv+px*vec2( 1.,-1.)).rgb;
   vec3 d=texture2D(tDiffuse,vUv+px*vec2(-1., 1.)).rgb;
   vec3 e=texture2D(tDiffuse,vUv+px).rgb;
   vec2 edge=vec2(luma(d+e-a-b),luma(a+d-b-e));
   vec2 tangent=px*clamp(edge/(min(abs(edge.x),abs(edge.y))+.055),-4.,4.);
   vec3 mid=(texture2D(tDiffuse,vUv+tangent*.28).rgb+texture2D(tDiffuse,vUv-tangent*.28).rgb)*.5;
   float mask=smoothstep(.115,.32,length(edge));
   c=mix(c,mid,mask*.68)+(c-.25*(a+b+d+e))*(film>1.5 ? .038 : .119)*(1.-mask);
   float l=luma(c);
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
