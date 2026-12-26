"""Build the offline particle atlas. Run from the repo root with NumPy, SciPy and Pillow."""

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

# Each tile integrates a different turbulent cloud. Channels store opacity,
# single-scatter lighting and projected thickness. No source images are used.
size = 144
rng = np.random.default_rng(39187)
z, y, x = np.mgrid[-1:1:96j, -1:1:144j, -1:1:144j].astype("f")
radius = np.sqrt(x * x + y * y + z * z)
atlas = np.zeros((4 * size, 4 * size, 3), np.uint8)
for i in range(16):
    noise = 0
    for scale in [4, 8, 16, 32, 64, 128]:
        grid = rng.standard_normal((scale + 1,) * 3, dtype="f")
        cloud = map_coordinates(
            grid, (np.stack([z, y, x]) + 1) * (scale * 0.5), order=1
        )
        noise += (1 - np.abs(cloud)) * (4 / scale) ** 0.67
    density = np.clip((0.61 - radius + (noise - 1.32) * 0.51) * 3, 0, 1)
    density *= np.clip((0.99 - radius) * 5, 0, 1)
    illum = np.zeros_like(density)
    for j in range(1, size):
        light = illum[:, j - 1, :] + density[:, j - 1, :]
        illum[:, j, :] = (
            0.33 * light + 0.34 * np.roll(light, 1, 1) + 0.33 * np.roll(light, 1, 0)
        )
    transmission = np.exp(-np.cumsum(density, axis=0) * 0.077)
    scatter = transmission * density
    shade = (np.exp(-illum * 0.095) * scatter).sum(0) / np.maximum(
        scatter.sum(0), 0.001
    )
    tile = np.stack(
        [1 - transmission[-1], shade, np.clip(density.sum(0) / 66, 0, 1)], axis=2
    )
    r, c = divmod(i, 4)
    atlas[r * size : (r + 1) * size, c * size : (c + 1) * size] = np.round(tile * 255)
Image.fromarray(atlas).save("field/plume.webp", lossless=True)
