# Rebuilding the close-up models

These are offline asset preparation tools. The game loads the finished buffers from the installed package. Playing, developing the renderer and building the APK require no model downloads or Python geometry libraries.

## Armour

See [credits](../../CREDITS.md) for the original models by Joanthan To and the CC BY 4.0 terms. Each line in [sources.txt](sources.txt) contains a SHA-256 digest, a short local filename and the URL of the GLB used for conversion. The registration points and material assignments depend on those exact exports.

Run in a temporary directory using Python 3.12 on Linux. Set `repo` to the absolute path of the repository.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install numpy==2.5.5 scipy==1.18.1 embreex==4.4.0
while read -r sum file url; do
  curl --fail --location "$url" --output "$file" || exit 1
  printf "%s  %s\n" "$sum" "$file" | sha256sum --check || exit 1
done < "$repo/tools/armour/sources.txt"
.venv/bin/python "$repo/tools/armour/bake.py" sherman panzer4 pershing panther
cp sherman.bin panzer4.bin pershing.bin panther.bin "$repo/media/armour/"
```

The reader handles the static indexed primitives used here. It applies the node hierarchy and removes unused lettering planes. The baker groups connected parts, locates the turret race and barrel, levels the gun and removes the rigid belts and separates the wheels by side and axle. It registers the hull and muzzle in metres against [the scale table](../../SCALE.md). The angle-weighted normals split at sharp edges. A 56-direction ray pass over the assembled model bakes short-range ambient occlusion. The shader adds paint, wear and recognition markings.

Each gzip payload starts with a little-endian uint32 byte length and a padded JSON header. The header stores vertex and index counts, pivots in metres relative to the rear and the wheel radius. For each part, store XYZ float32 positions in model units relative to its pivot, XYZ int8 normals, three uint8 values for visibility, edge wear and material, then uint16 or uint32 triangle indices. Each array is padded to four bytes. The hull, turret and gun come first. Negative X wheels precede positive X wheels. Each side has `axles` parts, with the road wheels ordered from back to front followed by the two end wheels. The `ends` entries give their heights, longitudinal positions and radii in metres. The Sherman has one extra part for its bogies. Check the installed data with `python3 tests/smoke.py` and `python3 tests/replay.py` from the repository root.

## Scenery

The sibling [scenery converter](../scenery.mjs) uses Node.js and meshoptimizer 1.3.0. Copy it to an empty working directory. Install meshoptimizer there and obtain the CC0 1K glTF exports of [Tree Small 02](https://polyhaven.com/a/tree_small_02), [Fern 02](https://polyhaven.com/a/fern_02) and [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01). Place each JSON file at `<asset-id>.gltf` alongside its referenced binary. Run `node scenery.mjs` and copy `grove.bin` to `media/`.

The runtime uses a willow bark material and leaf sprays anchored to the simplified branches. The rock uses the original 1K diffuse JPEG. The fern combines the original diffuse and opacity maps in a 512-pixel WebP.

## Sandbags and rifle

Use the download loop above with `field-kit.txt` in place of `sources.txt`. In that directory install NumPy, trimesh 5.2.6 and Pillow 13.0.0. Run `python3 "$repo/tools/armour/bake_kit.py"` and copy the resulting `kit.js` to `field/`. The script checks each input digest before selecting specific mesh nodes. Geometry positions, indices, linear shader material tags and vertex colours are packed for local use. See [the credit list](../../CREDITS.md) for attribution and changes.
