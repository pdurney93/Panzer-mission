import { Muxer, ArrayBufferTarget } from "./mp4-muxer.js";
import { sampleFilm } from "./director.js";
import { rate, mixEffects } from "./foley.js";

export const fps = 24;
const width = 1120,
  height = 504;
const microseconds = (t) => Math.round(t * 1e6);

async function codecs() {
  const video = {
    codec: "avc1.42001f",
    avc: { format: "avc" },
    width,
    height,
    framerate: fps,
    bitrate: 7000000,
    latencyMode: "realtime",
  };
  if (
    !window.VideoEncoder ||
    !(await VideoEncoder.isConfigSupported(video)).supported
  )
    throw new Error(
      "MP4 recording needs a current browser or WebView with H.264 encoding.",
    );
  if (window.AudioEncoder) {
    for (const codec of ["mp4a.40.2", "opus"]) {
      const audio = {
        codec,
        sampleRate: rate,
        numberOfChannels: 1,
        bitrate: 96000,
      };
      if ((await AudioEncoder.isConfigSupported(audio)).supported)
        return { video, audio };
    }
  }
  return { video };
}

export async function captureFilm(game, start, end, progress, signal) {
  const { video, audio } = await codecs();
  const view = game.view,
    p = game.playback,
    c = view.cinema;
  const first = Math.ceil(start * fps),
    last = Math.ceil(end * fps);
  if (last - first > fps * 120)
    throw new Error("Choose a single shot for turns longer than two minutes.");
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height, frameRate: fps },
    ...(audio
      ? {
          audio: {
            codec: audio.codec === "opus" ? "opus" : "aac",
            sampleRate: rate,
            numberOfChannels: 1,
          },
        }
      : {}),
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });
  let failure, sound;
  const error = (e) => {
    failure = e;
  };
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error,
  });
  const frame = document.createElement("canvas");
  frame.width = width;
  frame.height = height;
  const ctx = frame.getContext("2d", { alpha: false });
  const wasDirected = c.directed;
  try {
    encoder.configure(video);
    c.directed = true;
    view.resize(width, height);
    await Promise.all(
      view.battlefieldTextures.map((t) => t.userData.pending?.decode?.()),
    );
    for (let n = first; n < last; n++) {
      signal.throwIfAborted();
      if (game.playback !== p || view.cinema !== c)
        throw new Error("The replay ended.");
      if (failure) throw failure;
      view.updateCinema(n / fps);
      view.render();
      ctx.drawImage(game.canvas, 0, 0, width, height);
      const i = n - first,
        timestamp = microseconds(i / fps);
      const f = new VideoFrame(frame, {
        timestamp,
        duration: microseconds((i + 1) / fps) - timestamp,
      });
      try {
        encoder.encode(f, { keyFrame: i % (2 * fps) === 0 });
      } finally {
        f.close();
      }
      if (encoder.encodeQueueSize > 5) await encoder.flush();
      progress((i + 1) / (last - first));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await encoder.flush();
    if (audio) {
      sound = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error,
      });
      sound.configure(audio);
      const pcm = mixEffects(c.film, c.soundCues).subarray(
        (first * rate) / fps,
        (last * rate) / fps,
      );
      for (let i = 0; i < pcm.length; i += 2400) {
        const data = pcm.subarray(i, i + 2400);
        const block = new AudioData({
          data,
          format: "f32",
          numberOfFrames: data.length,
          numberOfChannels: 1,
          sampleRate: rate,
          timestamp: microseconds(i / rate),
        });
        try {
          sound.encode(block);
        } finally {
          block.close();
        }
        if (sound.encodeQueueSize > 20) await sound.flush();
      }
      await sound.flush();
    }
    if (failure) throw failure;
    muxer.finalize();
    const blob = new Blob([target.buffer], { type: "video/mp4" });
    // Include the reverse angle within a gun shot so a video model need
    // not interpolate between two unrelated points on the map.
    const cuts = [];
    for (const shot of c.film.shots) {
      if (shot.at >= end || shot.at + shot.length <= start) continue;
      const at = Math.ceil(shot.at * fps) - first;
      if (at > 0) cuts.push(at / fps);
      if (
        !["gun", "impact"].includes(shot.kind) ||
        shot.s.event.sourceVisible === false
      )
        continue;
      const s = shot.s,
        cut =
          s.start +
          s.impact -
          Math.min(0.09, Math.max(0, s.impact - s.muzzleAt) * 0.24);
      for (
        let n = Math.max(first, Math.ceil(shot.at * fps));
        n < Math.min(last, (shot.at + shot.length) * fps);
        n++
      ) {
        if (sampleFilm(c.film, n / fps).time >= cut) {
          if (n > first) cuts.push((n - first) / fps);
          break;
        }
      }
    }
    return { blob, cuts, sound: !!audio };
  } finally {
    if (encoder.state !== "closed") encoder.close();
    if (sound && sound.state !== "closed") sound.close();
    view.resize(window.innerWidth, window.innerHeight);
    if (view.cinema === c) {
      c.directed = wasDirected;
      c.flags.clear();
      view.updateCinema(p.elapsed);
      view.render();
    }
  }
}
