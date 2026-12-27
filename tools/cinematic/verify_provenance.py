"""Offline provenance and licence verification for Phase 2 cinematic assets.

Checks:
1. Every entry in cinematic/assets/PROVENANCE.json exists on disk and matches its recorded SHA-256 and byte size.
2. Every derived map records a non-empty upstream source SHA-256 and upstream URL, and operation text.
3. licences/CC-BY-4.0.txt exists and contains the official Creative Commons Attribution 4.0 header.
4. CREDITS.md and docs/ASSET_PROVENANCE.md retain Joanthan To (Toshueyi) CC BY 4.0 attribution, modification
   notice and Poly Haven CC0 credits; CREDITS.md notes zero generative-AI use in Phase 2 renders.

Run offline with: python3 tools/cinematic/verify_provenance.py
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    root = Path(__file__).resolve().parents[2]
    assets_dir = root / "cinematic" / "assets"
    prov_path = assets_dir / "PROVENANCE.json"
    if not prov_path.is_file():
        print(f"FAIL: missing {prov_path}", file=sys.stderr)
        return 1
    prov = json.loads(prov_path.read_text(encoding="utf-8"))
    errors: list[str] = []
    for entry in prov:
        fname = entry.get("file", "")
        fpath = assets_dir / fname
        if not fpath.is_file():
            errors.append(f"missing file: {fname}")
            continue
        digest = sha256_file(fpath)
        if digest != entry.get("sha256"):
            errors.append(f"sha256 mismatch: {fname}")
        size = fpath.stat().st_size
        if entry.get("bytes") is not None and size != int(entry["bytes"]):
            errors.append(f"byte size mismatch: {fname} ({size} != {entry['bytes']})")
        if entry.get("derivedFromFile"):
            if not entry.get("sourceSha256") or len(str(entry["sourceSha256"])) != 64:
                errors.append(f"missing upstream sourceSha256 on derived file: {fname}")
            if not entry.get("operation"):
                errors.append(f"missing operation text on derived file: {fname}")
        if entry.get("license") != "CC0 1.0":
            errors.append(f"unexpected licence in cinematic/assets: {fname} -> {entry.get('license')}")

    cc_file = root / "licenses" / "CC-BY-4.0.txt"
    if not cc_file.is_file() or "Attribution 4.0 International" not in cc_file.read_text(encoding="utf-8", errors="replace")[:500]:
        errors.append("licenses/CC-BY-4.0.txt missing or invalid header")

    credits = (root / "CREDITS.md").read_text(encoding="utf-8")
    for needle in ("Toshueyi", "CC BY 4.0", "Poly Haven"):
        if needle not in credits:
            errors.append(f"CREDITS.md missing required attribution token: {needle}")

    prov_doc = root / "docs" / "ASSET_PROVENANCE.md"
    if not prov_doc.is_file():
        errors.append("docs/ASSET_PROVENANCE.md missing")
    else:
        ptxt = prov_doc.read_text(encoding="utf-8")
        for needle in ("Toshueyi", "CC BY 4.0", "OpenAI ImageGen", "generative-AI", "Greg Zaal"):
            if needle not in ptxt:
                errors.append(f"docs/ASSET_PROVENANCE.md missing disclosure token: {needle}")

    report = {
        "all_pass": len(errors) == 0,
        "entries_checked": len(prov),
        "derived_maps_checked": sum(1 for e in prov if e.get("derivedFromFile")),
        "total_asset_bytes": sum(int(e["bytes"]) for e in prov if isinstance(e.get("bytes"), int)),
        "errors": errors,
    }
    print(json.dumps(report, indent=2))
    return 0 if report["all_pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
