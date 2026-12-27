// First visible contact, packed as high and low bytes. Never filter time.
uniform sampler2D contact_map : filter_nearest, repeat_disable;
uniform vec3 contact_box = vec3(0.);
uniform float sample_number = 0.0;
float track_mask(vec2 xz) {
    if (contact_box.z <= 0.) return 0.;
    vec2 coord = (xz-contact_box.xy)/contact_box.z;
    vec3 stamp = textureLod(contact_map,coord,0.).rgb;
    float first = dot(round(stamp.rg*255.),vec2(256.,1.));
    return stamp.b * step(first,sample_number);
}
