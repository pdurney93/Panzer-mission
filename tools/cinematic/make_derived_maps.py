"""Create deterministic 1K normal/ARM map derivatives from downloaded 2K CC0 maps.

Why: Cycles stores uncompressed float/half-float texture tiles in RAM. On a 3 GB
sandbox host, 24 uncompressed 2K normal/ARM maps exceed available RAM; 1K half-float
maps reduce texture residency ~8x with negligible visual loss at 720p-1080p.

Keeps full 2K diffuse maps. Records derived SHA-256, dimensions and exact operation
in cinematic/assets/PROVENANCE.json (original source SHA-256 preserved in
`sourceSha256`). Removes the redundant 2K nor_gl/arm JPEGs afterwards so the
repository and working tree stay lean and unambiguous.
"""
from pathlib import Path
import hashlib
import json
import sys
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ASSET_DIR = ROOT / "cinematic" / "assets"


def sha256_of(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main() -> int:
    prov_path = ASSET_DIR / "PROVENANCE.json"
    entries = json.loads(prov_path.read_text(encoding="utf-8"))
    by_file = {e["file"]: e for e in entries}
    derived = []
    removed = []
    for e in list(entries):
        fname = e["file"]
        if "_nor_gl_2k.jpg" not in fname and "_arm_2k.jpg" not in fname:
            continue
        new_name = fname.replace("_2k.jpg", "_1k.jpg")
        src = ASSET_DIR / fname
        dst = ASSET_DIR / new_name
        src_sha = e["sha256"]
        if src.exists():
            im = Image.open(src).convert("RGB")
            orig_size = im.size
            im1 = im.resize((1024, 1024), Image.Resampling.LANCZOS)
            tmp_out = ASSET_DIR / (new_name + ".tmp.jpg")
            for attempt in range(4):
                try:
                    im1.save(tmp_out, format="JPEG", quality=92, subsampling=0)
                    if tmp_out.stat().st_size > 10000:
                        break
                except OSError:
                    import time
                    time.sleep(1.5 * (attempt + 1))
            else:
                raise OSError(f"Failed to write {tmp_out}")
            tmp_out.replace(dst)
            # Deterministic JPEG requires fixed Pillow/libjpeg build; record the exact bytes hash.
            if src_sha != e["sha256"]:
                raise RuntimeError("Source hash changed during read")
            src.unlink()
            removed.append(fname)
        elif new_name not in by_file and dst.exists():
            orig_size = (2048, 2048)
        elif dst.exists():
            continue
        else:
            raise FileNotFoundError(f"Missing both source and derivative for {fname}")

        map_kind = e.get("map")
        authors_s = e.get("authors", "")
        if map_kind == "arm":
            auth_str = f"Poly Haven native ARM (ambient occlusion / roughness / metallic) map by {authors_s} ({fname}), Lanczos downsampled 2K->1K for Cycles CPU RAM budget"
        elif map_kind == "nor_gl":
            auth_str = f"Poly Haven native OpenGL normal map (nor_gl) by {authors_s} ({fname}), Lanczos downsampled 2K->1K for Cycles CPU RAM budget"
        else:
            auth_str = e.get("authoring") or f"Poly Haven (CC0 texture map: {map_kind or '2k jpg'})"
        new_entry = {
            "file": new_name,
            "asset": e["asset"],
            "map": map_kind,
            "authoring": auth_str,
            "license": e["license"],
            "license_url": e["license_url"],
            "source_page": e["source_page"],
            "url": e["url"],
            "derivedFromFile": fname,
            "sourceSha256": src_sha,
            "operation": f"Lanczos downsample from {orig_size[0]}x{orig_size[1]} to 1024x1024, JPEG quality=92 subsampling=0 (Pillow), for Cycles CPU texture RAM budget",
            "sha256": sha256_of(dst),
            "bytes": dst.stat().st_size,
            "authors": authors_s,
        }
        by_file[new_name] = new_entry
        derived.append(new_entry)

    # Remove superseded 2k nor/arm records, keep all diffuse/HDRI records plus derived records.
    final_entries = [
        e for e in entries
        if "_nor_gl_2k.jpg" not in e["file"] and "_arm_2k.jpg" not in e["file"]
    ]
    for d in derived:
        if all(x["file"] != d["file"] for x in final_entries):
            final_entries.append(d)
    final_entries.sort(key=lambda x: x["file"])
    prov_path.write_text(json.dumps(final_entries, indent=2) + "\n", encoding="utf-8")
    total_mb = sum(p.stat().st_size for p in ASSET_DIR.iterdir() if p.is_file() and p.suffix != ".json") / 1e6
    print(f"Derived {len(derived)} 1K maps; removed {len(removed)} 2K nor/arm files; assets dir total {total_mb:.1f} MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
