#!/usr/bin/env python3
"""Fetch CC0 Poly Haven PBR maps and pure-sky HDRIs for offline Cycles rendering.

All downloads come from Poly Haven (CC0 1.0, https://polyhaven.com/license).
Outputs are written to cinematic/assets/ and recorded in PROVENANCE.json with
SHA-256 digests and source URLs. Re-running skips files whose MD5 already matches
the Poly Haven file index, so interrupted downloads resume safely.
"""
from pathlib import Path
import hashlib
import json
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "cinematic" / "assets"
API = "https://api.polyhaven.com/files/"

TEXTURES = [
    "brown_mud_02",
    "grass_ground",
    "leafy_grass",
    "grass_path_2",
    "dirt_aerial_02",
    "forest_ground_04",
    "clay_roof_tiles_02",
    "rough_plaster_brick_02",
    "old_stone_wall_02",
    "medieval_red_brick",
    "weathered_brown_planks",
    "rusty_metal_05",
]
HDRIS = [
    "kloofendal_overcast_puresky",
    "kloofendal_misty_morning_puresky",
]
MAP_KEYS = ("Diffuse", "nor_gl", "arm")

# Verified authors (cross-checked with CREDITS.md and Poly Haven info API for HDRIs):
AUTHORS = {
    "brown_mud_02": "Rob Tuytel",
    "grass_ground": "Charlotte Baglioni",
    "leafy_grass": "Charlotte Baglioni",
    "grass_path_2": "Rob Tuytel",
    "dirt_aerial_02": "Rob Tuytel",
    "forest_ground_04": "Rob Tuytel, Rico Cilliers",
    "clay_roof_tiles_02": "Amal Kumar",
    "rough_plaster_brick_02": "Rob Tuytel",
    "old_stone_wall_02": "Charlotte Baglioni",
    "medieval_red_brick": "Rob Tuytel",
    "weathered_brown_planks": "Dimitrios Savva, Rico Cilliers",
    "rusty_metal_05": "Amal Kumar",
    "kloofendal_overcast_puresky": "Greg Zaal",
    "kloofendal_misty_morning_puresky": "Greg Zaal",
}


USER_AGENT = "IronFrontCinematicAssets/1.0 (offline-renderer; contact via repository)"


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def md5_of(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as fh:
        while True:
            chunk = fh.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def download(url: str, dest: Path, md5: str) -> None:
    if dest.exists() and md5_of(dest) == md5:
        print(f"skip (verified) {dest.name}", flush=True)
        return
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"download {url} -> {dest.name}", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as resp, tmp.open("wb") as out:
        while True:
            chunk = resp.read(1 << 20)
            if not chunk:
                break
            out.write(chunk)
    got = md5_of(tmp)
    if got != md5:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"MD5 mismatch for {dest.name}: {got} != {md5}")
    tmp.replace(dest)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    records = []

    for asset in HDRIS:
        info = fetch_json(API + asset)["hdri"]["2k"]["hdr"]
        dest = OUT / f"{asset}_2k.hdr"
        download(info["url"], dest, info["md5"])
        records.append({
            "file": dest.name,
            "asset": asset,
            "authoring": "Poly Haven (see CREDITS.md / POLYHAVEN_SOURCES)",
            "license": "CC0 1.0",
            "license_url": "https://polyhaven.com/license",
            "source_page": f"https://polyhaven.com/a/{asset}",
            "url": info["url"],
            "md5": info["md5"],
            "sha256": hashlib.sha256(dest.read_bytes()).hexdigest(),
            "bytes": dest.stat().st_size,
            "authors": AUTHORS.get(asset, ""),
        })

    for asset in TEXTURES:
        info_all = fetch_json(API + asset)
        for map_key in MAP_KEYS:
            entry = info_all.get(map_key, {}).get("2k", {}).get("jpg")
            if not entry:
                print(f"warn: {asset} missing {map_key} 2k jpg", flush=True)
                continue
            dest = OUT / Path(entry["url"]).name
            download(entry["url"], dest, entry["md5"])
            records.append({
                "file": dest.name,
                "asset": asset,
                "map": map_key,
                "license": "CC0 1.0",
                "license_url": "https://polyhaven.com/license",
                "source_page": f"https://polyhaven.com/a/{asset}",
                "url": entry["url"],
                "md5": entry["md5"],
                "sha256": hashlib.sha256(dest.read_bytes()).hexdigest(),
                "bytes": dest.stat().st_size,
                "authors": AUTHORS.get(asset, ""),
            })

    (OUT / "PROVENANCE.json").write_text(json.dumps(records, indent=2) + "\n")
    print(f"wrote {len(records)} verified assets to {OUT}", flush=True)
    # Deterministically derive 1K normal/ARM maps (and drop 2K nor/arm copies) for Cycles RAM budget.
    import make_derived_maps
    make_derived_maps.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
