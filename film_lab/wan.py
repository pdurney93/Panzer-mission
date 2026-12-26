"""Optional video-to-video path for a locally installed Wan 2.1 Diffusers checkpoint."""

import importlib.util
import math
import os
from pathlib import Path
import subprocess
from .local import CREDIT


def available():
    path = os.getenv("IRON_WAN_DIR")
    return bool(
        path
        and (Path(path) / "model_index.json").is_file()
        and all(
            importlib.util.find_spec(name)
            for name in ("torch", "diffusers", "transformers", "accelerate", "PIL")
        )
    )


def load():
    import torch
    from diffusers import (
        AutoencoderKLWan,
        WanVideoToVideoPipeline,
        UniPCMultistepScheduler,
    )

    if not torch.cuda.is_available():
        raise RuntimeError("Wan needs CUDA.")
    path = Path(os.environ["IRON_WAN_DIR"]).resolve()
    options = dict(local_files_only=True, use_safetensors=True)
    vae = AutoencoderKLWan.from_pretrained(
        path, subfolder="vae", torch_dtype=torch.float32, **options
    )
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    pipeline = WanVideoToVideoPipeline.from_pretrained(
        path, vae=vae, torch_dtype=dtype, **options
    )
    pipeline.scheduler = UniPCMultistepScheduler.from_config(
        pipeline.scheduler.config, flow_shift=3.0
    )
    pipeline.enable_model_cpu_offload()

    def transform(images, offset):
        result = pipeline(
            video=images,
            height=images[0].height,
            width=images[0].width,
            generator=torch.Generator(device="cuda").manual_seed(1945 + offset),
            prompt="Live action historical WWII film, natural spring light, weathered steel, authentic uniforms, photorealistic muddy terrain, detailed woodland, preserve the source subjects, camera and action.",
            negative_prompt="new people, new vehicles, extra objects, changing direction, miniatures, toy, plastic, game graphics, letters, captions, logo, flicker",
            guidance_scale=5.0,
            strength=0.38,
            num_inference_steps=30,
            output_type="pil",
        )
        return result.frames[0]

    return transform


def groups(count, fps, cuts):
    edges = sorted(
        {0, count, *[round(float(t) * fps) for t in cuts if 0 < float(t) < count / fps]}
    )
    for start, end in zip(edges, edges[1:]):
        pieces = math.ceil((end - start) / 81)
        for i in range(pieces):
            yield (
                start + round((end - start) * i / pieces),
                start + round((end - start) * (i + 1) / pieces),
            )


def render_video(source, output, info, cuts, progress):
    from PIL import Image

    count, fps, w, h = info
    scale = min(832 / w, 480 / h)
    width, height = (max(16, round(v * scale / 16) * 16) for v in (w, h))
    progress("wan", 0)
    transform = load()
    # FFmpeg preserves frame order. Each diffusion window ends at a cut or at
    # the 81-frame limit. Pad to 4n+1 for the causal VAE, then discard padding.
    decode = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-i",
        str(source),
        "-map",
        "0:v:0",
        "-vf",
        f"scale={width}:{height}",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-fps_mode",
        "passthrough",
        "pipe:1",
    ]
    encode = [
        "ffmpeg",
        "-y",
        "-v",
        "error",
        "-nostdin",
        "-f",
        "rawvideo",
        "-s",
        f"{width}x{height}",
        "-pix_fmt",
        "rgb24",
        "-r",
        str(fps),
        "-i",
        "pipe:0",
        "-i",
        str(source),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0?",
        "-vf",
        f"scale={w}:{h},setsar=1",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "16",
        "-c:a",
        "copy",
        "-metadata",
        "comment=" + CREDIT,
        "-movflags",
        "+faststart",
        str(output),
    ]
    with subprocess.Popen(decode, stdout=subprocess.PIPE) as reader, subprocess.Popen(
        encode, stdin=subprocess.PIPE
    ) as writer:
        try:
            for start, end in groups(count, fps, cuts):
                progress("wan", start / count)
                batch = [
                    Image.frombytes(
                        "RGB", (width, height), reader.stdout.read(width * height * 3)
                    )
                    for _ in range(end - start)
                ]
                while len(batch) < 5 or len(batch) % 4 != 1:
                    batch.append(batch[-1])
                frames = transform(batch, start)
                if len(frames) < end - start:
                    raise ValueError("Short Wan output.")
                for image in frames[: end - start]:
                    if image.size != (width, height):
                        raise ValueError("Wan output size changed.")
                    writer.stdin.write(image.convert("RGB").tobytes())
            writer.stdin.close()
            if reader.wait(timeout=15) or writer.wait(timeout=120):
                raise ValueError("Incomplete encode.")
        finally:
            for process in (reader, writer):
                if process.poll() is None:
                    process.kill()
