"""Exact conversion between director playback clock r and step clock i.

Field/director.js updateCinema(r) does:
    clock = clamp(r, 0, film.duration)
    frame = sampleFilm(film, clock)
    i = frame.time            # step clock (v.elapsed)
where sampleFilm is piecewise linear on each shot:
    t = clamp((r - shot.at) / shot.length, 0, 1)
    k = 0.86 if shot.active < shot.end else 1.0
    if t <= k: i = mix(shot.start, shot.active, t / k)
    else:      i = mix(shot.active, shot.end, (t - k) / (1 - k))

Because consecutive shots satisfy next.start == prev.end and next.at == prev.at + prev.length,
i(r) is strictly increasing and piecewise linear. It is therefore exactly represented by the
knot list of segment boundaries (r_nodes, i_nodes) and inverted with np.interp.

All recorded step times (step.start, muzzleAt, impact) and effect times (e.time, e.endTime)
and unitDeathTime are in step-clock seconds i, NOT director-clock r.
"""
import numpy as np


def clock_nodes(shots_ref) -> tuple:
    """Build exact (r_nodes, i_nodes) from exported c.film.shots."""
    r_nodes = [0.0]
    i_nodes = [0.0]
    for s in shots_ref:
        start = float(s["start"])
        end = float(s["end"])
        act_raw = s.get("active")
        act = float(act_raw) if act_raw is not None else end
        act = max(start, min(end, act))
        at = float(s["at"])
        length = float(s["length"])
        k = 0.86 if act < end else 1.0
        r0 = r_nodes[-1]
        # Enforce contiguity with previous shot end (tolerance ~1e-12).
        if abs(at - r0) > 1e-6:
            raise ValueError(f"Non-contiguous film shots in r: expected at={r0}, got {at}")
        if abs(start - i_nodes[-1]) > 1e-6:
            raise ValueError(f"Non-contiguous film shots in i: expected start={i_nodes[-1]}, got {start}")
        if k < 1.0:
            r_nodes.append(at + k * length)
            i_nodes.append(act)
        r_nodes.append(at + length)
        i_nodes.append(end)
    r_arr = np.asarray(r_nodes, dtype=np.float64)
    i_arr = np.asarray(i_nodes, dtype=np.float64)
    if np.any(np.diff(r_arr) <= 0) or np.any(np.diff(i_arr) < 0):
        raise ValueError("Clock nodes must be strictly increasing in r and non-decreasing in i")
    return r_arr, i_arr


def review_to_step(shots_ref, r_val) -> np.ndarray:
    """Map director clock r (argument to updateCinema) to step clock i."""
    r_arr, i_arr = clock_nodes(shots_ref)
    r = np.asarray(r_val, dtype=np.float64)
    rc = np.clip(r, r_arr[0], r_arr[-1])
    out = np.interp(rc, r_arr, i_arr)
    return float(out) if out.ndim == 0 else out


def step_to_review(shots_ref, i_val) -> np.ndarray:
    """Map step clock i (step.start / e.time domain) to director clock r for updateCinema(r)."""
    r_arr, i_arr = clock_nodes(shots_ref)
    i = np.asarray(i_val, dtype=np.float64)
    ic = np.clip(i, i_arr[0], i_arr[-1])
    # np.interp requires increasing xp; i_nodes may repeat if a zero-length segment existed.
    # Deduplicate identical i values keeping first r (zero-length i interval never spans time).
    keep = np.concatenate([[True], np.diff(i_arr) > 1e-12])
    out = np.interp(ic, i_arr[keep], r_arr[keep])
    return float(out) if out.ndim == 0 else out
