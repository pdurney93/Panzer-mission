shader_type spatial;
render_mode diffuse_burley;
uniform sampler2D oxide : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D clay : source_color, filter_linear_mipmap, repeat_enable;
uniform bool paint_enabled = false;
uniform bool camouflage = false;
uniform vec3 stencil = vec3(3.22,2.23,0.316);
uniform sampler2D grime : filter_linear_mipmap, repeat_enable;
varying vec3 bind_point;
varying vec3 local;
varying vec3 face;
void vertex() {
    // Part-local samples stay attached during traverses and suspension travel.
    local = VERTEX * vec3(length(MODEL_MATRIX[0].xyz),length(MODEL_MATRIX[1].xyz),length(MODEL_MATRIX[2].xyz));
    face = NORMAL;
    bind_point = vec3(VERTEX.x*4.0, UV);
}
void fragment() {
    vec3 weights = pow(abs(normalize(face)),vec3(4.0));
    weights /= max(dot(weights,vec3(1.0)),0.001);
    vec3 stain = texture(oxide,local.yz*0.85).rgb*weights.x
        + texture(oxide,local.xz*0.85).rgb*weights.y
        + texture(oxide,local.xy*0.85).rgb*weights.z;
    vec3 earth = texture(clay,vec2(local.x+local.z,local.y)*0.48).rgb;
    float grit = smoothstep(0.1,0.38,earth.r)*(1.0-smoothstep(-0.2,0.65,local.y));
    float wear = smoothstep(0.2,0.58,stain.r);
    vec3 paint = COLOR.rgb * (0.76 + stain.g*1.3);
    ALBEDO = mix(mix(paint,stain,wear*0.33),earth,grit*0.5);
    METALLIC = mix(0.18,0.4,wear)*(1.0-grit);
    ROUGHNESS = clamp(0.75+grit*0.2-wear*0.16,0.48,0.98);
    if(paint_enabled) {
        vec3 p=bind_point;
        vec3 n=abs(normalize(face));
        vec2 plane=n.y>max(n.x,n.z) ? p.xz : (n.x>n.z ? p.zy : p.xy);
        float coat=pow(max(.001,texture(oxide,plane*.29+vec2(.3,.2)).r),.4545);
        float dusty=texture(grime,plane*.71).r;
        float mud=texture(grime,plane*.17+vec2(.1)).r;
        float polish=COLOR.g*smoothstep(.38,.65,coat);
        float dirt=clamp((.94-p.y)*.92+2.*(mud-.51)+1.2*(dusty-.5),0.,1.);
        float kind=floor(COLOR.b*255.+.5);
        vec3 plate=vec3(.115,.112,.065);
        if(camouflage) {
            vec2 q=p.zy+p.x*vec2(.51,.33);
            float dye=texture(grime,q*.145).r;
            float stripe=sin(q.x*3.+1.45*sin(q.y*3.9+q.x)+1.1*sin(q.y*4.-q.x*1.3)+dye*4.);
            plate=mix(vec3(.29,.218,.12),vec3(.091,.103,.055),smoothstep(.13,.54,stripe+(coat-.38)*1.6));
            plate=mix(plate,vec3(.134,.069,.043),smoothstep(.64,.98,-stripe+(dye-.5)*2.5));
        }
        if(kind==1.)plate=vec3(.058,.048,.039);
        if(kind==2.)plate=vec3(.025,.022,.019);
        if(kind==3.)plate=vec3(.168,.086,.038);
        vec2 st=(p.zy-stencil.xy)/stencil.z;
        float fade=smoothstep(.21,.52,coat+dusty*.25)*smoothstep(.61,.86,n.x);
        vec3 chalk=vec3(.62,.583,.505);
        if(camouflage) {
            vec2 d=abs(st);
            float bar=min(d.x,d.y);
            float edge=1.-smoothstep(.96,1.01,max(d.x,d.y));
            vec3 ink=mix(vec3(.014,.012,.009),chalk,smoothstep(.17,.215,bar));
            plate=mix(plate,ink,fade*edge*(1.-smoothstep(.32,.36,bar)));
        } else {
            float a=abs(mod(atan(st.x,st.y)+.6283185,1.256637)-.6283185);
            plate=mix(plate,chalk,fade*.85*(1.-smoothstep(.3,.32,length(st)*cos(1.256637-a))));
        }
        float fleck=texture(oxide,plane*5.81).r;
        plate=mix(plate,vec3(.23,.206,.158),clamp(polish*.38+fleck*.22,0.,1.));
        plate*=clamp(.97+(coat-.4)*1.17+(dusty-.51)*.86,.49,1.59);
        plate=mix(plate,vec3(.088,.057,.032)*(.41+1.36*dusty),.68*dirt);
        ALBEDO=plate*mix(.09,1.08,pow(clamp(COLOR.r,0.,1.),1.3));
        METALLIC=(kind==1. ? .48 : .12)*(1.-dirt);
        ROUGHNESS=clamp(.716-.34*polish+.16*(dusty-.5),.31,1.);
    }
}
