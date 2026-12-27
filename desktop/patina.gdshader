shader_type spatial;
render_mode diffuse_burley;
uniform sampler2D oxide : source_color, filter_linear_mipmap, repeat_enable;
uniform sampler2D clay : source_color, filter_linear_mipmap, repeat_enable;
varying vec3 local;
varying vec3 face;
void vertex() {
    // Part-local samples stay attached during traverses and suspension travel.
    local = VERTEX * vec3(length(MODEL_MATRIX[0].xyz),length(MODEL_MATRIX[1].xyz),length(MODEL_MATRIX[2].xyz));
    face = NORMAL;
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
}
