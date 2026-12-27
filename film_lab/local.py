"""CPU super-resolution of a silent or sound-on replay. No network access."""

from pathlib import Path
import subprocess

MODEL = Path(__file__).with_name("FSRCNN_x2.pb")
CREDIT = (
    "Iron Front Command. Tank models adapted from Joanthan To, "
    "https://sketchfab.com/Toshueyi, CC BY 4.0 https://creativecommons.org/licenses/by/4.0/. "
    "Details at https://github.com/pdurney93/Panzer-mission/blob/main/CREDITS.md"
)


def create_model(cv2):
    sr = cv2.dnn_superres.DnnSuperResImpl_create()
    sr.readModel(str(MODEL))
    sr.setModel("fsrcnn", 2)
    return sr


def compatible(cv2):
    # Some OpenCV builds expose dnn_superres but cannot read this TensorFlow
    # graph. Do not advertise an unusable processor or use it as a fallback.
    try:
        create_model(cv2)
    except (AttributeError, cv2.error):
        return False
    return True


def enhance(source, output, progress=lambda _: None):
    import cv2

    cv2.setNumThreads(4)
    sr = create_model(cv2)
    capture = cv2.VideoCapture(str(source))
    encoder = None
    try:
        width, height, fps, total = [
            capture.get(k)
            for k in (
                cv2.CAP_PROP_FRAME_WIDTH,
                cv2.CAP_PROP_FRAME_HEIGHT,
                cv2.CAP_PROP_FPS,
                cv2.CAP_PROP_FRAME_COUNT,
            )
        ]
        if not (0 < width * height <= 1920 * 1080 and 0 < fps <= 60 and total > 0):
            raise ValueError("Expected an MP4 up to 1080p and 60 fps.")
        encoder = subprocess.Popen(
            [
                "ffmpeg",
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "bgr24",
                "-s",
                f"{int(width*2)}x{int(height*2)}",
                "-r",
                str(fps),
                "-i",
                "pipe:0",
                "-i",
                str(source),
                "-map",
                "0:v",
                "-map",
                "1:a:0?",
                "-c:v",
                "libx264",
                "-threads",
                "3",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "copy",
                "-metadata",
                "comment=" + CREDIT,
                "-movflags",
                "+faststart",
                str(output),
            ],
            stdin=subprocess.PIPE,
        )
        count = 0
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            progress(count / total)
            encoder.stdin.write(sr.upsample(frame).data)
            count += 1
        encoder.stdin.close()
        if encoder.wait() or count != round(total):
            raise ValueError("Incomplete local encode.")
        progress(1)
    finally:
        capture.release()
        if encoder and encoder.poll() is None:
            encoder.kill()
            encoder.wait()
