#!/usr/bin/env python3
"""Deterministic spatial stereo soundtrack for the offline cinematic reconstruction.

Pure Python + NumPy + stdlib wave (no external audio samples, no AI audio, offline).
All events come from the recorded simulation effects and unit tracks in the replay
package; audio propagation uses:
  - speed of sound c = 343 m/s delay from source position at emission film time to camera
    position at reception film time (solved by fixed-point iteration, exact to < 1 us),
  - equal-power stereo pan from camera right vector,
  - inverse-distance gain attenuation and distance-dependent low-pass filtering,
  - procedural physically motivated synthesis (supersonic crack + pressure pulse + noise
    tail for gunfire; low boom + dirt/metal debris for impacts; tracked engine harmonics +
    link-pass rattle scaled by recorded speedEnv and screen ground speed; wind bed).

Outputs a 48 kHz 16-bit PCM WAV and an audio_sync_report.json for QA verification.

Usage:
  python3 tools/cinematic/render_audio.py --package cinematic/replays/havel-gate-round3 --out <wav>
"""
from pathlib import Path
import argparse
import json
import math
import sys
import wave
import numpy as np

SR = 48000
C_SOUND = 343.0


def quat_to_rot(q):
    w, x, y, z = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
        [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
        [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)


def one_pole_lowpass(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    """Simple stable one-pole low-pass filter (vectorised IIR via sequential loop for short bursts)."""
    rc = 1.0 / (2.0 * math.pi * max(cutoff_hz, 20.0))
    dt = 1.0 / SR
    alpha = dt / (rc + dt)
    y = np.empty_like(x, dtype=np.float64)
    acc = 0.0
    for i in range(len(x)):
        acc = acc + alpha * (x[i] - acc)
        y[i] = acc
    return y


def build_step_to_film_lookup(step_time: np.ndarray, film_time: np.ndarray, shot_index: np.ndarray):
    """Map a step-clock time t_step to film time (earliest shot appearance for multicam)."""
    def lookup(t_s: float) -> float | None:
        best = None
        for s_num in np.unique(shot_index):
            mask = shot_index == s_num
            ts = step_time[mask]
            ft = film_time[mask]
            if t_s >= ts[0] - 1e-9 and t_s <= ts[-1] + 1e-9:
                f_t = float(np.interp(t_s, ts, ft))
                if best is None or f_t < best:
                    best = f_t
        return best
    return lookup


def camera_at(film_t_query: np.ndarray, film_t_frames: np.ndarray, eye_frames: np.ndarray, quat_frames: np.ndarray):
    """Interpolate camera eye position and basis vectors at query film times."""
    idx = np.clip(np.searchsorted(film_t_frames, film_t_query) - 1, 0, len(film_t_frames) - 2)
    t0 = film_t_frames[idx]
    t1 = film_t_frames[idx + 1]
    w = np.clip((film_t_query - t0) / np.maximum(t1 - t0, 1e-9), 0.0, 1.0)[:, None]
    eye = eye_frames[idx] * (1 - w) + eye_frames[idx + 1] * w
    q = quat_frames[idx] * (1 - w) + quat_frames[idx + 1] * w
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-12)
    right = np.zeros_like(eye)
    fwd = np.zeros_like(eye)
    for i in range(len(eye)):
        R = quat_to_rot(q[i])
        right[i] = R[:, 0]
        fwd[i] = -R[:, 2]
    return eye, right, fwd


def place_stereo(buf_l: np.ndarray, buf_r: np.ndarray, signal: np.ndarray, t_arrive: float, pan: float, gain: float, duration_total: float):
    i0 = int(round(t_arrive * SR))
    n = len(signal)
    start = max(0, i0)
    end = min(len(buf_l), i0 + n)
    if start >= end:
        return
    seg = signal[start - i0:end - i0] * gain
    # Equal-power pan: pan in [-1, 1]
    th = (max(-1.0, min(1.0, pan)) + 1.0) * (math.pi / 4.0)
    gl = math.cos(th)
    gr = math.sin(th)
    # 2 ms edge ramp to prevent clicks:
    ramp_n = min(int(0.002 * SR), len(seg) // 2)
    if ramp_n > 2:
        ramp = np.linspace(0.0, 1.0, ramp_n)
        seg[:ramp_n] *= ramp
        seg[-ramp_n:] *= ramp[::-1]
    buf_l[start:end] += seg * gl
    buf_r[start:end] += seg * gr


def synth_gunshot(rng: np.random.Generator, power: float, dist_m: float) -> np.ndarray:
    dur = 1.6
    n = int(dur * SR)
    t = np.arange(n) / SR
    # Crack transient (short sharp noise):
    crack = rng.standard_normal(n) * np.exp(-t / 0.004) * 1.6
    # Low pressure thump (frequency drops 95 -> 34 Hz):
    freq = 34.0 + 61.0 * np.exp(-t / 0.045)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    thump = np.sin(phase) * np.exp(-t / 0.14) * 1.3
    # Blast body noise (band-limited via moving average):
    noise = rng.standard_normal(n)
    k = 9
    smooth_noise = np.convolve(noise, np.ones(k) / k, mode="same")
    body = smooth_noise * np.exp(-t / 0.11) * 2.2
    # Rolling tail:
    tail = np.convolve(noise, np.ones(45) / 45, mode="same") * np.exp(-t / 0.55) * 0.35
    sig = (crack + thump + body + tail) * power
    # Distance low-pass (air absorption):
    cutoff = max(450.0, 6500.0 * math.exp(-dist_m / 260.0))
    return one_pole_lowpass(sig, cutoff)


def synth_explosion(rng: np.random.Generator, power: float, dist_m: float, outcome: str) -> np.ndarray:
    dur = 2.8
    n = int(dur * SR)
    t = np.arange(n) / SR
    freq = 26.0 + 55.0 * np.exp(-t / 0.07)
    phase = 2.0 * np.pi * np.cumsum(freq) / SR
    boom = np.sin(phase) * np.exp(-t / 0.32) * 1.8
    noise = rng.standard_normal(n)
    body = np.convolve(noise, np.ones(13) / 13, mode="same") * np.exp(-t / 0.28) * 2.6
    rumble = np.convolve(noise, np.ones(70) / 70, mode="same") * np.exp(-t / 1.1) * 0.55
    # Spall / debris crackles:
    debris = np.zeros(n)
    for _ in range(60):
        ts = float(rng.uniform(0.01, 0.55))
        i0 = int(ts * SR)
        ln = int(0.004 * SR)
        if i0 + ln < n:
            debris[i0:i0 + ln] += rng.standard_normal(ln) * np.exp(-np.linspace(0, 4, ln)) * float(rng.uniform(0.05, 0.35))
    metallic = 0.0
    if outcome in ("penetration", "hit"):
        metallic = np.sin(2 * np.pi * 486.0 * t) * np.exp(-t / 0.09) * 0.28 + np.sin(2 * np.pi * 1130.0 * t) * np.exp(-t / 0.045) * 0.18
    sig = (boom + body + rumble + debris + metallic) * power
    cutoff = max(350.0, 5200.0 * math.exp(-dist_m / 300.0))
    return one_pole_lowpass(sig, cutoff)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--package", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--report", type=Path, default=None)
    args = ap.parse_args()

    sys_path_added = str(Path(__file__).resolve().parent)
    if sys_path_added not in sys.path:
        sys.path.insert(0, sys_path_added)

    from replay_io import ReplayPackage
    pkg = ReplayPackage(args.package.resolve())
    m = pkg.manifest
    duration = float(m["filmDuration"])
    n_samples = int(round(duration * SR))

    cine = np.load(pkg.path / "cinematography.npz")
    eye_frames = cine["eye"]
    quat_frames = cine["quat"]
    film_t_frames = pkg.tracks["film_time"]
    step_t_frames = pkg.tracks["step_time"]
    shot_idx_frames = pkg.tracks["shot_index"]

    buf_l = np.zeros(n_samples, dtype=np.float64)
    buf_r = np.zeros(n_samples, dtype=np.float64)

    lookup_film = build_step_to_film_lookup(step_t_frames, film_t_frames, shot_idx_frames)
    rng_master = np.random.default_rng(20261227)

    events_report = []
    # Discretes: muzzle & explosion effects (earliest film appearance only to avoid triple-hearing multicam repeats):
    for e in m["effects"]:
        if e["kind"] not in ("muzzle", "explosion"):
            continue
        if e["kind"] == "muzzle" and e.get("small"):
            continue  # small arms handled as light distant crackle subset below
        f_emit = lookup_film(float(e["time"]))
        if f_emit is None:
            continue
        src_bl = pkg.three_scene_to_bl(np.asarray(e["from"], dtype=np.float64))
        # Solve reception time: t_recv = t_emit + ||src - cam(t_recv)|| / 343
        t_recv = f_emit + float(np.linalg.norm(src_bl - np.array([0.0, 0.0, 0.0]))) / C_SOUND
        for _ in range(8):
            eye_r, right_r, _fwd = camera_at(np.array([min(t_recv, duration - 1e-4)]), film_t_frames, eye_frames, quat_frames)
            d = float(np.linalg.norm(src_bl - eye_r[0]))
            t_new = f_emit + d / C_SOUND
            if abs(t_new - t_recv) < 1e-7:
                t_recv = t_new
                break
            t_recv = t_new

        if t_recv >= duration:
            continue
        eye_r, right_r, _fwd = camera_at(np.array([min(t_recv, duration - 1e-4)]), film_t_frames, eye_frames, quat_frames)
        vec = src_bl - eye_r[0]
        d = max(1.0, float(np.linalg.norm(vec)))
        direction = vec / d
        pan = float(np.clip(np.dot(direction, right_r[0]), -1.0, 1.0))
        gain = 1.0 / (1.0 + (d / 28.0) ** 1.15)

        local_seed = int(e.get("seed") or 0) * 7919 + int(e["index"]) * 104729
        rng = np.random.default_rng(local_seed)
        if e["kind"] == "muzzle":
            power = 0.85
            sig = synth_gunshot(rng, power, d)
        else:
            power = 1.0 if e.get("outcome") != "miss" else 0.8
            sig = synth_explosion(rng, power, d, str(e.get("outcome") or ""))
        place_stereo(buf_l, buf_r, sig, t_recv, pan, gain, duration)
        events_report.append({
            "effect_index": int(e["index"]),
            "kind": e["kind"],
            "outcome": e.get("outcome"),
            "step_time_emit": float(e["time"]),
            "film_time_emit": round(float(f_emit), 5),
            "distance_m": round(d, 2),
            "sound_delay_s": round(d / C_SOUND, 5),
            "film_time_arrive": round(t_recv, 5),
            "pan": round(pan, 4),
            "linear_gain": round(gain, 5),
        })

    # Small-arms crackle bed from small muzzle effects (subset deterministic so not harsh):
    for e in m["effects"]:
        if e["kind"] != "muzzle" or not e.get("small"):
            continue
        f_emit = lookup_film(float(e["time"]))
        if f_emit is None:
            continue
        src_bl = pkg.three_scene_to_bl(np.asarray(e["from"], dtype=np.float64))
        t_recv = f_emit + float(np.linalg.norm(src_bl - eye_frames[0])) / C_SOUND
        if t_recv >= duration:
            continue
        eye_r, right_r, _ = camera_at(np.array([min(t_recv, duration - 1e-4)]), film_t_frames, eye_frames, quat_frames)
        vec = src_bl - eye_r[0]
        d = max(1.0, float(np.linalg.norm(vec)))
        if d > 420.0:
            continue
        pan = float(np.clip(np.dot(vec / d, right_r[0]), -1.0, 1.0))
        gain = 0.28 / (1.0 + (d / 45.0) ** 1.2)
        rng = np.random.default_rng(int(e["index"]) * 31337 + 17)
        n_b = int(0.12 * SR)
        t_b = np.arange(n_b) / SR
        sig = rng.standard_normal(n_b) * np.exp(-t_b / 0.012) * 0.8
        sig = one_pole_lowpass(sig, 2400.0)
        place_stereo(buf_l, buf_r, sig, t_recv, pan, gain, duration)

    # Continuous tracked vehicle engine & track rattle + wind bed per frame with crossfade:
    # Frame segments of 2000 samples (48000 / 24) with overlap crossfade using 2x overlap window.
    fps = float(m["fps"])
    samples_per_frame = int(round(SR / fps))
    uids = [int(x) for x in pkg.tracks["unit_ids"]]
    uid_to_col = {uid: i for i, uid in enumerate(uids)}
    units_by_id = {int(u["id"]): u for u in m["units"]}
    # Precompute per-frame ground speed in m/s (screen speed) from root_pos:
    root_bl_all = pkg.three_scene_to_bl(pkg.tracks["root_pos"])  # (F, U, 3)
    ground_spd = np.zeros((len(film_t_frames), len(uids)), dtype=np.float64)
    ground_spd[1:] = np.linalg.norm(np.diff(root_bl_all[:, :, :2], axis=0), axis=2) * fps

    # Quiet wind ambience bed added per frame block:
    block_samples = n_samples // len(film_t_frames)
    for i in range(len(film_t_frames)):
        s0 = i * block_samples
        s1 = min(n_samples, s0 + block_samples + block_samples // 2)
        t_loc = np.arange(s0, s1) / SR
        # Wind bed (quiet filtered air noise) — decorrelated stereo:
        wl = rng_master.standard_normal(len(t_loc))
        wr = rng_master.standard_normal(len(t_loc))
        wl_s = np.convolve(wl, np.ones(24) / 24, mode="same") * 0.06
        wr_s = np.convolve(wr, np.ones(24) / 24, mode="same") * 0.06
        buf_l[s0:s1] += wl_s[:s1 - s0]
        buf_r[s0:s1] += wr_s[:s1 - s0]

    # Continuous engine + track layer with integrated phase (click-free):
    n_cont = n_samples
    t_axis = np.arange(n_cont) / SR
    # Interpolate vehicle states to sample rate:
    sample_idx_f = np.clip(np.arange(n_cont) / (SR / fps), 0, len(film_t_frames) - 1.001)
    idx0 = sample_idx_f.astype(np.int64)
    frac = sample_idx_f - idx0
    # Active vehicles per sample = weighted by camera proximity & motion envelope:
    for uid in uids:
        u = units_by_id[uid]
        if u.get("method") not in ("track", "wheel"):
            continue
        col = uid_to_col[uid]
        vis = pkg.tracks["visible"][:, col].astype(np.float64)
        spd_f = ground_spd[:, col]
        se_f = pkg.tracks["speed_env"][:, col]
        drive_f = np.clip(np.maximum(se_f, np.minimum(1.0, spd_f / 5.0)), 0.0, 1.0)
        pos_f = root_bl_all[:, col]
        eye_pos_s = eye_frames[idx0] * (1 - frac[:, None]) + eye_frames[np.minimum(idx0 + 1, len(eye_frames) - 1)] * frac[:, None]
        pos_s = pos_f[idx0] * (1 - frac[:, None]) + pos_f[np.minimum(idx0 + 1, len(pos_f) - 1)] * frac[:, None]
        vec = pos_s - eye_pos_s
        d_s = np.maximum(1.0, np.linalg.norm(vec, axis=1))
        # Camera right vector for pan:
        right_x = np.empty(n_cont)
        right_y = np.empty(n_cont)
        right_z = np.empty(n_cont)
        # Block fill right vector every 16 samples for speed:
        for b0 in range(0, n_cont, 4096):
            b1 = min(n_cont, b0 + 4096)
            mid = (b0 + b1) // 2
            Rm = quat_to_rot(quat_frames[min(idx0[mid], len(quat_frames) - 1)])
            right_x[b0:b1] = Rm[0, 0]
            right_y[b0:b1] = Rm[1, 0]
            right_z[b0:b1] = Rm[2, 0]
        rvec = np.stack([right_x, right_y, right_z], axis=1)
        pan_s = np.clip(np.sum((vec / d_s[:, None]) * rvec, axis=1), -1.0, 1.0)
        atten = np.where(d_s < 160.0, 1.0 / (1.0 + (d_s / 14.0) ** 1.3), 0.0) * (vis[idx0] * (1 - frac) + vis[np.minimum(idx0 + 1, len(vis) - 1)] * frac)
        if float(np.max(atten)) < 1e-5:
            continue
        drive_s = drive_f[idx0] * (1 - frac) + drive_f[np.minimum(idx0 + 1, len(drive_f) - 1)] * frac
        is_tr = u.get("method") == "track"
        base_f = (34.0 + 28.0 * drive_s) if is_tr else (45.0 + 34.0 * drive_s)
        phase = 2.0 * np.pi * np.cumsum(base_f) / SR
        eng = 0.35 * np.sin(phase) + 0.22 * np.sin(2 * phase) + 0.15 * np.sin(3 * phase) + 0.08 * np.sin(5 * phase)
        level = 0.16 if is_tr else 0.10
        sig_l = eng * (0.35 + 0.65 * drive_s) * atten * level
        # Track clatter: band-passed noise modulated by link-pass envelope:
        if is_tr:
            pitch_m = 0.15
            clat_freq = np.maximum(4.0, spd_f[idx0] / pitch_m)
            ph_c = 2.0 * np.pi * np.cumsum(clat_freq) / SR
            pulse = (0.5 + 0.5 * np.sin(ph_c)) ** 6
            n_cl = rng_master.standard_normal(n_cont)
            clat = np.convolve(n_cl, np.ones(5) / 5, mode="same") * pulse * 0.11 * drive_s * atten
            sig_l = sig_l + clat
        th = (pan_s + 1.0) * (math.pi / 4.0)
        # Smooth pan via short moving average:
        kern = np.ones(480) / 480
        pan_l = np.convolve(np.cos(th), kern, mode="same")
        pan_r = np.convolve(np.sin(th), kern, mode="same")
        buf_l += sig_l * pan_l
        buf_r += sig_l * pan_r

    # Global fade in/out and peak normalisation:
    fade_in = int(0.04 * SR)
    fade_out = int(0.25 * SR)
    buf_l[:fade_in] *= np.linspace(0, 1, fade_in)
    buf_r[:fade_in] *= np.linspace(0, 1, fade_in)
    buf_l[-fade_out:] *= np.linspace(1, 0, fade_out)
    buf_r[-fade_out:] *= np.linspace(1, 0, fade_out)

    peak = max(float(np.max(np.abs(buf_l))), float(np.max(np.abs(buf_r))), 1e-9)
    target_peak = 0.84  # ~ -1.5 dBFS
    norm_gain = target_peak / peak
    buf_l *= norm_gain
    buf_r *= norm_gain

    stereo = np.stack([buf_l, buf_r], axis=1)
    pcm = np.clip(np.round(stereo * 32767.0), -32768, 32767).astype("<i2")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(args.out), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())

    report = {
        "wav": str(args.out.resolve()),
        "sampleRate": SR,
        "channels": 2,
        "durationSeconds": round(len(pcm) / SR, 4),
        "preNormalisationPeak": round(peak, 4),
        "normalisationGain": round(norm_gain, 5),
        "postNormalisationPeakLinear": round(float(np.max(np.abs(pcm)) / 32767.0), 4),
        "eventCount": len(events_report),
        "events": events_report,
        "method": "Procedural synthesis from recorded simulation effects (seeded RNG), speed-of-sound 343 m/s fixed-point arrival delay, camera-relative equal-power pan, inverse-distance gain and air-absorption low-pass, continuous phase-integrated vehicle engine/track rattle and wind bed. No external samples, no AI audio.",
    }
    rep_path = args.report or args.out.with_suffix(".audio_report.json")
    rep_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {args.out} ({report['durationSeconds']} s, {report['eventCount']} discrete sound events, peak {report['postNormalisationPeakLinear']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
