"""Monotone C1 time mapping between film seconds and game step-clock seconds.

Clock convention (verified against browser v.elapsed to < 1e-10 s):
- Step clock i (seconds): drives applyWegoCinemaPosesAndRigs(i), syncCinemaEffects(i),
  followSquad(..., i) and plumeLayer(c, i). All recorded step fields (start, muzzleAt,
  impact) and effect fields (time, endTime) and unitDeathTime are in step-clock i.
- Director clock r (seconds): the argument v.updateCinema(r) accepts. updateCinema maps
  r -> i through sampleFilm(c.film, r), which re-times shots piecewise-linearly.
  review_clock.py provides the exact forward and inverse conversion.

For the offline cinematic reconstruction we construct a strictly monotone, C1-smooth
PCHIP mapping i = i(F) on film time F anchored to recorded event instants (muzzle
discharge, shell impact, move windows), convert each frame's step time i to director
clock r via step_to_review(), and pass r to v.updateCinema(r). Positions, orientations,
visibility, casualties and wreck transitions remain those computed by the game;
only presentation time dilation changes.
"""
from pathlib import Path
from functools import partial
import json
import numpy as np

from review_clock import step_to_review


def pchip_slopes(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Fritsch-Carlson monotone cubic slopes for strictly increasing x and y."""
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    h = np.diff(x)
    delta = np.diff(y) / h
    n = len(x)
    d = np.zeros(n, dtype=np.float64)
    if n == 2:
        d[:] = delta[0]
        return d
    for k in range(1, n - 1):
        if delta[k - 1] * delta[k] <= 0:
            d[k] = 0.0
        else:
            w1 = 2.0 * h[k] + h[k - 1]
            w2 = h[k] + 2.0 * h[k - 1]
            d[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k])

    def endpoint(h0, h1, del0, del1):
        val = ((2.0 * h0 + h1) * del0 - h0 * del1) / (h0 + h1)
        if val * del0 <= 0:
            return 0.0
        if (del0 * del1 <= 0) and abs(val) > abs(3.0 * del0):
            return 3.0 * del0
        return val

    d[0] = endpoint(h[0], h[1], delta[0], delta[1])
    d[-1] = endpoint(h[-1], h[-2], delta[-1], delta[-2])
    return d


def pchip_eval(x: np.ndarray, y: np.ndarray, m: np.ndarray, xq: np.ndarray) -> np.ndarray:
    """Evaluate cubic Hermite spline defined by knots (x, y) and slopes m."""
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    m = np.asarray(m, dtype=np.float64)
    xq = np.asarray(xq, dtype=np.float64)
    idx = np.searchsorted(x, xq, side="right") - 1
    idx = np.clip(idx, 0, len(x) - 2)
    h = x[idx + 1] - x[idx]
    t = (xq - x[idx]) / h
    tc = np.clip(t, 0.0, 1.0)
    h00 = 2.0 * tc**3 - 3.0 * tc**2 + 1.0
    h10 = tc**3 - 2.0 * tc**2 + tc
    h01 = -2.0 * tc**3 + 3.0 * tc**2
    h11 = tc**3 - tc**2
    base = h00 * y[idx] + h10 * h * m[idx] + h01 * y[idx + 1] + h11 * h * m[idx + 1]
    below = y[0] + m[0] * (xq - x[0])
    above = y[-1] + m[-1] * (xq - x[-1])
    return np.where(xq < x[0], below, np.where(xq > x[-1], above, base))


def build_map(knots, film_start: float, film_end: float, fps: float, shots_ref) -> dict:
    """Build monotone PCHIP step-time map i(film_t) and exact director-clock r map.

    :param knots: List of (film_time_global, step_time_i) pairs.
    :param shots_ref: Exported c.film.shots for exact i <-> r conversion.
    """
    f0 = np.array([k[0] for k in knots], dtype=np.float64)
    i0 = np.array([k[1] for k in knots], dtype=np.float64)
    if np.any(np.diff(f0) <= 0) or np.any(np.diff(i0) <= 0):
        raise ValueError(f"Non-monotone step-time knots: {knots}")
    mf = pchip_slopes(f0, i0)
    mi = pchip_slopes(i0, f0)
    i_start = int(round(film_start * fps))
    i_end = int(round(film_end * fps))
    frames = np.arange(i_start, i_end, dtype=np.int64)
    film_t = frames / fps
    step_t = pchip_eval(f0, i0, mf, film_t)
    review_clock_t = step_to_review(shots_ref, step_t)
    return {
        "i_start": i_start,
        "i_end": i_end,
        "film_t": film_t,
        "step_t": step_t,
        "review_clock_t": review_clock_t,
        "knots": knots,
        "f_knots": f0,
        "i_knots": i0,
        "mf": mf,
        "mi": mi,
    }


def step_time_to_film(shot_map: dict, step_seconds: float) -> float:
    """Exact global film second at which step clock i reaches step_seconds within a shot."""
    return float(pchip_eval(shot_map["i_knots"], shot_map["f_knots"], shot_map["mi"], np.array([step_seconds], dtype=np.float64))[0])


def recoil_curve(seconds_since_fire: float) -> float:
    """Exact port of unit-models.ts recoilCurve (0..1 stroke, peak at 0.07 s)."""
    t = seconds_since_fire
    if t <= 0:
        return 0.0
    if t < 0.07:
        return t / 0.07
    dt = t - 0.07
    tail = np.exp(-dt * 4.2) - np.exp(-1.45)
    if tail <= 0:
        return 0.0
    return float(tail / (1.0 - np.exp(-1.45)))


def _start_distance(step: dict, approx: float) -> float:
    return abs(step["start"] - approx)


def find_step(steps, kind: str, unit_id=None, target_id=None, sim_time=None, start_approx=None) -> dict:
    """Find a recorded cinema step by its simulation identity, failing loudly if ambiguous."""
    matches = []
    for s in steps:
        if s["kind"] != kind:
            continue
        e = s.get("event") or {}
        if unit_id is not None and e.get("unitId") != unit_id:
            continue
        if target_id is not None and e.get("targetId") != target_id:
            continue
        if sim_time is not None and abs((e.get("simTime") or -1e9) - sim_time) > 0.02:
            continue
        matches.append(s)
    if not matches:
        raise RuntimeError(f"No recorded step matched kind={kind} unit={unit_id} target={target_id} simTime={sim_time}")
    if start_approx is not None:
        matches.sort(key=partial(_start_distance, approx=start_approx))
    return matches[0]


def havel_gate_shot_plan(meta: dict, fps: float = 24.0) -> dict:
    """Construct the six-shot documentary edit for recorded Havel Gate Round 3 MV 1.

    All knots are (film_seconds, step_clock_i). Every shot samples actual recorded
    windows; positions, turret angles, recoil, wreck transitions and casualties come
    from v.updateCinema at the corresponding director clock r = step_to_review(i).
    """
    steps = meta["steps"]
    shots_ref = meta.get("gameShots") or meta.get("gameShotsReference")

    m10_move = find_step(steps, "move", unit_id=5, sim_time=10)
    m8_move = find_step(steps, "move", unit_id=0)
    sh_shot = find_step(steps, "strike", unit_id=1, target_id=12)
    inf_move = find_step(steps, "move", unit_id=3, sim_time=10)

    s1_a = m10_move["start"]
    m8_a = m8_move["start"]
    s3_start = sh_shot["start"]
    s3_fire = s3_start + sh_shot["muzzleAt"]          # step clock i of discharge (~4.3128)
    s5_imp = sh_shot["start"] + sh_shot["impact"]     # step clock i of impact (~4.6728)
    s3_trav_73 = s3_start + 0.73 * (s3_fire - s3_start)
    inf_a = inf_move["start"]

    shots_spec = [
        {
            "number": 1, "id": "S1_ROAD_ADVANCE", "style": "ground_tracking_low",
            "film_start": 0.0, "film_end": 4.0, "lens_mm": 32.0,
            "subject_unit": 5, "target_unit": None, "step_ref": m10_move["index"],
            "description": "Low ground-level view through damp grass as a tracked M10 Wolverine advances along the muddy country road (recorded move step 15, i in 5.40-5.91); recorded wheel rotation, suspension, hull pitch, mud compression marks and track dust.",
            "adaptation": "Havel Gate order of battle has no Panther on this turn; per spec section 19 Shot 1 uses the recorded tracked vehicle M10 (id 5) on its recorded road move (step 15). Step clock i mapped through PCHIP at ~0.066 s_step/s_film giving ~4.5 m/s screen advance speed (recorded review compresses hex travel to ~68 m/s).",
            "knots": [
                (0.0, s1_a + 0.010),
                (0.8, s1_a + 0.055),
                (3.4, s1_a + 0.235),
                (4.0, s1_a + 0.275),
            ],
        },
        {
            "number": 2, "id": "S2_COUNTRYSIDE_BRIDGE", "style": "countryside_tracking",
            "film_start": 4.0, "film_end": 7.5, "lens_mm": 40.0,
            "subject_unit": 0, "target_unit": None, "step_ref": m8_move["index"],
            "description": "Restrained wide tracking shot revealing the Havel crossing, bridge, hedgerows, village roofs and overcast mist; M8 Greyhound (id 0) approaches and drives onto the West bridge on its recorded move (step 1).",
            "adaptation": "Multicam wide view of the same sector during recorded M8 bridge approach (step clock i ~3.60-3.89, step 1 window 3.50-4.016). Screen speed ~6.8 m/s (~24 km/h).",
            "knots": [
                (4.0, m8_a + 0.100),
                (4.5, m8_a + 0.122),
                (6.9, m8_a + 0.360),
                (7.5, m8_a + 0.390),
            ],
        },
        {
            "number": 3, "id": "S3_LONG_LENS_SHERMAN", "style": "long_lens_observation",
            "film_start": 7.5, "film_end": 11.5, "lens_mm": 300.0,
            "subject_unit": 1, "target_unit": 12, "step_ref": sh_shot["index"],
            "description": "Long-lens (300 mm) observation from ~210-230 m of Sherman M4A3 (id 1) partly behind vegetation; turret completes most of its recorded 46.1-degree traverse toward Panzer IV 12 (relYaw +90 to ~+131 deg).",
            "adaptation": "Long-lens distance increased to ~210-230 m at 300 mm so the engagement-scale vehicle size and barrel traverse read with realistic perspective compression. Traverse runs on recorded aim curve (step 9 aimT) stretched to ~14 deg/s screen rate; remaining final lay is completed in Shot 4 before firing.",
            "knots": [
                (7.5, s3_start - 0.075),
                (8.6, s3_start),
                (11.2, s3_trav_73 - 0.003),
                (11.5, s3_trav_73),
            ],
        },
        {
            "number": 4, "id": "S4_SHERMAN_FIRES", "style": "gunner_side_fire",
            "film_start": 11.5, "film_end": 15.0, "lens_mm": 58.0,
            "subject_unit": 1, "target_unit": 12, "step_ref": sh_shot["index"],
            "step_time_fire": s3_fire,
            "fire_film_time": 289.0 / fps,
            "fire_frame_blender": 290,
            "description": "Sherman turret finishes final lay and fires at exact recorded step time tFire = step.start + muzzleAt (i = 4.3128 s) on Blender frame 290; recorded gun recoilSlide stroke/return, muzzle flash, expanding pressure dust and drifting propellant smoke from recorded muzzle effect.",
            "adaptation": "Recoil is the game's own recoilSlide motion sampled at exact step times (not double-applied); PCHIP knots place exact step_time_fire on integer Blender frame 290 and peak recorded recoil 3 frames later. Shot ends at step time ~4.583 s, before Panzer IV's earlier missed round splashes near Sherman at i = 4.6196 (that event occurs off-camera during Shot 5).",
            "knots": [
                (11.5, s3_trav_73),
                (289.0 / fps, s3_fire),
                (12.17, s3_fire + 0.070),
                (12.95, s3_fire + 0.140),
                (14.40, s3_fire + 0.220),
                (15.0, s3_fire + 0.270),
            ],
        },
        {
            "number": 5, "id": "S5_PANZER_IMPACT", "style": "impact_slow_motion",
            "film_start": 15.0, "film_end": 19.2, "lens_mm": 75.0,
            "subject_unit": 12, "target_unit": None, "step_ref": sh_shot["index"],
            "step_time_impact": s5_imp,
            "impact_film_time": 369.0 / fps,
            "impact_frame_blender": 370,
            "description": "Shell arrives on the recorded ballistic arc and penetrates Panzer IV 12 at exact recorded impact step time i = step.start + impact (4.6728 s) on Blender frame 370; penetration flash, sparks, ballistic clods, dust fountain, hull charring and wreck state transition, hatch fire and rising dark smoke.",
            "adaptation": "PCHIP knots place exact step_time_impact on integer Blender frame 370 (step clock i = e.time of recorded penetration explosion). Post-impact step clock advances ~0.14 s_step/s_film so the recorded filmFX impact fireball, ballistic fragments, dust ring and burn plumes evolve dynamically rather than freezing.",
            "knots": [
                (15.0, s3_fire + 0.270),
                (369.0 / fps, s5_imp),
                (16.6, s5_imp + 0.160),
                (19.2, s5_imp + 0.560),
            ],
        },
        {
            "number": 6, "id": "S6_WIDE_REACTION_ADVANCE", "style": "wide_engagement",
            "film_start": 19.2, "film_end": 24.0, "lens_mm": 38.0,
            "subject_unit": 5, "target_unit": None, "step_ref": inf_move["index"],
            "description": "Wide view of the sector aftermath as Rifle Platoon 3 (id 3) and M10 Wolverine (id 5) execute their recorded simultaneous move orders while knocked-out Panzer IV 12, PaK 40 and bridge-sector wrecks burn and smoke drifts.",
            "adaptation": "Uses recorded simultaneous move steps 14 and 15 (step clock i ~5.43-5.66) at ~0.047 s_step/s_film, giving coherent ~3.2 m/s screen advance for both infantry rush and cautious road march. Positions and paths are 100% recorded; no fabricated combat events.",
            "knots": [
                (19.2, inf_a + 0.030),
                (21.2, inf_a + 0.130),
                (23.4, inf_a + 0.235),
                (24.0, inf_a + 0.255),
            ],
        },
    ]

    total_duration = shots_spec[-1]["film_end"]
    n_frames = int(round(total_duration * fps))
    all_r = np.zeros(n_frames, dtype=np.float64)
    all_step = np.zeros(n_frames, dtype=np.float64)
    shot_index_per_frame = np.zeros(n_frames, dtype=np.int64)
    shot_maps = []
    for spec in shots_spec:
        sm = build_map(spec["knots"], spec["film_start"], spec["film_end"], fps, shots_ref)
        sl = slice(sm["i_start"], sm["i_end"])
        all_r[sl] = sm["review_clock_t"]
        all_step[sl] = sm["step_t"]
        shot_index_per_frame[sl] = spec["number"] - 1
        shot_maps.append(sm)

    # Compute exact film times of recorded strike events inside each shot (step clock i domain).
    strike_events = []
    for s in steps:
        if s["kind"] != "strike" or not s.get("event"):
            continue
        e = s["event"]
        i_fire = s["start"] + (s["muzzleAt"] or 0.14)
        i_imp = s["start"] + (s["impact"] or 0.5)
        appearances = []
        for spec, sm in zip(shots_spec, shot_maps):
            i_lo = float(sm["step_t"].min())
            i_hi = float(sm["step_t"].max())
            for label, ii in (("fire", i_fire), ("impact", i_imp)):
                if i_lo <= ii <= i_hi:
                    f_exact = step_time_to_film(sm, ii)
                    appearances.append({
                        "shot": spec["number"],
                        "phase": label,
                        "step_time": ii,
                        "review_clock": float(step_to_review(shots_ref, ii)),
                        "film_time": f_exact,
                        "local_film_time": f_exact - spec["film_start"],
                    })
        strike_events.append({
            "step_index": s["index"],
            "unit_id": e.get("unitId"),
            "target_id": e.get("targetId"),
            "source_visible": e.get("sourceVisible", True),
            "outcome": e.get("outcome"),
            "casualties": e.get("casualties", 0),
            "immobilized": e.get("immobilized", False),
            "support": e.get("support", False),
            "opportunity": e.get("opportunity", False),
            "sim_time": e.get("simTime"),
            "pulse": e.get("pulse"),
            "step_time_start": s["start"],
            "step_time_fire": i_fire,
            "step_time_impact": i_imp,
            "review_clock_fire": float(step_to_review(shots_ref, i_fire)),
            "review_clock_impact": float(step_to_review(shots_ref, i_imp)),
            "path": s["path"],
            "appearances": appearances,
        })

    # Map recorded c.effects (times in step clock i) into film-time windows per shot.
    effect_windows = []
    for e in meta["effects"]:
        per_shot = []
        for spec, sm in zip(shots_spec, shot_maps):
            i_vals = sm["step_t"]
            i_min, i_max = float(i_vals.min()), float(i_vals.max())
            if e["endTime"] <= i_min or e["time"] >= i_max:
                continue
            f_start = step_time_to_film(sm, max(e["time"], i_min)) if e["time"] >= i_min else spec["film_start"]
            f_end = step_time_to_film(sm, min(e["endTime"], i_max)) if e["endTime"] <= i_max else spec["film_end"]
            f_start = max(spec["film_start"], min(spec["film_end"], f_start))
            f_end = max(f_start, min(spec["film_end"], f_end))
            per_shot.append({
                "shot": spec["number"],
                "film_start": f_start,
                "film_end": f_end,
                "step_start": max(e["time"], i_min),
                "step_end": min(e["endTime"], i_max),
            })
        if per_shot:
            entry = dict(e)
            entry["windows"] = per_shot
            effect_windows.append(entry)

    return {
        "fps": fps,
        "duration": total_duration,
        "n_frames": n_frames,
        "step_times_per_frame": all_step.tolist(),
        "review_times_per_frame": all_r.tolist(),  # director clock r argument for v.updateCinema(r)
        "shot_index_per_frame": (shot_index_per_frame + 1).tolist(),
        "shots": [{k: v for k, v in spec.items() if k != "knots"} | {"knots": spec["knots"], "knotDomain": "step_clock_i_seconds"} for spec in shots_spec],
        "strike_events": strike_events,
        "effect_windows": effect_windows,
    }


def save_plan(plan: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
