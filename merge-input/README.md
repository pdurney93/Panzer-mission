# Merge staging for 1944 campaigns into main (v26+)

All merged files are pushed to branch `campaigns-1944` except `assets/index-CsqUHKYJ.js` (~2.19 MB, too large for inline single-call MCP file upload). To materialise the exact locally tested merged bundle on top of upstream base blob `193df99241f2e1eac1cfb543dab5d162d8e9dbd2`:

```sh
python3 merge-input/apply_bundle_patch.py
git add assets/index-CsqUHKYJ.js
```

The script asserts exact anchor counts and verifies the output SHA-256 (`41c03b3480ce840af4873acb93472e8afef1a50885ee733e5995c14a65cb926c`) and git blob SHA-1 (`a64859995ed379a5e671fee058b670226accd7e1`), so the result is byte-identical to the tested build.
