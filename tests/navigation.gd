extends SceneTree

func _initialize():
    call_deferred("run")

func run():
    var viewer = load("res://main.tscn").instantiate()
    root.add_child(viewer)
    viewer.set_process(false)
    viewer.timeline.value = 1
    assert(viewer.frame == 1 and not viewer.playing)
    var director: Transform3D = viewer.camera.transform
    var lens: float = viewer.camera.fov
    viewer.toggle_camera()
    viewer.camera.position += Vector3(20,5,1)
    viewer.camera.fov = 36
    var free: Transform3D = viewer.camera.transform
    viewer.seek_frame(0)
    assert(viewer.camera.transform == free and viewer.camera.fov == 36)
    viewer.seek_frame(1)
    viewer.toggle_camera()
    assert(viewer.camera.transform == director and viewer.camera.fov == lens)
    viewer.seek_frame(999999)
    assert(viewer.frame == viewer.manifest.frames-1)
    print("PASS native seek and camera restoration")
    quit()
