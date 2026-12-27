"""Bake the three licensed GLBs in field-kit.txt to a standalone kit.js."""
from pathlib import Path
from hashlib import sha256
import json

import numpy as np
import trimesh


def sandbag(mesh, vertices, rotated):
    if rotated:
        vertices = np.stack([vertices[:, 2], vertices[:, 1], -vertices[:, 0]], axis=-1)
    vertices -= (vertices.max(axis=0) + vertices.min(axis=0)) * .5
    vertices[:, 1] -= vertices[:, 1].min()
    vertices *= .30 / np.ptp(vertices, axis=0)[0]
    texture = np.array(mesh.visual.material.baseColorTexture.convert("RGB"))
    h, w = texture.shape[:2]
    a, b = mesh.visual.uv.T
    colors = texture[(-b*h).astype(int) % h, (a*w).astype(int) % w].astype(float)
    colors = colors / np.maximum(1, colors.mean(axis=0)) * [145, 128, 92]
    return vertices, colors, 16


def garand(vertices, wood):
    vertices = np.stack([-vertices[:, 2], vertices[:, 1]-191, vertices[:, 0]+143], axis=-1)
    colors = np.full(vertices.shape, [106, 62, 37] if wood else [56, 58, 51])
    return vertices * .000423, colors, 32 if wood else 64


def bake(name, source):
    positions, indices, colors, tags = [], [], [], []
    for i, mesh in enumerate(trimesh.load_scene(source).dump()):
        if name == "garand":
            if i < 5:
                continue  # Loose ammunition and en bloc clip
            pos, rgb, tag = garand(mesh.vertices.copy(), i == 10)
        else:
            if i:
                continue  # Display base
            pos, rgb, tag = sandbag(mesh, mesh.vertices.copy(), name == "bags2")
        indices.extend((mesh.faces.flatten() + len(positions)//3).tolist())
        positions.extend(np.round(pos*100000).astype(int).flatten().tolist())
        colors.extend(np.clip(rgb, 0, 255).astype(int).flatten().tolist())
        tags.extend([tag]*len(pos))
    return [positions, indices, colors, tags]


if __name__ == "__main__":
    for line in Path(__file__).with_name("field-kit.txt").read_text().splitlines():
        digest, filename, url = line.split()
        if sha256(Path(filename).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Expected the exact export from {url}")
    data = {name: bake(name, src) for name, src in (
        ("bags", "0fd1dc.glb"), ("bags2", "6ab8f2.glb"), ("garand", "71f535.glb")
    )}
    Path("kit.js").write_text(
        "// Adapted CC BY meshes. See CREDITS.md. Positions in 1e-5 model units.\n"
        "export const kit=" + json.dumps(data, separators=(",", ":")) + ";\n"
    )
