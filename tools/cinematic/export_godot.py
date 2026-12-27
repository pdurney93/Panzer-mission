"""Convert a trusted offline capture to a local Godot replay cache."""
import argparse
import json
from pathlib import Path
import shutil
import numpy as np
from replay_io import ReplayPackage, shoe_poses

ROOT = Path(__file__).resolve().parents[2]
FIELD = ROOT / "field"
# Blender metres (x, y, z) -> Godot metres (x, z, -y).
R = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.]])


def matrices(loc, quat):
    q = np.asarray(quat, dtype=float)
    lengths = np.linalg.norm(q, axis=-1, keepdims=True)
    if np.any(lengths < 1e-8):
        raise ValueError("Invalid rotation")
    w, x, y, z = (q / lengths).T
    out = np.tile(np.eye(4), (len(q), 1, 1))
    out[:, :3, 0] = np.stack([1-2*(y*y+z*z), 2*(x*y+w*z), 2*(x*z-w*y)], -1)
    out[:, :3, 1] = np.stack([2*(x*y-w*z), 1-2*(x*x+z*z), 2*(y*z+w*x)], -1)
    out[:, :3, 2] = np.stack([2*(x*z+w*y), 2*(y*z-w*x), 1-2*(x*x+y*y)], -1)
    out[:, :3, 3] = loc
    return out


def rows(m):
    # Basis columns then origin, matching Transform3D's four Vector3 arguments.
    return np.swapaxes(m[..., :3, :], -1, -2).reshape(*m.shape[:-2], 12)


def normals(pos, triangles):
    out = np.zeros_like(pos)
    for start in range(0, len(triangles), 65536):
        tri = triangles[start:start+65536]
        a, b, c = pos[tri].transpose(1, 0, 2)
        face = np.cross(b-a, c-a)
        for col in tri.T:
            np.add.at(out, col, face)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def wheel_marks(tr, col, body, width, tracked):
    """Only join adjacent visible samples. Never interpolate through a cut."""
    centre = body[:, (0, 2), 3]
    right = body[:, (0, 2), 0].copy()
    right /= np.maximum(np.linalg.norm(right, axis=1, keepdims=True), 1e-8)
    seen = tr["visible"][:, col].astype(bool) & ~tr["wreck"][:, col].astype(bool)
    travel = np.linalg.norm(np.diff(centre, axis=0), axis=1)
    moving = (travel > .002) & (travel < 2.) & seen[1:] & seen[:-1]
    breadth = .53 if tracked else .27
    for sign in (-1, 1):
        path = centre + right * (sign * (width - breadth) / 2)
        for i in np.flatnonzero(moving):
            yield int(i+1), path[i], path[i+1], breadth


