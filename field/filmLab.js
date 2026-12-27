import { inApp } from "./touch.js";
import { stopEffects } from "./foley.js";

const archive = new WeakMap();
const wait = () => new Promise((resolve) => setTimeout(resolve, 0));
async function post(path, body, headers = {}, signal) {
  const reply = await fetch("/film/" + path, {
    method: "POST",
    headers: { "X-Iron-Film": "1", ...headers },
    body,
    signal,
  });
  if (!reply.ok)
    throw new Error(
      "Start the game with the desktop launcher to enable processing.",
    );
  return reply;
}

// The local launcher sends progress lines, then a byte count and the MP4.
async function receive(reply, progress) {
  const reader = reply.body.getReader(),
    chunks = [];
  let text = "",
    result;
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let start = 0;
    while (start < value.length && !result) {
      const end = value.indexOf(10, start);
      if (end < 0) {
        text += decoder.decode(value.subarray(start));
        start = value.length;
        break;
      }
      const row = JSON.parse(text + decoder.decode(value.subarray(start, end)));
      text = "";
      start = end + 1;
      if (row.error) throw new Error(row.error);
      if (row.mode) result = row;
      else progress(row.step, row.fraction);
    }
    if (start < value.length) chunks.push(value.subarray(start));
  }
  const blob = new Blob(chunks, { type: "video/mp4" });
  if (!result || blob.size !== result.size)
    throw new Error(
      "The output was interrupted. Keep your original and check any paid tasks before retrying.",
    );
  return { ...result, blob };
}

