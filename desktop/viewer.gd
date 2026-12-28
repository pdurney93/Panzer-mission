extends Node3D

# Frame indices are zero based internally. Diagnostic output uses capture frames.
var folder: String
var manifest: Dictionary
var stream: FileAccess
var textures := {}
var contact_materials: Array[ShaderMaterial] = []
var meshes: Array[ArrayMesh] = []
var tracks := []
var flashes := []
var smoke := []
var sound: AudioStreamPlayer
var economy := false
var times: PackedFloat32Array
var camera: Camera3D
var cameras: PackedFloat32Array
var frame := -1
var seconds := 0.0
var playing := true
var benchmark := false
var iteration := 0
var samples := []
var stamp := 0
var peak_memory := 0
var wreck_material := StandardMaterial3D.new()
var status: Label
var timeline: HSlider
var detached := false
var looking := false
var output := ""
var capture_frames: Array[int] = []
var rates := [0.25, 0.5, 1.0, 2.0, 4.0]
var rate := 2
var started := Time.get_ticks_msec()

func _ready():
    var args := OS.get_cmdline_user_args()
    if args.is_empty():
        push_error("Pass the absolute cache directory after --")
        get_tree().quit(2)
        return
    folder = args[0]
    benchmark = args.has("--benchmark")
    var parsed = JSON.parse_string(FileAccess.get_file_as_string(folder.path_join("replay.json")))
    stream = FileAccess.open(folder.path_join("arrays.bin"), FileAccess.READ)
    if not parsed is Dictionary or parsed.get("version") != 1 or not stream:
        push_error("Missing or unsupported replay cache")
        get_tree().quit(2)
        return
    manifest = parsed
    economy = args.has("--performance")
    if economy:
        get_viewport().msaa_3d = Viewport.MSAA_DISABLED
        RenderingServer.directional_shadow_atlas_set_size(1536, true)
    sound = AudioStreamPlayer.new()
    add_child(sound)
    var wav := folder.path_join("soundtrack.wav")
    if not benchmark and not args.has("--capture") and FileAccess.file_exists(wav):
        sound.stream = AudioStreamWAV.load_from_file(wav)
    camera = Camera3D.new()
    status = Label.new()
    setup_light()
    add_child(camera)
    camera.keep_aspect = Camera3D.KEEP_WIDTH
    camera.near = 0.12
    camera.far = 6000.0
    camera.current = true
    cameras = floats(manifest.camera)
    times = floats(manifest.times)
    var plume_texture := load_plumes()
    for fx in manifest.flashes:
        var light := OmniLight3D.new()
        light.light_color = Color("ffb05b")
        light.omni_range = 12.0
        light.position = Vector3(fx.pos[0],fx.pos[1],fx.pos[2])
        light.visible = false
        add_child(light)
        flashes.append(light)
        var plume := Sprite3D.new()
        if plume_texture:
            plume.texture = plume_texture
            plume.hframes = 4
            plume.vframes = 4
            plume.frame = (flashes.size()*7)%16
            plume.billboard = BaseMaterial3D.BILLBOARD_ENABLED
            plume.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
            plume.shaded = false
        plume.visible = false
        add_child(plume)
        smoke.append(plume)
    for desc in manifest.meshes:
        meshes.append(make_mesh(desc))
    wreck_material.albedo_color = Color("302e28")
    wreck_material.roughness = 0.97
    for batch in manifest["static"]:
        var poses := floats(batch.instances)
        var size := int(poses.size()/12)
        var node = make_batch(int(batch.mesh), size)
        apply_pose(node, poses, 0, size)
        var tex: String = manifest.meshes[int(batch.mesh)].get("texture","")
        if tex in ["sward.webp","fern.webp"]:
            node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
            node.visibility_range_end = 105.0 if economy else 180.0
            node.visibility_range_end_margin = 16.0
            node.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF
    for part in manifest.moving:
        var nodes := []
        for id in part.meshes:
            nodes.append(make_batch(int(id), int(part.count)))
        tracks.append({"nodes":nodes, "poses":floats(part.poses), "count":int(part.count),
            "shown":read_bytes(part.visible), "wreck":read_bytes(part.wreck)})
    stream.close()
    var hud := CanvasLayer.new()
    add_child(hud)
    hud.add_child(status)
    status.position = Vector2(18,16)
    status.add_theme_constant_override("outline_size", 5)
    status.visible = not benchmark
    status.mouse_filter = Control.MOUSE_FILTER_IGNORE
    if not benchmark and not args.has("--capture"):
        timeline = HSlider.new()
        hud.add_child(timeline)
        timeline.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
        timeline.offset_left = 22
        timeline.offset_right = -22
        timeline.offset_top = -47
        timeline.offset_bottom = -15
        timeline.max_value = int(manifest.frames)-1
        timeline.step = 1
        timeline.focus_mode = Control.FOCUS_NONE
        timeline.scrollable = false
        timeline.value_changed.connect(seek_frame)
    if benchmark or args.has("--capture"):
        DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
    if args.has("--capture"):
        var index := args.find("--capture")
        if benchmark or args.size() < index + 3 or DisplayServer.get_name() == "headless":
            push_error("Capture requires a display, output directory and 1-based frame list")
            get_tree().quit(2)
            return
        output = args[index+1]
        for token in args[index+2].split(","):
            if not token.is_valid_int() or int(token) < 1 or int(token) > int(manifest.frames):
                push_error("Invalid frame " + token)
                get_tree().quit(2)
                return
            capture_frames.append(int(token)-1)
        if DirAccess.make_dir_recursive_absolute(output) != OK:
            get_tree().quit(2)
            return
        playing = false
        status.visible = false
        capture()
    else:
        show_frame(0)
    print(JSON.stringify({"load_ms":Time.get_ticks_msec()-started,
        "gpu":RenderingServer.get_video_adapter_name(),"api":RenderingServer.get_video_adapter_api_version(),
        "driver":RenderingServer.get_current_rendering_driver_name(),
        "renderer":RenderingServer.get_current_rendering_method(),
        "resolution":str(get_viewport().size),"fps":manifest.fps,"frames":manifest.frames}))
    stamp = Time.get_ticks_usec()

