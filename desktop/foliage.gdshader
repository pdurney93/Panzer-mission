shader_type spatial;
render_mode cull_disabled, diffuse_burley;
#include "res://contact.gdshaderinc"
uniform sampler2D leaves : source_color, filter_linear_mipmap_anisotropic, repeat_disable;
uniform float cutoff = 0.4;
uniform bool grass = false;
varying vec3 tint;
void vertex() {
    vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
    float patch = sin(world.x*0.16+world.z*0.09)*cos(world.z*0.27-world.x*0.04);
    tint = mix(vec3(0.74,0.88,0.67),vec3(1.09,0.94,0.68),patch*0.5+0.5);
    if (grass) {
        // Root the grass cards in the soil and vary their silhouette per clump.
        VERTEX.y *= 0.54 + 0.18*patch;
        VERTEX.y *= 1.-.93*track_mask(world.xz);
        VERTEX.y -= 0.009;
    }
}
void fragment() {
    vec4 sample_leaf = texture(leaves,UV);
    ALPHA = sample_leaf.a;
    ALPHA_SCISSOR_THRESHOLD = cutoff;
    // Preserve volume normals on the reverse side of the leaf.
    if (!FRONT_FACING) NORMAL = -NORMAL;
    vec3 pigment = sample_leaf.rgb * mix(COLOR.rgb,vec3(1.0),0.32) * tint;
    ALBEDO = pigment;
    EMISSION = pigment * vec3(0.2,0.22,0.12);
    BACKLIGHT = pigment * 0.4;
    ROUGHNESS = 0.94;
}