async function save(blob, name) {
  if (inApp) {
    const bridge = window.FilmSave;
    if (!bridge || !bridge.begin(blob.size))
      throw new Error(
        "Cannot start an Android export. Check free space and close any open file picker.",
      );
    try {
      for (let offset = 0; offset < blob.size; offset += 196608) {
        const bytes = new Uint8Array(
          await blob.slice(offset, offset + 196608).arrayBuffer(),
        );
        let data = "";
        for (let i = 0; i < bytes.length; i += 16384)
          data += String.fromCharCode(...bytes.subarray(i, i + 16384));
        if (!bridge.write(btoa(data)))
          throw new Error("Unable to write the video.");
        if (offset % 786432 === 0) await wait();
      }
      bridge.save();
    } catch (e) {
      bridge.cancel();
      throw e;
    }
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
}

export async function openFilmLab(game) {
  if (document.querySelector(".film-lab")) return;
  const p = game?.playback,
    cinema = game?.view.cinema;
  if (p && (!cinema?.film || p.recording)) return;
  const wasPlaying = p && !p.paused;
  const shot =
    cinema?.film.shots.find((s) => p.elapsed < s.at + s.length) ??
    cinema?.film.shots.at(-1);
  if (p) {
    stopEffects(p);
    p.paused = true;
    p.offline = true;
    game.labOpen = true;
    game.emit();
  }
  const modal = document.createElement("dialog");
  modal.className = "film-lab";
  modal.setAttribute("aria-label", "Film lab");
  modal.innerHTML = `
    <header><div><span class="fl-small">IRON FRONT COMMAND &nbsp; / &nbsp; AFTER ACTION</span>
      <h2>FILM LAB</h2></div><button data-fl="exit" aria-label="Close film lab">✕</button></header>
    <div class="fl-screen"><video controls playsinline hidden></video>
      <div data-fl="empty">Open a replay MP4</div>
      <div data-fl="mark" class="fl-small" hidden>ORIGINAL</div></div>
    <div class="fl-line">
      <div data-fl="record"><select aria-label="Capture range"><option value="turn">Whole turn</option><option value="shot">Current shot</option></select>
      <button class="primary" data-fl="capture">Render MP4</button></div>
      <button data-fl="open">Open MP4</button><input type="file" accept="video/mp4,.mp4" hidden data-fl="file">
      <button data-fl="compare" hidden>View original</button><button data-fl="save" disabled>Save MP4</button>
    </div>
    <section data-fl="finish">
      <div class="fl-options">
        <div><div class="fl-small">OFFLINE &nbsp; / &nbsp; FREE</div><h3>Local 2×</h3><p data-fl="localInfo">Checking local model…</p>
        <div class="fl-line"><button disabled data-fl="local">Upscale on CPU</button><button data-fl="wan" hidden>Wan restyle</button></div></div>
        <div><div class="fl-small">RUNWAY &nbsp; / &nbsp; PAID</div><h3>Aleph 2</h3>
        <p data-fl="cloudInfo">Checking configuration…</p>
        <button disabled data-fl="cloud">Check cost</button></div>
      </div>
      <div data-fl="consent" hidden>
        <strong data-fl="price"></strong>
        <p>Runway receives a silent copy and any selected reference. The edit can change battle details. If credits or service are unavailable, the local model runs when installed. A partial cloud render may still cost credits.</p>
        <label>Optional reference at <span data-fl="time"></span> <input type="file" accept="image/png,image/jpeg" data-fl="guide"></label>
        <div class="fl-line"><button data-fl="pay" class="primary">Send to Runway</button><button data-fl="back">Back</button></div>
      </div>
    </section>
    <p data-fl="phone" hidden>Save this MP4 and open it in Film Lab on desktop for local upscaling or a paid restyle. This app stays offline.</p>
    <footer><progress max="1" hidden></progress><span data-fl="status" role="status"></span><button data-fl="cancel" hidden>Stop</button></footer>`;
  document.body.append(modal);
  const el = (n) => modal.querySelector('[data-fl="' + n + '"]');
  const video = modal.querySelector("video"),
    bar = modal.querySelector("progress"),
    range = modal.querySelector("select");
  const status = (s) => (el("status").textContent = s);
  let controller,
    source,
    edited,
    showing,
    preview,
    flags = {},
    quoted = 0;
  const tooLarge = () => source?.blob.size > (flags.maxMB || 128) * 1024 ** 2;
  const enable = () => {
    const unavailable = !!controller || !source || tooLarge();
    el("wan").hidden = !flags.wan;
    el("wan").disabled = unavailable;
    el("local").disabled = unavailable || !flags.local;
    el("cloud").disabled = unavailable || !flags.cloud;
    el("save").disabled = !!controller || !showing;
    for (const n of ["open", "capture", "compare", "pay", "back", "guide"])
      el(n).disabled = !!controller;
    range.disabled = !!controller;
    el("cancel").hidden = bar.hidden = !controller;
  };
  function show(item) {
    const at = video.currentTime || 0;
    video.pause();
    if (preview) URL.revokeObjectURL(preview);
    showing = item;
    preview = URL.createObjectURL(item.blob);
    video.src = preview;
    if (edited) video.currentTime = at;
    el("time").textContent = (edited ? at : 0).toFixed(2) + " s";
    video.hidden = el("mark").hidden = false;
    el("mark").textContent =
      item === source
        ? "ORIGINAL"
        : item.mode === "wan"
          ? "WAN RESTYLE"
          : item.mode === "cloud"
            ? "AI RESTYLE"
            : "LOCAL 2×";
    el("empty").hidden = true;
    el("compare").hidden = !edited;
    el("compare").textContent =
      item === source ? "View result" : "View original";
    enable();
  }
  function setSource(item) {
    source = item;
    edited = null;
    el("consent").hidden = true;
    el("guide").value = "";
    quoted = 0;
    show(source);
  }
  function progress(message, n) {
    status(message);
    if (n === undefined) bar.removeAttribute("value");
    else bar.value = n;
  }
  async function work(fn) {
    if (controller) return;
    controller = new AbortController();
    video.pause();
    enable();
    progress("Preparing…");
    try {
      await fn(controller.signal);
    } catch (e) {
      status(
        controller.signal.aborted
          ? "Stopped. Already submitted tasks may still incur charges."
          : e.message,
      );
    } finally {
      controller = null;
      enable();
    }
  }
  const close = () => {
    if (controller) {
      controller.abort();
      return;
    }
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (preview) URL.revokeObjectURL(preview);
    modal.close();
    modal.remove();
    if (game) game.labOpen = false;
    if (p && game.playback === p) {
      p.offline = false;
      p.paused = !wasPlaying;
      p.lastTime = performance.now();
      game.playbackDirty = true;
      game.emit();
    }
  };
  modal.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  el("exit").onclick = close;
  el("cancel").onclick = () => controller?.abort();
  el("capture").onclick = () =>
    work(async (signal) => {
      const { captureFilm } = await import("./filmCapture.js");
      const single = range.value === "shot";
      const item = await captureFilm(
        game,
        single ? shot.at : 0,
        single ? shot.at + shot.length : cinema.film.duration,
        (n) => progress("Rendering MP4 · " + Math.round(n * 100) + "%", n),
        signal,
      );
      setSource(item);
      archive.set(p.clip, { source });
      status(
        item.sound
          ? "MP4 ready with the original sound effects."
          : "MP4 ready without sound. This device has no supported audio encoder.",
      );
    });
  el("open").onclick = () => el("file").click();
  el("file").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    // Playback and saving share the local File URL. No request body or
    // decoded copy of a large movie is needed for either action.
    setSource({ blob: file, cuts: [] });
    status(tooLarge() ? file.name+" · Playback and saving only. Processing limit "+
      (flags.maxMB || 128)+" MiB." : file.name);
  };
  el("compare").onclick = () => show(showing === source ? edited : source);
  el("save").onclick = () =>
    work(async () => {
      await save(
        showing.blob,
        "Iron-Front-" + (showing.mode || "original") + ".mp4",
      );
      status(
        inApp
          ? "Choose a destination on your device."
          : "MP4 sent to downloads.",
      );
    });
  const headers = () => ({ "X-Shots": JSON.stringify(source.cuts) });
  el("cloud").onclick = () =>
    work(async (signal) => {
      show(source);
      progress("Calculating the estimate on this computer…");
      const result = await (
        await post("quote", source.blob, headers(), signal)
      ).json();
      if (result.error) throw new Error(result.error);
      quoted = result.credits;
      el("price").textContent =
        "Estimate · " +
        quoted +
        " API credits for " +
        result.parts +
        " clip" +
        (result.parts === 1 ? "" : "s");
      el("pay").textContent = "Send to Runway · ~" + quoted + " credits";
      el("consent").hidden = false;
      el("consent").scrollIntoView({ block: "nearest" });
      status("Scrub to the reference frame if you want to guide the edit.");
    });
  video.ontimeupdate = () =>
    (el("time").textContent = video.currentTime.toFixed(2) + " s");
  el("back").onclick = () => {
    el("consent").hidden = true;
    status("No upload made.");
  };
  const render = (budget, wan = false) =>
    work(async (signal) => {
      const guide = budget ? el("guide").files[0] : null;
      if (guide?.size > 8 * 1024 ** 2)
        throw new Error("Choose a reference under 8 MiB.");
      const h = {
        ...headers(),
        "X-Local-Model": wan ? "wan" : "cpu",
        "X-Credit-Limit": String(budget),
        "X-Reference": String(guide?.size || 0),
        "X-Second": String(video.currentTime),
      };
      el("consent").hidden = true;
      progress(
        budget ? "Checking the Runway balance…" : "Starting the local model…",
      );
      const reply = await post(
        "render",
        guide ? new Blob([source.blob, guide]) : source.blob,
        h,
        signal,
      );
      const result = await receive(reply, (mode, f) =>
        progress(
          (mode === "wan" ? "Wan" : mode === "local" ? "Local 2×" : "Runway") +
            " · " +
            Math.round(100 * f) +
            "%",
          f,
        ),
      );
      if (result.mode !== "original") {
        edited = result;
        if (p && archive.get(p.clip)?.source === source)
          archive.set(p.clip, { source, edited });
        show(edited);
      }
      status(
        [
          result.note,
          result.mode === "original"
            ? "Original retained."
            : "Finished. Compare both versions before saving.",
        ]
          .filter(Boolean)
          .join(" "),
      );
    });
  el("wan").onclick = () => render(0, true);
  el("local").onclick = () => render(0);
  el("pay").onclick = () => {
    if (quoted > 0) render(quoted);
  };
  el("finish").hidden = el("open").hidden = inApp;
  el("phone").hidden = !inApp;
  el("record").hidden = !p;
  modal.showModal();
  if (p) {
    range.options[0].textContent =
      "Whole turn · " + cinema.film.duration.toFixed(1) + "s";
    range.options[1].textContent =
      "Current shot · " + shot.length.toFixed(1) + "s";
    const cached = archive.get(p.clip);
    if (cached) {
      source = cached.source;
      edited = cached.edited;
      show(edited || source);
    } else {
      game.view.render();
      el("empty").textContent = "";
      el("empty").style.backgroundImage =
        "url(" + game.canvas.toDataURL("image/jpeg", 0.85) + ")";
    }
    status("Capture this shot or the full turn at 24 fps.");
  } else status("Select a replay MP4 up to 1080p and two minutes.");
  if (inApp) return;
  if (location.hostname === "127.0.0.1") {
    try {
      flags = await (await post("status")).json();
    } catch {}
  }
  if (flags.wan) modal.querySelector("h3").textContent = "Local models";
  el("localInfo").textContent = flags.wan
    ? "Wan edits the footage on your GPU. CPU upscaling keeps the original design."
    : flags.local
      ? "Adds resolution with FSRCNN. Keeps the action and sound."
      : "Requires FFmpeg and a compatible OpenCV contrib build. Tested with 4.14.0.94.";
  el("cloudInfo").textContent = flags.cloud
    ? "Video restyle · " +
      flags.rate +
      " credits/s, 2 s minimum per clip. Check cost before sending."
    : "Start the desktop launcher with FFmpeg and RUNWAYML_API_SECRET to enable video restyling.";
  enable();
}