func capture():
    for index in capture_frames:
        show_frame(index)
        await RenderingServer.frame_post_draw
        var path := output.path_join("frame_%06d.png" % (index+1))
        if get_viewport().get_texture().get_image().save_png(path) != OK:
            push_error("Cannot write " + path)
            get_tree().quit(2)
            return
    # Leave the Vulkan post-draw callback before closing the window.
    await get_tree().process_frame
    get_tree().quit()

func setup_light():
    var sun := DirectionalLight3D.new()
    sun.rotation_degrees = Vector3(-34,-48,0)
    sun.light_color = Color("fff2df")
    sun.light_energy = 1.35
    sun.light_angular_distance = 0.7
    sun.shadow_enabled = true
    sun.directional_shadow_max_distance = 85.0 if economy else 280.0
    if economy:
        sun.directional_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
    add_child(sun)
    var world := WorldEnvironment.new()
    var env := Environment.new()
    env.background_mode = Environment.BG_SKY
    env.sky = Sky.new()
    env.sky.sky_material = ProceduralSkyMaterial.new()
    env.tonemap_mode = Environment.TONE_MAPPER_ACES
    env.ssao_enabled = not economy
    env.ssao_radius = 1.1
    env.fog_enabled = true
    env.fog_density = 0.00095
    env.fog_light_color = Color("c4ced1")
    world.environment = env
    add_child(world)

func read_bytes(ref: Array) -> PackedByteArray:
    stream.seek(int(ref[0]))
    var bytes := stream.get_buffer(int(ref[1]))
    assert(bytes.size() == int(ref[1]))
    return bytes

func floats(ref: Array) -> PackedFloat32Array:
    return read_bytes(ref).to_float32_array()

func load_plumes() -> Texture2D:
    # The browser atlas encodes density, illumination and heat. A Sprite3D
    # expects colour and opacity. Decode once and select one billow per cue.
    var path := folder.path_join("plume.webp")
    if not FileAccess.file_exists(path):
        return null
    var img := Image.new()
    if img.load(path) != OK:
        return null
    img.convert(Image.FORMAT_RGBA8)
    var size := Vector2(img.get_size())/4.0
    for y in img.get_height():
        for x in img.get_width():
            var uv := ((Vector2(x,y)+Vector2(0.5,0.5))/size).posmod(1.0)
            var data := img.get_pixel(x,y)
            var density := data.r*(1.0-smoothstep(0.35,0.475,uv.distance_to(Vector2(0.5,0.5))))
            var value := clampf(0.27+1.19*data.g+0.17*(1.0-uv.y),0.0,1.0)
            img.set_pixel(x,y,Color(value,value,value,density))
    return ImageTexture.create_from_image(img)

