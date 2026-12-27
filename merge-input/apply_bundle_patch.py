#!/usr/bin/env python3
"""Apply deterministic bundle merge for 1944 campaigns onto main bundle.

Run from repository root (or pass path to assets/index-CsqUHKYJ.js).
Reads merge-input/bundle_patch_spec.json next to this script.
Verifies input git blob SHA-1 and output SHA-256 / git blob SHA-1.
"""
from pathlib import Path
import hashlib
import json
import sys


def git_blob_sha1(data):
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def main():
    here = Path(__file__).resolve().parent
    spec = json.loads((here / "bundle_patch_spec.json").read_text(encoding="utf-8"))
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("assets/index-CsqUHKYJ.js")
    raw = target.read_bytes()
    blob = git_blob_sha1(raw)
    if blob != spec["baseBlobSha1"]:
        # Allow already-merged file (idempotent check):
        if blob == spec["outputBlobSha1"]:
            print("Already merged and verified:", blob)
            return
        raise SystemExit(f"Base bundle blob SHA-1 mismatch: got {blob}, expected {spec['baseBlobSha1']}")
    text = raw.decode("utf-8")
    for r in spec["replacements"]:
        count = text.count(r["old"])
        if count != 1:
            raise SystemExit(f"Replacement {r['label']} expected 1 match, found {count}")
        text = text.replace(r["old"], r["new"], 1)
    out = text.encode("utf-8")
    assert git_blob_sha1(out) == spec["outputBlobSha1"], "Output git blob SHA-1 mismatch"
    assert hashlib.sha256(out).hexdigest() == spec["outputSha256"], "Output SHA-256 mismatch"
    target.write_bytes(out)
    print("Merged bundle written and hash-verified:", spec["outputSha256"])


if __name__ == "__main__":
    main()
