shader_type spatial;
render_mode diffuse_burley;
#include "res://contact.gdshaderinc"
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
    float broad = texture(grass,ground*0.009).g;
    float variation = smoothstep(0.05,0.56,broad);
    vec3 pasture = field * mix(vec3(0.33,0.50,0.39),vec3(0.83,0.88,0.69),variation);
    float churn = texture(mud,rotated*0.16).r;
    float road = smoothstep(0.07,0.90,mask.r + (churn-0.2)*mask.r*(1.0-mask.r));
    vec3 base = mix(pasture,soil*vec3(0.88,0.84,0.78),road);
    float rut = track_mask(ground) * (1.-smoothstep(25.,110.,length(VERTEX)));
    base = mix(base,soil*vec3(.51,.48,.43),rut*(.75+.25*churn));
    ALBEDO = base * (1.0-0.34*mask.b) * mix(0.54,1.0,mask.g);
    vec2 detail = mix(texture(meadow_normal,ground*0.28).rg,
                      texture(rut_normal,ground*0.5).rg,mask.r)*2.0-1.0;
    detail *= 1.+rut*.6;
    vec3 bump = mat3(VIEW_MATRIX) * vec3(detail.x,0.0,-detail.y);
    NORMAL = normalize(NORMAL + 0.35*bump);
    ROUGHNESS = mix(0.97,0.48,clamp(mask.b+0.15*road*churn,0.0,1.0));
}