func texture_for(filename: String, fallback: Color) -> Texture2D:
    var key := filename if filename != "" else fallback.to_html()
    if not textures.has(key):
        var img := Image.new()
        if filename == "" or img.load(folder.path_join(filename)) != OK:
            img = Image.create(4,4,false,Image.FORMAT_RGBA8)
            img.fill(fallback)
        img.generate_mipmaps()
        textures[key] = ImageTexture.create_from_image(img)
    return textures[key]

func bind_contact(mat: ShaderMaterial):
    if manifest.has("contact"):
        var box: Array = manifest.contact
        mat.set_shader_parameter("contact_box",Vector3(box[0],box[1],box[2]))
        mat.set_shader_parameter("contact_map",texture_for("contact.png",Color.BLACK))
        contact_materials.append(mat)

func material_for(d: Dictionary) -> Material:
    if d.role == "terrain":
        var terrain := ShaderMaterial.new()
        terrain.shader = preload("res://terrain.gdshader")
        terrain.set_shader_parameter("roads",texture_for("roads.png",Color.GREEN))
        terrain.set_shader_parameter("grass",texture_for(manifest.textures.get("grass",""),Color("727649")))
        terrain.set_shader_parameter("mud",texture_for(manifest.textures.get("mud",""),Color("796450")))
        for key in ["meadow_normal","rut_normal"]:
            terrain.set_shader_parameter(key,texture_for(manifest.textures.get(key,""),Color(0.5,0.5,1.0)))
        bind_contact(terrain)
        return terrain
    var info: Dictionary = d.info if d.info is Dictionary else {}
    if info.get("hasPatina",false) and d.has("color") and FileAccess.file_exists(folder.path_join("rusty_metal_05_diff.jpg")):
        var armour := ShaderMaterial.new()
        armour.shader = preload("res://patina.gdshader")
        armour.set_shader_parameter("oxide",texture_for("rusty_metal_05_diff.jpg",Color.GRAY))
        armour.set_shader_parameter("clay",texture_for(manifest.textures.get("mud",""),Color("796450")))
        var model: String = info.get("paintModel","")
        if not model.is_empty():
            armour.set_shader_parameter("paint_enabled",true)
            armour.set_shader_parameter("grime",texture_for("forest_leaves_04_diff.jpg",Color.GRAY))
            armour.set_shader_parameter("camouflage",model in ["panther","panzer4","wespe"])
            var marks := {"sherman":Vector3(3.22,2.23,.316),"pershing":Vector3(3.07,2.136,.32),
                "panther":Vector3(3.32,2.38,.245),"panzer4":Vector3(3.36,1.968,.236)}
            armour.set_shader_parameter("stencil",marks.get(model,Vector3(3.22,2.23,.316)))
        return armour
    var mat := StandardMaterial3D.new()
    if d.get("texture","") in ["fern.webp","bough.webp","needles.webp","sward.webp"]:
        var plant := ShaderMaterial.new()
        plant.shader = preload("res://foliage.gdshader")
        plant.set_shader_parameter("leaves",texture_for(d.texture,Color.WHITE))
        plant.set_shader_parameter("grass",d.texture == "sward.webp")
        plant.set_shader_parameter("cutoff",float(info.get("alphaTest",0.4)))
        if d.texture == "sward.webp":
            bind_contact(plant)
        return plant
    mat.vertex_color_use_as_albedo = d.has("color")
    mat.albedo_color = Color.from_string(str(info.get("color","ffffff")),Color.WHITE)
    mat.roughness = float(info.get("roughness",0.84))
    mat.metallic = float(info.get("metalness",0.0))
    if d.has("texture"):
        mat.albedo_texture = texture_for(d.texture,Color.WHITE)
        mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
    if d.has("normal") and not economy and d.role == "prop":
        mat.normal_enabled = true
        mat.normal_texture = texture_for(d.normal,Color(0.5,0.5,1))
        mat.normal_scale = 0.65
    if info.get("doubleSide",false):
        mat.cull_mode = BaseMaterial3D.CULL_DISABLED
    if info.get("alphaTest",0.0):
        mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
        mat.alpha_scissor_threshold = maxf(0.33,float(info.get("alphaTest",0.0)))
        mat.cull_mode = BaseMaterial3D.CULL_DISABLED
    if d.role == "water":
        mat.albedo_color = Color("405553")
        mat.roughness = 0.22
    if d.role == "horizon":
        mat.albedo_color = Color("656c51")
    return mat

