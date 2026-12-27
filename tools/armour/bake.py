"""Bake local GLBs into the offline armour buffers. See README.md."""

import gzip
import json
import struct
import sys

import numpy as np
from mesh import load
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from embreex import rtcore_scene
from embreex.mesh_construction import TriangleMesh


def unpack(id):
    pts, tri, mats, ids = [], [], [], []
    count = 0
    for idx, mt, v, f in load(id + ".glb"):
        if mt in (
            "pantcross",
            "pantdecal1",
            "pantdecal2",
            "PZcruz",
            "m4-name",
            "texto",
        ):
            continue
        pts.append(v)
        tri.append(f + count)
        mats.extend([mt] * len(f))
        ids.extend([idx] * len(f))
        count += len(v)
    v, indices = np.unique(np.vstack(pts).round(1), axis=0, return_inverse=True)
    f = indices.ravel()[np.vstack(tri)]
    n = len(v)
    rows = f.ravel()
    cols = f[:, [1, 2, 0]].ravel()
    count, labels = connected_components(
        coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(n, n)), directed=False
    )
    lo = np.full((count, 3), np.inf)
    hi = -lo
    np.minimum.at(lo, labels, v)
    np.maximum.at(hi, labels, v)
    k = labels[f[:, 0]]
    return v, f, np.array(mats), np.array(ids), lo, hi, k


# World-space registration points in each exporter's units, measured at
# track contact, hull ends, turret race, trunnions and muzzle face.
# Width includes the side screens on the Ausf H.
models = {
    "sherman": (
        "4fc8d1",
        (-315, -2210.8, -8327.2),
        (2.667 / 9019, 2.94 / 9429, 6.274 / 20318.5),
        (3560, 1970),
        (4693, 5510, 4693, 11503.5, 6.274),
        (-1165, 834, [-3558, -770, 1175, 3963, 5958, 8745]),
    ),
    "panzer4": (
        "6bf5b3",
        (-998, -845.5, -4154.8),
        (3.29 / 4063.5, 2.68 / 3515, 5.92 / 7515.6),
        (1285, -173),
        (1841, 1400, 2254, 4862.95, 7.02),
        (-456, 296, [-2599, -1960, -1322, -683, -45, 593, 1232, 1870]),
    ),
    "pershing": (
        "5eec91",
        (-741.75, -881, -5451.2),
        (3.51 / 4886, 2.781 / 4019, 6.337 / 9125.2),
        (1459, -625),
        (2257, 1840, 2688, 6698.4, 8.649),
        (-249, 479, [-3406, -2338, -1271, -204, 863, 1930]),
    ),
    "panther": (
        "b46935",
        (-2, -606.8, -2184.7),
        (3.42 / 2154, 2.99 / 1919, 6.87 / 4245.7),
        (630, -152),
        (847, 790, 847, 3306.4, 8.66),
        (-320, 245, [-1182, -847, -524, -183, 143, 486, 833, 1166]),
    ),
}


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=1)[:, None], 1.0e-12)