def save_marks(folder, marks, size=4096):
    """Pack first contact as a 1-based sample in two channels, with track width in B."""
    from PIL import Image, ImageDraw
    if not marks:
        return None
    ends = np.array([[a,b] for _,a,b,_ in marks]).reshape(-1,2)
    lo, hi = ends.min(axis=0)-2, ends.max(axis=0)+2
    span = max(float(max(hi-lo)), 32.)
    pixels = size/span
    img = Image.new("RGB",(size,size))
    draw = ImageDraw.Draw(img)
    # Earliest contact wins, allowing arbitrary backward seeks without state.
    for index,a,b,width in sorted(marks, key=lambda m:m[0], reverse=True):
        number = index+1
        if number>65535:
            raise ValueError("Contact map supports up to 65535 frames")
        colour = (number//256, number%256, 255 if width>.4 else 145)
        points = [tuple(np.floor((p-lo)*pixels).astype(int)) for p in (a,b)]
        draw.line(sorted(points),fill=colour,width=max(1,round(width*pixels)))
    img.save(folder/"contact.png",compress_level=2)
    return [float(lo[0]),float(lo[1]),span]


def visible(tracks, col, label):
    mask = tracks["visible"][:, col].astype(bool)
    slot, _, part = label.partition("_")
    if "figures" in tracks and slot.startswith("s") and slot[1:].isdigit():
        state = tracks["figures"][:, col, int(slot[1:])]
        mask &= state != 0
        if part in ("leftLeg", "rightLeg"):
            mask &= state == 1
        elif part.startswith(("leftLeg_", "rightLeg_")):
            mask &= state == 2
    return mask


def cells(points, size=80):
    """Group by horizontal grid so a distant instance cannot pin a whole forest."""
    keys = np.floor(points[:, [0, 2]] / size).astype(np.int32)
    order = np.lexsort((keys[:, 1], keys[:, 0]))
    split = np.flatnonzero(np.any(np.diff(keys[order], axis=0), axis=1)) + 1
    return np.split(order, split)


def friendly_camera(pkg, world, uid):
    """A fixed-bearing observation camera defined solely by an allied body."""
    unit = next((u for u in pkg.manifest["units"] if u["id"] == uid and u.get("side") == 0), None)
    if unit is None:
        raise ValueError("Select a friendly unit")
    col = int(np.flatnonzero(pkg.tracks["unit_ids"] == uid)[0])
    if not pkg.tracks["visible"][:,col].all():
        raise ValueError("Focus must be visible throughout the turn")
    pivots = pkg.manifest["templates"][unit["archetype"]]["pivots"]
    slot = next(i for i,p in enumerate(pivots) if p["label"] in ("body","hull"))
    aim = (R @ world[:,pkg.unit_pivot_flat[uid,slot]])[:,:3,3]
    # Symmetric easing suppresses suspension judder. No enemy tracking or cut lists.
    radius = max(1,round(pkg.manifest["fps"]*.16))
    kernel = np.hanning(2*radius+1)
    kernel /= kernel.sum()
    aim = np.stack([np.convolve(np.pad(a,radius,mode="edge"),kernel,"valid") for a in aim.T],axis=1)
    offset = np.array([12.,19.,25.])
    back = offset / np.linalg.norm(offset)
    right = np.cross([0,1,0],back)
    right /= np.linalg.norm(right)
    camera = np.tile(np.eye(4),(len(aim),1,1))
    camera[:,:3,:3] = np.column_stack([right,np.cross(back,right),back])
    camera[:,:3,3] = aim + offset + [0,1,0]
    return np.column_stack([rows(camera),np.full(len(aim),51.)])


def export(pkg, folder, follow_friendly=None):
    m, tr = pkg.manifest, pkg.tracks
    count = int(m["nFrames"])
    restricted = follow_friendly is not None
    world = pkg.world_pivot_matrices()
    if restricted:
        follow = friendly_camera(pkg, world, follow_friendly)
        friendly = {u["id"] for u in m["units"] if u.get("side") == 0}
    folder.mkdir(parents=True, exist_ok=False)
    data = {"version": 1, "frames": count, "fps": m["fps"], "meshes": [],
            "static": [], "moving": [], "textures": {}}
    for name in ("plume.webp", "rusty_metal_05_diff.jpg", "forest_leaves_04_diff.jpg"):
        shutil.copyfile(FIELD / name, folder / name)
    if not restricted and (pkg.path / "soundtrack.wav").is_file():
        shutil.copyfile(pkg.path / "soundtrack.wav", folder / "soundtrack.wav")
    shutil.copyfile(ROOT / "CREDITS.md", folder / "CREDITS.md")
    shutil.copyfile(pkg.path / m["roadMaskFile"], folder / "roads.png")
    for key, choices in {"grass": ["leafy_grass_diff.jpg", "grass_ground_diff.jpg", "aerial_grass_rock_diff.jpg"],
                         "mud": ["brown_mud_02_diff.jpg", "forest_ground_04_diff.jpg"],
                         "meadow_normal": ["grass_ground_nor_gl.jpg"],
                         "rut_normal": ["brown_mud_02_nor_gl.jpg"]}.items():
        for name in choices:
            if (FIELD / name).is_file():
                shutil.copyfile(FIELD / name, folder / name)
                data["textures"][key] = name
                break
    with (folder / "arrays.bin").open("wb") as stream:
        def put(a, dtype="<f4"):
            arr = np.ascontiguousarray(a, dtype=dtype)
            if not np.isfinite(arr).all():
                raise ValueError("Non-finite buffer")
            ref = [stream.tell(), arr.nbytes]
            arr.tofile(stream)
            return ref

        cache = {}

        def mesh(md, info, role="prop", transform=None, model=None):
            info = info if isinstance(info, dict) else {}
            # The col stream is the wreck fallback. Live paint uses the
            # packed cavity, edge wear and material index plus bind-space UVs.
            paint = info.get("hasPatina") and md.get("pat") is not None and model
            if paint:
                info = dict(info, paintModel=model)
            key = (id(md), role, json.dumps(info, sort_keys=True))
            if key in cache:
                return cache[key]
            pos = pkg.mesh_array(md["pos"])
            tri = pkg.mesh_array(md["idx"]).reshape(-1, 3)
            if len(tri) == 0 or tri.min() < 0 or tri.max() >= len(pos):
                raise ValueError("Invalid mesh index")
            nor = pkg.mesh_array(md["nor"])
            uv = pkg.mesh_array(md["uv"]).copy()
            if not paint:
                uv[:, 1] = 1 - uv[:, 1]
            arrays = {"pos": pos, "uv": uv, "nor": normals(pos, tri) if nor is None else nor}
            color = pkg.mesh_array(md.get("pat" if paint else "col"))
            if color is not None and info.get("vertexColors"):
                arrays["color"] = np.column_stack([color, np.ones(len(pos))])
            item = {"role": role, "info": info}
            name = info.get("map") or ""
            if isinstance(name, str) and name and Path(name).name == name and (FIELD / name).is_file():
                shutil.copyfile(FIELD / name, folder / name)
                item["texture"] = name
            normal = info.get("normalMap")
            if isinstance(normal, str) and Path(normal).name == normal and (FIELD / normal).is_file():
                shutil.copyfile(FIELD / normal, folder / normal)
                item["normal"] = normal
            if role in ("terrain", "water") and len(tri) >= 100000:
                # Frustum-cull cells independently. Preserve normals at seams
                # by computing them on the complete surface before splitting.
                points = pos[tri[:, 0]] @ transform[:3, :3].T + transform[:3, 3]
                indices = []
                for group in cells(points):
                    vertices, inverse = np.unique(tri[group], return_inverse=True)
                    chunk = {**item, "idx": put(inverse.reshape(-1,3)[:,::-1], "<i4")}
                    for attr, values in arrays.items():
                        chunk[attr] = put(values[vertices])
                    indices.append(len(data["meshes"]))
                    data["meshes"].append(chunk)
                return indices
            item.update({attr: put(values) for attr, values in arrays.items()})
            item["idx"] = put(tri[:, ::-1], "<i4")
            cache[key] = len(data["meshes"])
            data["meshes"].append(item)
            return cache[key]

        root = R @ pkg.C
        for st in m["statics"]:
            transform = root @ np.array(st["worldMatrix"]).reshape(4, 4).T
            indices = mesh(st["mesh"], st["material"], st["role"], transform)
            placement = put(rows(transform))
            for index in indices if isinstance(indices,list) else [indices]:
                data["static"].append({"mesh": index, "instances": placement})
        for group in m["instancedGroups"]:
            batch = root @ np.array(group["batchMatrix"]).reshape(4, 4).T
            mats = batch @ pkg.mesh_array(group["matrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
            mats = mats[np.linalg.norm(mats[:, :3, 0], axis=1) > 1e-4]
            if not len(mats):
                continue
            parts = [mesh(part["mesh"], part["info"]) for part in group["parts"]]
            for indices in cells(mats[:, :3, 3]):
                ref = put(rows(mats[indices]))
                for part in parts:
                    data["static"].append({"mesh": part, "instances": ref})

        if restricted:
            data["perspective"] = "friendly-only"
            data["camera"] = put(follow)
        else:
            with np.load(pkg.path / "cinematography.npz") as cine:
                camera = R @ matrices(cine["eye"], cine["quat"])
                lens = cine["lens"].reshape(-1)
                if len(camera) != count or len(lens) != count or np.any(lens <= 0):
                    raise ValueError("Camera and capture do not match")
                data["camera"] = put(np.column_stack([rows(camera), np.degrees(2*np.arctan(18/lens))]))
        # Reuse only the effects produced by the visibility-filtered review.
        # Never derive a flash from a hidden unit's diagnostic transform.
        data["flashes"] = []
        data["times"] = put(tr["step_time"])
        visible_shots = [s for s in m.get("steps", []) if s["kind"] == "strike"
                         and (s.get("event") or {}).get("sourceVisible") is True]
        for fx in m.get("effects", []):
            muzzle = fx["kind"] == "muzzle"
            if restricted and (not muzzle or fx.get("seed") not in friendly):
                continue
            if not muzzle and (fx["kind"] != "explosion" or fx.get("outcome") == "miss"):
                continue
            if muzzle and not any(s["event"].get("unitId") == fx.get("seed")
                                  and abs(s["start"]+s["muzzleAt"]-fx["time"]) < 1e-4
                                  for s in visible_shots):
                continue
            point = root @ np.array([*fx["from"], 1.0])
            data["flashes"].append({"kind": fx["kind"], "pos": point[:3].tolist(), "at": fx["time"],
                                    "length": 0.064 if muzzle else 0.139,
                                    "energy": 2 if fx.get("small") else 10 if muzzle else 18})
        marks = []
        for unit in m["units"]:
            if restricted and unit.get("side") != 0:
                continue
            uid = int(unit["id"])
            col = int(np.flatnonzero(tr["unit_ids"] == uid)[0])
            template = m["templates"][unit["archetype"]]
            for slot, pivot in enumerate(template["pivots"]):
                label = pivot["label"]
                if label == "body" and unit.get("profile") and unit.get("method") != "leg":
                    body = R @ world[:, pkg.unit_pivot_flat[uid, slot]]
                    marks.extend(wheel_marks(tr, col, body, unit["profile"][1], bool(template.get("track"))))
                mask = visible(tr, col, label)
                if not mask.any() or not pivot["groups"]:
                    continue
                ids = [mesh(md, group["material"], "unit", model=unit["archetype"])
                       for group in pivot["groups"] for md in group["meshes"]]
                if not ids:
                    continue
                base = R @ world[:, pkg.unit_pivot_flat[uid, slot]]
                if label == "shoe" and template.get("track"):
                    local = np.stack([matrices(loc, quat) for loc, quat in
                                      shoe_poses(template["track"], tr["belts"][:, col], m["metre"])], axis=1)
                    poses = base[:, None] @ local @ pkg.B4
                else:
                    poses = (base @ pkg.B4)[:, None]
                # Do not write hidden transforms or wreck transitions to the
                # playback file, even for parts visible in a later shot.
                poses[~mask] = np.eye(4)
                data["moving"].append({"unit": uid, "label": label, "meshes": ids,
                                       "poses": put(rows(poses)), "count": poses.shape[1],
                                       "visible": put(mask, "u1"), "wreck": put(tr["wreck"][:, col] * mask, "u1")})
    if marks:
        data["contact"] = save_marks(folder, marks)
    (folder / "replay.json").write_text(json.dumps(data, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("output", type=Path, help="New cache directory outside the Godot project")
    parser.add_argument("--follow-friendly", type=int, metavar="ID",
                        help="Only allied motion and muzzles, no enemy tracks, original camera or sound")
    args = parser.parse_args()
    export(ReplayPackage(args.package), args.output, args.follow_friendly)