func make_mesh(d: Dictionary) -> ArrayMesh:
    var arrays := []
    arrays.resize(Mesh.ARRAY_MAX)
    var p := floats(d.pos)
    var n := floats(d.nor)
    var uv := floats(d.uv)
    var size := int(p.size()/3)
    var vertices := PackedVector3Array()
    var normals := PackedVector3Array()
    var coords := PackedVector2Array()
    vertices.resize(size)
    normals.resize(size)
    coords.resize(size)
    for i in size:
        vertices[i] = Vector3(p[3*i], p[3*i+1], p[3*i+2])
        normals[i] = Vector3(n[3*i], n[3*i+1], n[3*i+2])
        coords[i] = Vector2(uv[2*i],uv[2*i+1])
    arrays[Mesh.ARRAY_VERTEX] = vertices
    arrays[Mesh.ARRAY_NORMAL] = normals
    arrays[Mesh.ARRAY_TEX_UV] = coords
    arrays[Mesh.ARRAY_INDEX] = read_bytes(d.idx).to_int32_array()
    if d.has("color"):
        var colors := PackedColorArray()
        var rgba := floats(d.color)
        colors.resize(size)
        for i in size:
            colors[i] = Color(rgba[4*i],rgba[4*i+1],rgba[4*i+2],rgba[4*i+3])
        arrays[Mesh.ARRAY_COLOR] = colors
    var mesh := ArrayMesh.new()
    mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
    mesh.surface_set_material(0,material_for(d))
    return mesh

func make_batch(id: int, size: int):
    if size == 1:
        var single := MeshInstance3D.new()
        single.mesh = meshes[id]
        add_child(single)
        return single
    var multi := MultiMeshInstance3D.new()
    multi.multimesh = MultiMesh.new()
    multi.multimesh.transform_format = MultiMesh.TRANSFORM_3D
    multi.multimesh.mesh = meshes[id]
    multi.multimesh.instance_count = size
    add_child(multi)
    return multi

func pose(a: PackedFloat32Array, i: int) -> Transform3D:
    return Transform3D(Vector3(a[i],a[i+1],a[i+2]),Vector3(a[i+3],a[i+4],a[i+5]),
        Vector3(a[i+6],a[i+7],a[i+8]),Vector3(a[i+9],a[i+10],a[i+11]))

func apply_pose(node, a: PackedFloat32Array, f: int, size: int):
    if size == 1:
        node.transform = pose(a,f*12)
    else:
        for j in size:
            node.multimesh.set_instance_transform(j,pose(a,(f*size+j)*12))

func show_frame(f: int):
    frame = clampi(f,0,int(manifest.frames)-1)
    for mat in contact_materials:
        mat.set_shader_parameter("sample_number",float(frame+1))
    if not detached:
        camera.transform = pose(cameras,frame*13)
        camera.fov = cameras[frame*13+12]
    for k in flashes.size():
        var fx: Dictionary = manifest.flashes[k]
        var age: float = (times[frame]-fx.at)/fx.length
        flashes[k].visible = age >= -0.0001 and age < 1.0
        if flashes[k].visible:
            flashes[k].light_energy = fx.energy * pow(1.0-age,2)
        var puff: Sprite3D = smoke[k]
        var elapsed: float = times[frame] - fx.at
        var impact: bool = fx.get("kind","") == "explosion"
        var life := 5.2 if impact else 2.6
        puff.visible = puff.texture != null and elapsed >= 0 and elapsed < life
        if puff.visible:
            var phase := elapsed / life
            var diameter := (6.8 if impact else 3.2) * sqrt(phase + 0.04)
            puff.pixel_size = diameter * puff.hframes / puff.texture.get_width()
            puff.position = flashes[k].position + Vector3(0.65*elapsed, diameter*0.36, -0.16*elapsed)
            puff.modulate = Color(0.52,0.48,0.41,0.82*(1.0-phase)) if impact else Color(0.82,0.8,0.72,0.52*(1.0-phase))
    for track in tracks:
        for node in track.nodes:
            node.visible = track.shown[frame] != 0
            if node.visible:
                apply_pose(node,track.poses,frame,track.count)
                var charred: Material = wreck_material if track.wreck[frame] else null
                if node.material_override != charred:
                    node.material_override = charred
    if timeline:
        timeline.set_value_no_signal(frame)
        refresh_status()

