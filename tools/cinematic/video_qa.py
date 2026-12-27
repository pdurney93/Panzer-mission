"""Inspect the media itself, independent of the encoder's report."""
from fractions import Fraction
import json
import subprocess


def probe_video(path, frames, fps, require_audio=True):
    try:
        if not path.is_file():
            raise ValueError(f"Missing movie {path}")
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-count_frames", "-show_format",
             "-show_streams", "-of", "json", str(path)],
            capture_output=True, text=True, check=True)
        info = json.loads(probe.stdout)
        video = next(s for s in info["streams"] if s["codec_type"] == "video")
        audio = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
        duration = float(info["format"]["duration"])
        seconds = frames / fps
        checks = {
            "mp4Container": "mp4" in info["format"]["format_name"].split(","),
            "codecH264": video["codec_name"] == "h264",
            "pixFmtYuv420p": video["pix_fmt"] == "yuv420p",
            "frameCountMatch": int(video["nb_read_frames"]) == frames,
            "fpsMatch": all(Fraction(video[k]) == Fraction(str(fps))
                            for k in ("avg_frame_rate", "r_frame_rate")),
            "durationNearExpected": abs(duration - seconds) < .05 and
                abs(float(video["duration"]) - seconds) < .5 / fps,
            "startsAtZero": abs(float(video["start_time"])) < .5 / fps,
            "audioPresentIfRequired": audio is not None or not require_audio,
        }
        if audio:
            checks.update({
                "stereo48kAAC": audio["codec_name"] == "aac" and audio["channels"] == 2
                    and int(audio["sample_rate"]) == 48000,
                "audioAligned": abs(float(audio["start_time"])) < .025
                    and abs(float(audio["duration"]) - seconds) < .025,
            })
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(path),
                        "-f", "null", "-"], capture_output=True, check=True)
        return {
            "mp4": path.name, "bytes": path.stat().st_size, "duration": duration,
            "video": {k: video.get(k) for k in ("codec_name", "width", "height", "pix_fmt",
                                              "avg_frame_rate", "nb_read_frames")},
            "audio": {k: audio.get(k) for k in ("codec_name", "channels", "sample_rate",
                                                "duration")} if audio else None,
            "checks": checks, "pass": all(checks.values()),
        }
    except (OSError, ValueError, KeyError, StopIteration, ZeroDivisionError,
            subprocess.CalledProcessError) as exc:
        return {"pass": False, "error": str(exc) or "No video stream"}
