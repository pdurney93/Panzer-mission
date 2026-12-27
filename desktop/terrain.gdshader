shader_type spatial;
render_mode diffuse_burley;
uniform sampler2D roads : filter_linear_mipmap, repeat_disable;
uniform sampler2D grass : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D mud : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D meadow_normal : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rut_normal : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
varying vec2 ground;
void vertex() {
    ground = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz;
}
void fragment() {
    vec3 mask = texture(roads, UV).rgb;
    vec2 rotated = mat2(vec2(0.8,0.6),vec2(-0.6,0.8)) * ground;
    vec3 field = mix(texture(grass,ground*0.28).rgb,texture(grass,rotated*0.137).rgb,0.44);
    vec3 soil = mix(texture(mud,rotated*0.5).rgb,texture(mud,ground*1.3).rgb,0.28);
    vec3 base = mix(field*vec3(0.82,0.92,0.79),soil,smoothstep(0.09,0.92,mask.r));
    ALBEDO = base * (1.0-0.34*mask.b) * mix(0.54,1.0,mask.g);
    vec2 detail = mix(texture(meadow_normal,ground*0.28).rg,
                      texture(rut_normal,ground*0.5).rg,mask.r)*2.0-1.0;
    vec3 bump = mat3(VIEW_MATRIX) * vec3(detail.x,0.0,-detail.y);
    NORMAL = normalize(NORMAL + 0.35*bump);
    ROUGHNESS = mix(0.96,0.56,mask.b);
}