func refresh_status():
    var mode := "Free" if detached else "Director"
    var control := "WASD  Move    Q / E  Height    Right drag  Look    Wheel  Lens" if detached else "← →  Step    Home  Restart    [ ]  Speed    H  Hide"
    status.text = "%05.2f s     %d / %d     %sx     %s     Space  %s     F  Camera\n%s" % [
        times[frame],frame+1,manifest.frames,rates[rate],mode,"Pause" if playing else "Play",control]

func seek_frame(value: float):
    playing = false
    show_frame(roundi(value))
    seconds = frame / float(manifest.fps)

func toggle_camera():
    detached = not detached
    looking = false
    if detached:
        camera.rotation.z = 0
    show_frame(frame)

func _unhandled_input(event):
    if not detached or not timeline:
        return
    if event is InputEventMouseButton:
        if event.button_index == MOUSE_BUTTON_RIGHT:
            looking = event.pressed
        elif event.pressed and event.button_index in [MOUSE_BUTTON_WHEEL_UP,MOUSE_BUTTON_WHEEL_DOWN]:
            camera.fov = clampf(camera.fov + (-3 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 3), 12, 95)
    if event is InputEventMouseMotion and looking:
        if not (event.button_mask & MOUSE_BUTTON_MASK_RIGHT):
            looking = false
            return
        camera.rotation.y -= event.relative.x * 0.003
        camera.rotation.x = clampf(camera.rotation.x-event.relative.y*0.003,-1.55,1.55)

func move_camera(delta: float):
    var travel := Vector3(
        int(Input.is_key_pressed(KEY_D))-int(Input.is_key_pressed(KEY_A)),
        int(Input.is_key_pressed(KEY_E))-int(Input.is_key_pressed(KEY_Q)),
        int(Input.is_key_pressed(KEY_S))-int(Input.is_key_pressed(KEY_W)))
    var speed := 28.0 if Input.is_key_pressed(KEY_SHIFT) else 5.0
    camera.position += travel.normalized().rotated(Vector3.UP,camera.rotation.y) * minf(delta,0.1) * speed

func _unhandled_key_input(event):
    if benchmark or output != "" or not event.pressed or manifest.is_empty():
        return
    match event.keycode:
        KEY_BRACKETLEFT, KEY_BRACKETRIGHT:
            rate = clampi(rate + (1 if event.keycode == KEY_BRACKETRIGHT else -1), 0, rates.size()-1)
            show_frame(frame)
        KEY_SPACE:
            if not event.echo:
                playing = not playing
                refresh_status()
        KEY_F:
            if not event.echo:
                toggle_camera()
        KEY_HOME, KEY_LEFT, KEY_RIGHT:
            seek_frame(0 if event.keycode == KEY_HOME else frame + (1 if event.keycode == KEY_RIGHT else -1))
        KEY_H:
            status.visible = not status.visible
            timeline.visible = status.visible
        KEY_ESCAPE:
            get_tree().quit()

func _process(delta):
    if detached:
        move_camera(delta)
    if sound and sound.stream:
        if not playing or rate != 2 or detached:
            sound.stop()
        elif not sound.playing or absf(sound.get_playback_position()-seconds) > 0.2:
            sound.play(seconds)
    if manifest.is_empty() or not playing:
        return
    if benchmark:
        var now := Time.get_ticks_usec()
        peak_memory = maxi(peak_memory,RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED))
        samples.append((now-stamp)/1000.0)
        stamp = now
        if frame+1 >= int(manifest.frames):
            samples.sort()
            print(JSON.stringify({"pass":iteration,"median_ms":samples[int(samples.size()*0.5)],
                "p95_ms":samples[int(samples.size()*0.95)],"max_ms":samples.back(),
                "peak_video_memory_bytes":peak_memory}))
            samples.clear()
            iteration += 1
            if iteration == 2:
                get_tree().quit()
                return
            show_frame(0)
        else:
            show_frame(frame+1)
        return
    seconds = fmod(seconds+delta*rates[rate],manifest.frames/float(manifest.fps))
    var next := int(seconds*manifest.fps)
    if next != frame:
        show_frame(next)
