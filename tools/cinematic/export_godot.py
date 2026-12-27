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


def export(pkg, folder):
    m, tr = pkg.manifest, pkg.tracks
    count = int(m["nFrames"])
    folder.mkdir(parents=True, exist_ok=False)
    data = {"version": 1, "frames": count, "fps": m["fps"], "meshes": [],
            "static": [], "moving": [], "textures": {}}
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

        def mesh(md, info, role="prop"):
            info = info if isinstance(info, dict) else {}
            key = (id(md), role)
            if key in cache:
                return cache[key]
            pos = pkg.mesh_array(md["pos"])
            tri = pkg.mesh_array(md["idx"]).reshape(-1, 3)
            if len(tri) == 0 or tri.max() >= len(pos):
                raise ValueError("Invalid mesh index")
            nor = pkg.mesh_array(md["nor"])
            uv = pkg.mesh_array(md["uv"]).copy()
            uv[:, 1] = 1 - uv[:, 1]
            item = {"role": role, "pos": put(pos), "uv": put(uv),
                    "nor": put(normals(pos, tri) if nor is None else nor),
                    "idx": put(tri[:, ::-1], "<i4"), "info": info}
            color = pkg.mesh_array(md.get("col"))
            if color is not None and info.get("vertexColors"):
                item["color"] = put(np.column_stack([color, np.ones(len(pos))]))
            name = info.get("map") or ""
            if isinstance(name, str) and name and Path(name).name == name and (FIELD / name).is_file():
                shutil.copyfile(FIELD / name, folder / name)
                item["texture"] = name
            cache[key] = len(data["meshes"])
            data["meshes"].append(item)
            return cache[key]

        root = R @ pkg.C
        for st in m["statics"]:
            transform = root @ np.array(st["worldMatrix"]).reshape(4, 4).T
            data["static"].append({"mesh": mesh(st["mesh"], st["material"] or {}, st["role"]),
                                   "instances": put(rows(transform))})
        for group in m["instancedGroups"]:
            batch = root @ np.array(group["batchMatrix"]).reshape(4, 4).T
            mats = batch @ pkg.mesh_array(group["matrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
            mats = mats[np.linalg.norm(mats[:, :3, 0], axis=1) > 1e-4]
            if not len(mats):
                continue
            ref = put(rows(mats))
            for part in group["parts"]:
                data["static"].append({"mesh": mesh(part["mesh"], part["info"]), "instances": ref})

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
            if not muzzle and (fx["kind"] != "explosion" or fx.get("outcome") == "miss"):
                continue
            if muzzle and not any(s["event"].get("unitId") == fx.get("seed")
                                  and abs(s["start"]+s["muzzleAt"]-fx["time"]) < 1e-4
                                  for s in visible_shots):
                continue
            point = root @ np.array([*fx["from"], 1.0])
            data["flashes"].append({"pos": point[:3].tolist(), "at": fx["time"],
                                    "length": 0.064 if muzzle else 0.139,
                                    "energy": 2 if fx.get("small") else 10 if muzzle else 18})
        world = pkg.world_pivot_matrices()
        for unit in m["units"]:
            uid = int(unit["id"])
            col = int(np.flatnonzero(tr["unit_ids"] == uid)[0])
            template = m["templates"][unit["archetype"]]
            for slot, pivot in enumerate(template["pivots"]):
                label = pivot["label"]
                mask = visible(tr, col, label)
                if not mask.any() or not pivot["groups"]:
                    continue
                ids = [mesh(md, group["material"], "unit")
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
                data["moving"].append({"unit": uid, "label": label, "meshes": ids,
                                       "poses": put(rows(poses)), "count": poses.shape[1],
                                       "visible": put(mask, "u1"), "wreck": put(tr["wreck"][:, col], "u1")})
    (folder / "replay.json").write_text(json.dumps(data, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("output", type=Path, help="New cache directory outside the Godot project")
    args = parser.parse_args()
    export(ReplayPackage(args.package), args.output)
