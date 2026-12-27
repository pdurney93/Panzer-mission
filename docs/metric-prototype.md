# Metric geometry prototype

The experimental `metricGeometry: 1` field rule uses the published hull dimensions directly for vehicle collision footprints. Scenario authors can provide it in `fieldOverrides`. It is serialized with the field rules. Existing scenarios and saves retain their original collision geometry. The experimental profile does not yet change the rendered map, building footprints, path geometry or replay clock.

`field/simulation/metric.js` provides regular hex coordinates in metres, a bridge deck with an independent underside, clearance checks, line-of-sight sweeps and a simple versioned event record. It is a prototype API, not the game's turn record format. The game still uses the existing review clock. Do not use this API for exchanging hidden information until a side-specific redaction format has been designed and tested.

Run `node --test tests/metric.mjs tests/simulation.mjs` for the geometry kernels and `EGL_PLATFORM=surfaceless python tests/field.py` for game integration. The 4.26 m deck and 37.33 m length in the test are the existing fictional crossing dimensions, not a measured historic structure.
