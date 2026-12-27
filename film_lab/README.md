# Film Lab

## Record the source

Open **Turn review → Film lab** during a cinematic WEGO review. Choose **Current shot** for a quick test, or **Whole turn**. **Render MP4** samples the game at 24 fps and renders a clean 1120 × 504 picture without the interface. It uses the current graphics setting. Choose High in Preferences first for the more detailed lighting and focus effects. Closing the panel restores the previous camera, playhead and pause state.

**Save MP4** saves the version on screen. Save the original before experimenting. **View original** and **View result** switch versions near the same point in the movie. New captures and results are held in memory. Loading another operation, quitting or reloading can discard them. Opening an existing MP4 never overwrites the input file.

Recording needs WebCodecs H.264 support in a recent browser or Android System WebView. Sound uses the fixed-clock game effects track with AAC or Opus, when the device has an encoder. The player reports silent exports. The older desktop WebM recorder remains available. Android uses the system file picker to save a video. The Android app has no network permission and does not run the enhancement models. Transfer the file to the desktop, then select **Film lab → Open MP4** from the title screen.

## Desktop setup

Use the included Python launcher on the same computer as the renderer. Start it with `python3 start-local.py` from the game directory. On Windows use `python` in place of `python3`. The game and MP4 recording work without external software beyond the launcher and a capable browser. Post-processing additionally requires **FFmpeg** with libx264 and **ffprobe** on PATH. Restart the launcher after changing its environment. Use the printed address on 127.0.0.1. A generic static server cannot run these jobs.

Choose a constant-frame-rate replay MP4, at most 128 MiB, two minutes, 1920 × 1080 and 60 fps. Use a single shot first. Only one desktop job runs at a time. Outputs can be larger than the input limit. Keep the original for future edits.

| Selection | What runs | What leaves the computer |
|---|---|---|
| Render MP4 | Game renderer and browser encoders | Nothing |
| Upscale on CPU | Bundled FSRCNN model with OpenCV | Nothing |
| Wan restyle | Optional local Wan 2.1 video model | Nothing |
| Check cost | Local ffprobe and the estimated per-clip rate | Nothing |
| Send to Runway | Runway Aleph 2 with local fallback | An authenticated balance check, then silent clips and any reference image if the balance is sufficient |

### Local 2× upscale

Install the OpenCV contrib build in the launcher's Python environment. The tested setup used Python 3.12, FFmpeg 7.1 and OpenCV 4.11. Avoid installing multiple OpenCV variants in the same environment.

```sh
python3 -m pip install opencv-contrib-python-headless==4.11.0.86
python3 start-local.py
```

OpenCV contrib 4.14.0.94 also passed the local model test. Version 5.1.0.95 exposed the same API but could not read the TensorFlow graph. The launcher now checks model loading before enabling the action. The 128 MiB processing limit applies to edits. Larger MP4s can be played and saved locally.

Once installed, this mode works offline. It runs the included [FSRCNN weights](../CREDITS.md) on each frame. It doubles both dimensions while retaining camera motion, game art and audio. It cannot create photographic scenery or replace character models.

### Optional local generative edit

Install a CUDA build of PyTorch compatible with your GPU, a Diffusers release with [WanVideoToVideoPipeline](https://huggingface.co/docs/diffusers/api/pipelines/wan), Transformers, Accelerate, SentencePiece and Pillow. Set `IRON_WAN_DIR` to a local Diffusers directory for [Wan 2.1 T2V 1.3B](https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B-Diffusers) or its 14B counterpart. Use the complete directory with model_index.json and safetensors. Keep models outside the game folder. For example, on a CUDA machine with PyTorch already installed, run

```sh
python3 -m pip install diffusers transformers accelerate sentencepiece pillow
export IRON_WAN_DIR="$HOME/models/Wan2.1-T2V-1.3B-Diffusers"
python3 start-local.py
```

The local pipeline requests only files already present on disk. It uses CPU offloading, a maximum inference size of 832 × 480, strength 0.38 and a seed derived from the starting frame. It splits at known in-game camera cuts and processes up to 81 frames per window. A separately opened MP4 has no game camera metadata. Long takes can show seams. The output returns to the original dimensions and timing. A fixed seed helps repeatability but cannot guarantee identical GPU output. Model loading can take several minutes. On a missing dependency, unsuitable GPU or inference failure, the launcher tries the CPU upscaler if installed.

### Optional cloud edit

Set `RUNWAYML_API_SECRET` in the desktop launcher's environment using a Runway developer API key. Keep the key out of the game folder, the APK and browser storage. This is a separate account with its own paid API credits. Leave it unset to disable cloud processing.

1. Select **Check cost**. A local estimate uses 28 Runway API credits per second, rounded up per clip with a two-second minimum. Check [current pricing](https://docs.dev.runwayml.com/guides/pricing/) before submitting. The estimate is not a billing guarantee.
2. Optionally scrub to a frame and select an edited PNG or JPEG up to 8 MiB. Keep playback paused at the desired time. A reference belongs to the clip containing that time. It guides the cloud edit only.
3. **Send to Runway** checks the [organisation balance](https://docs.dev.runwayml.com/api/). If sufficient, the launcher sends a silent re-encode of each clip to the [video-to-video API](https://docs.dev.runwayml.com/api/#tag/Start-generating/paths/~1v1~1video_to_video/post). It sends no save, order log, game audio or hidden enemy positions. Clips are capped at eight seconds to fit the inline upload limit. The launcher prefers recorded camera cuts, including the reverse angle on a strike.
4. Each returned segment is checked and fitted to its original frame count. FFmpeg joins the parts and copies the source soundtrack. Low balance, an offline service or a failed edit falls back to local Wan, then to FSRCNN if installed. Otherwise the original remains available. Stopping does not reverse a submitted charge. The launcher never retries a paid submission automatically. Check Runway for any already accepted jobs before requesting another edit.

The game always plays the event log. AI versions are optional presentation copies. They may change markings, the number of people, weapon directions, impacts or timing within a shot. Use the original for any gameplay review.

## Verification

Run `python3 tests/test_film_lab.py` for credit gating, no paid retries, timing, sound, local inference and window boundaries. The real FSRCNN test needs OpenCV contrib. The Wan window test needs Pillow. Run `python3 tests/film_ui.py` with Chromium and Python Playwright for the cost and approval UI. Both suites use stand-ins for Runway and Wan inference. They need no credits. Run `python3 tests/replay.py` to check the game’s repeatable replay.
