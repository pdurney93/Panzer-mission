# Iron Front Command development log

Baseline main 18c7e02. The GitHub API reports [workflow 52163123433](https://github.com/pdurney93/Panzer-mission/actions/runs/52163123433) completed successfully for this revision.

- [x] Check shell, disk, network, repository and Chromium 156 via Playwright. Installed tools include Godot 4.7.2, Blender 4.3.2, FFmpeg, Pillow and NumPy.
- [x] 24 Node checks under Node 24 (module detection is built in), three Python converter tests including Godot headless and Chromium metric turn review.
- [ ] Complete field, stress, spotting, replay and campaign checks and rerun after changes.
- [ ] Metric settings, compatibility, movement, collision and turn boundaries.
- [ ] Side-specific records and seek verification.
- [ ] Havel and Elbe Forward+ validation, visual comparisons and benchmark. No exposed GPU on this machine.
- [ ] Materials, equipment, structures, landscape, damage and infantry.
- [ ] Combat, command, AI and reusable theatre data.
- [ ] Cinematic export, sound, credits, decoding and delivery builds.

Until checked, items remain open. See ASSET_PROVENANCE.md and ../CREDITS.md for existing licences.

## Map and review changes

- [x] Profile preference with classic save detection and explicit capture overrides.
- [x] Friendly log export and regression checks for private fields. Full playable side-specific clips remain open.
- [x] Classic field integration, stress (all six missions), replay and spotting passed. 26 Node checks passed.
- [x] CC0 preparation and verification of 38 provenance records and 24 derived maps. No licence changes.
- [x] Android 35 debug build, signature and alignment checks. Device testing remains open.
