// Negotiate before constructing Three.js. Its constructor installs listeners
// and a canvas cannot change attributes once getContext has succeeded.
export function createGraphics(canvas, Renderer, mobileMSAA) {
  const minimal = {
    antialias: false,
    preserveDrawingBuffer: false,
    powerPreference: "default",
  };
  const profiles = [
    { ...minimal, alpha: false, antialias: mobileMSAA },
    minimal,
    { ...minimal, powerPreference: "low-power" },
    {},
    { antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" },
  ];
  const report = { attempts: [], losses: 0, restored: 0 };
  window.__IRON_GRAPHICS__ = report;
  function captureFailure(event) {
    report.attempts.at(-1).error = event.statusMessage || "WebGL2 creation failed";
  }
  canvas.addEventListener("webglcontextcreationerror", captureFailure);
  let gl;
  try {
    for (const options of profiles) {
      const attempt = { options };
      report.attempts.push(attempt);
      try {
        gl = canvas.getContext("webgl2", options);
      } catch (error) {
        attempt.error = error.message;
      }
      if (gl) break;
      attempt.error ||= "The browser returned no WebGL2 context";
    }
  } finally {
    canvas.removeEventListener("webglcontextcreationerror", captureFailure);
  }
  if (!gl) {
    console.error("Iron Front WebGL2 initialization failed", report);
    throw new Error(report.attempts.at(-1).error);
  }
  report.attributes = gl.getContextAttributes();
  report.version = gl.getParameter(gl.VERSION);
  report.renderer = gl.getParameter(gl.RENDERER);
  if (/WebKit|Mozilla|^WebGL/i.test(report.renderer)) {
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    if (debug) report.renderer = gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  }
  report.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  try {
    return new Renderer({ canvas, context: gl, ...report.attributes });
  } catch (error) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
}

export function softwareRenderer(name) {
  return /SwiftShader|llvmpipe|softpipe|Software|lavapipe/i.test(name);
}

export function initialQuality(requested, name) {
  if (softwareRenderer(name)) return "low";
  if (requested) return requested;
  return /Intel.*(?:U?HD Graphics|UHD\b)/i.test(name) ? "balanced" : "high";
}

// Three restores its own GL state first. The game also owns generated lighting
// targets, and must not advance simulation or replay while the screen is lost.
export function monitorGraphics(game) {
  const { canvas, view, loop } = game;
  const report = window.__IRON_GRAPHICS__;
  const notice = document.createElement("dialog");
  notice.setAttribute("aria-live", "polite");
  let resume = false;
  let timer;
  function recoveryFailed() {
    notice.textContent = "Still waiting for WebGL2. If graphics do not recover, reload to resume from the last save.";
  }
  function lost(event) {
    event.preventDefault();
    report.losses++;
    resume = loop.running;
    loop.stop();
    notice.textContent = "Graphics interrupted. Waiting for the browser to restore the battlefield…";
    notice.showModal();
    timer = setTimeout(recoveryFailed, 15000);
    console.warn("Iron Front WebGL2 context lost", event.statusMessage, report);
    view.releaseGraphics();
  }
  function restored() {
    clearTimeout(timer);
    try {
      view.restoreGraphics();
      report.restored++;
      notice.close();
      if (resume) loop.start();
      console.info("Iron Front WebGL2 context restored", report);
    } catch (error) {
      console.error("Iron Front graphics recovery failed", error);
      recoveryFailed();
    }
  }
  function disposeMonitor() {
    clearTimeout(timer);
    notice.remove();
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
  }
  document.body.appendChild(notice);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  return disposeMonitor;
}