def bake(model):
    id, datum, scale, race, gun, axles = models[model]
    v, f, mat, ids, lo, hi, k = unpack(id)
    x, y, z = lo[k].T
    X, Y, Z = hi[k].T
    gy, gz, ty, tz, length = gun
    if model == "sherman":
        turret = ((ids >= 42) & (ids <= 49)) | (y > 5700)
    if model == "panzer4":
        turret = (
            (y >= 1240)
            & (z >= -2340)
            & (np.abs((X + x) / 2 + 998) < 1490)
            & ((Y > 1370) | (Z < 950))
        )
    if model == "pershing":
        turret = (
            (y >= 1345) & (z >= -2840) & ((Y > 1620) | np.isin(ids, [2, 16, 17, 18]))
        )
    if model == "panther":
        turret = (y >= 585) & (z >= -1090) & (np.abs((X + x) / 2) < 800) & (Y > 669)
    # Leave the fixed mantlet on the turret.
    barrel = (
        turret
        & (Z >= gz + 0.06 / scale[2])
        & (z >= gz - 0.38 / scale[2])
        & (np.abs((X + x) / 2 - datum[0]) < 0.18 / scale[0])
        & (y < gy + 0.4 / scale[1])
        & (Y > gy - 0.15 / scale[1])
    )
    part = np.where(barrel, 2, np.where(turret, 1, 0))
    wy, radius, ax = axles
    pivots = [
        [0, 0],
        [*(np.array(race) - datum[1:]) * scale[1:]],
        [*(np.array([gy, gz]) - datum[1:]) * scale[1:]],
    ]
    for i, wz in enumerate(ax):
        wheel = (
            (np.abs((y + Y) / 2 - wy) < radius * 0.14)
            & (np.abs((z + Z) / 2 - wz) < radius * 0.14)
            & (Y - y < 2.2 * radius)
            & (Z - z < 2.2 * radius)
            & (np.abs((x + X) / 2 - datum[0]) > 0.265 * np.ptp(v[:, 0]))
        )
        part[wheel] = i + 3
        pivots.append([*(np.array([wy, wz]) - datum[1:]) * scale[1:]])
    # Remove the original rigid belts, retaining spare shoes carried on deck.
    # The Panzer IV has a second continuous strip beneath the separate shoes.
    if model == "sherman":
        belt = (ids >= 28) & (ids <= 34)
    elif model == "panzer4":
        belt = ((ids >= 59) & (ids <= 66) & (Y < 640)) | (
            (mat == "wire_086086086") & (Y < 640) & (Z - z > 6000))
    elif model == "pershing":
        belt = (mat == "TRACKS") & (Y < 1400)
    else:
        belt = (mat == "CHAIN") & (Y < 200)
    # Rear and front wheel centres and working radii measured in metres.
    ends = {
        "sherman": [(0.716, 0.722, 0.286), (0.739, 5.677, 0.35)],
        "panzer4": [(0.654, 0.57, 0.337), (0.721, 5.316, 0.39)],
        "pershing": [(0.707, 0.654, 0.347), (0.94, 5.794, 0.334)],
        "panther": [(0.689, 0.964, 0.30), (0.751, 6.25, 0.416)],
    }[model]
    cx = ((x + X) / 2 - datum[0]) * scale[0]
    cy = ((y + Y) / 2 - datum[1]) * scale[1]
    cz = ((z + Z) / 2 - datum[2]) * scale[2]
    for ey, ez, er in ends:
        # Include studs and spokes. Exclude the final drive housing.
        rotating = ((np.abs(cx) > (0.84 if model == "sherman" else 1.04))
                    & (np.hypot(cy - ey, cz - ez) < er * 0.94)
                    & ((Y-y)*scale[1] < 2.22*er) & ((Z-z)*scale[2] < 2.22*er))
        part[rotating] = len(pivots)
        pivots.append([ey, ez])
    # Each side has its own travel on a turn.
    axle_count = len(pivots) - 3
    part[(part >= 3) & (cx > 0)] += axle_count
    pivots.extend(pivots[3:])
    if model == "sherman":
        # The M10 and M7 also use the Sherman suspension trucks.
        bogies = (part == 0) & (np.abs(cx) > 0.76) & (cy < 1.09) & (ids < 28)
        part[bogies] = len(pivots)
        pivots.append([0, 0])
    part[belt] = -1
    metal = np.isin(
        mat,
        [
            "m4-grey",
            "m4-metal",
            "m4-track",
            "m4-brown2",
            "CHAIN",
            "MG34NEGR",
            "metal",
            "cable",
            "TRACKS",
            "grille",
            "PZgris",
        ],
    ) | ((mat == "wire_086086086") & (Y < 600))
    rubber = np.isin(mat, ["rubber", "RUBBER", "m4-black", "GLASS"]) | (
        (mat == "wire_086086086") & (part >= 3)
    )
    wood = np.isin(mat, ["WOOD", "m4-mader", "m4-cajas", "MG34CLTA"])
    finish = np.select([rubber, wood, metal], [2, 3, 1], 0)
    v -= datum
    # Remove the authored elevation and register the end of the bore.
    pts = np.unique(f[part == 2])
    dist = np.maximum(0, v[pts, 2] + datum[2] - gz)
    v[pts, 1] -= dist * (ty - gy) / (tz - gz)
    v[pts, 2] += dist * ((length / scale[2] + datum[2] - gz) / (tz - gz) - 1)
    v *= scale
    a, b, c = v[f].transpose(1, 0, 2)
    nf = np.cross(b - a, c - a)
    good = np.linalg.norm(nf, axis=1) > 1e-10
    f = f[good]
    nf = unit(nf[good])
    part = part[good]
    finish = finish[good]
    # Split sharp corners. Angle weights avoid faceting along long thin bevels.
    sums = np.zeros_like(v)
    weights = np.zeros(len(v))
    for i in range(3):
        a, b, c = v[f[:, [i, (i + 1) % 3, (i + 2) % 3]]].transpose(1, 0, 2)
        angles = np.arccos((unit(b - a) * unit(c - a)).sum(1).clip(-1, 1))
        np.add.at(sums, f[:, i], nf * angles[:, None])
        np.add.at(weights, f[:, i], angles)
    smooth = unit(sums)
    hard = (smooth[f] * nf[:, None, :]).sum(2) < 0.78
    normals = np.rint(
        127 * np.where(hard[:, :, None], nf[:, None, :], smooth[f])
    ).astype("i1")
    # Bake short-range occlusion into the surface before disassembling it.
    scene = rtcore_scene.EmbreeScene()
    geometry = TriangleMesh(scene, vertices=v.astype("f"), indices=f.astype("i"))
    origins = (v + smooth * 0.003).astype("f")
    shadow = np.zeros(len(v))
    total = np.zeros_like(shadow)
    for i in range(56):
        h = (i + 0.5) / 28 - 1
        r = (1 - h * h) ** 0.5
        d = np.array([r * np.cos(2.39996 * i), h, r * np.sin(2.39996 * i)], dtype="f")
        w = np.maximum(0, (smooth * d).sum(1))
        mask = w > 0
        rays = np.tile(d, (mask.sum(), 1))
        depth = scene.run(origins[mask], rays, query="DISTANCE")
        shadow[mask] += w[mask] * np.exp(-depth / 0.36)
        total += w
    ao = 1 - shadow / np.maximum(total, 1.0e-6)
    edge = (1 - np.linalg.norm(sums, axis=1) / np.maximum(1e-8, weights)).clip(
        0, 0.45
    ) / 0.45
    print(
        model,
        "AO",
        np.percentile(ao, [5, 50, 95]),
        "parts",
        np.bincount(part[part >= 0]),
        flush=True,
    )
    meta = {"axles": axle_count, "ends": ends, "pivots": pivots, "radius": scale[1] * radius, "parts": []}
    buf = bytearray()
    for j, pivot in enumerate(pivots):
        take = part == j
        assert take.any(), j
        orig = f[take].ravel()
        raw = np.column_stack(
            [orig, normals[take].reshape(-1, 3), np.repeat(finish[take], 3)]
        ).astype("<i4")
        _, keep, index = np.unique(
            raw.view("V20").ravel(), return_index=True, return_inverse=True
        )
        verts = orig[keep]
        pos = (v[verts] - [0, *pivot]) * 0.25
        tags = np.column_stack([ao[verts] * 255, edge[verts] * 255, raw[keep, 4]])
        meta["parts"].append([len(verts), len(index)])
        for arr in [
            pos.astype("<f4"),
            raw[keep, 1:4].astype("i1"),
            np.rint(tags).astype("u1"),
            index.astype("<u4" if len(verts) > 65535 else "<u2"),
        ]:
            buf.extend(arr.tobytes())
            buf.extend(b"\0" * (-len(buf) % 4))
    data = json.dumps(meta).encode()
    data += b" " * (-len(data) % 4)
    with open(model + ".bin", "wb") as out:
        out.write(
            gzip.compress(
                struct.pack("<I", len(data)) + data + buf, compresslevel=6, mtime=0
            )
        )


if __name__ == "__main__":
    for model in sys.argv[1:] or models:
        bake(model)
