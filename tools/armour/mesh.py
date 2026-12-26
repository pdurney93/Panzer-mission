"""Read the static, indexed primitives in the four source GLBs listed in sources.txt."""

import json
import struct
import numpy as np
from scipy.spatial.transform import Rotation


def read(path):
    with open(path, "rb") as f:
        f.seek(12)
        n = struct.unpack("<I", f.read(4))[0]
        f.seek(20)
        d = json.loads(f.read(n))
        f.read(8)
        b = f.read()
    return d, b


def load(f):
    d, b = read(f)

    def acc(i):
        a = d["accessors"][i]
        v = d["bufferViews"][a["bufferView"]]
        fmt = {5126: "f", 5125: "I", 5123: "H", 5121: "B"}[a["componentType"]]
        k = {"SCALAR": 1, "VEC3": 3, "VEC2": 2, "VEC4": 4}[a["type"]]
        s = np.dtype(fmt).itemsize
        return np.ndarray(
            (a["count"], k),
            fmt,
            b,
            v.get("byteOffset", 0) + a.get("byteOffset", 0),
            strides=(v.get("byteStride", k * s), s),
        )

    out = []

    def visit(i, m):
        n = d["nodes"][i]
        t = np.eye(4)
        if "matrix" in n:
            t = np.array(n["matrix"]).reshape(4, 4).T
        else:
            t[:3, 3] = n.get("translation", [0, 0, 0])
            t[:3, :3] = Rotation.from_quat(
                n.get("rotation", [0, 0, 0, 1])
            ).as_matrix() * np.array(n.get("scale", [1, 1, 1]))
        m = m @ t
        if "mesh" in n:
            for p in d["meshes"][n["mesh"]]["primitives"]:
                pts = acc(p["attributes"]["POSITION"]) @ m[:3, :3].T + m[:3, 3]
                idx = acc(p["indices"]).reshape(-1, 3).astype(int)
                if np.linalg.det(m[:3, :3]) < 0:
                    idx = idx[:, ::-1]
                out.append((n["mesh"], d["materials"][p["material"]]["name"], pts, idx))
        for j in n.get("children", []):
            visit(j, m)

    for j in d["scenes"][0]["nodes"]:
        visit(j, np.eye(4))
    return sorted(out, key=lambda t: t[0])
