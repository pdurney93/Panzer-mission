import { test } from "node:test";
import assert from "node:assert/strict";
import { createGraphics, initialQuality } from "../field/graphics.js";

test("WebGL2 retries use different attributes and construct Three only once", function retry() {
  const calls = [];
  const canvas = new EventTarget();
  const context = {
    getParameter: function getParameter() { return "Intel UHD Graphics 630"; },
    getContextAttributes: function attributes() { return calls.at(-1); },
  };
  canvas.getContext = function getContext(type, options) {
    assert.equal(type, "webgl2");
    calls.push(options);
    if (calls.length === 1) {
      const failure = new Event("webglcontextcreationerror");
      failure.statusMessage = "Opaque buffer rejected";
      canvas.dispatchEvent(failure);
      return null;
    }
    if (calls.length === 2) throw new Error("Preference rejected");
    return context;
  };
  let instances = 0;
  function Renderer(options) {
    instances++;
    assert.equal(options.canvas, canvas);
    assert.equal(options.context, context);
  }
  globalThis.window = {};
  try {
    createGraphics(canvas, Renderer, false);
    assert.equal(instances, 1);
    assert.equal(calls.length, 3);
    assert.equal(calls[0].alpha, false);
    assert.deepEqual(calls[1], {
      preserveDrawingBuffer: false, antialias: false, powerPreference: "default",
    });
    assert.equal(calls[2].powerPreference, "low-power");
    const attempts = window.__IRON_GRAPHICS__.attempts;
    assert.equal(attempts[0].error, "Opaque buffer rejected");
    assert.equal(attempts[1].error, "Preference rejected");
    canvas.dispatchEvent(new Event("webglcontextcreationerror"));
    assert.equal(attempts[2].error, undefined);
  } finally {
    delete globalThis.window;
  }
});

test("Initial settings respect hardware preferences and avoid software MSAA", function settings() {
  assert.equal(initialQuality(null, "Intel(R) HD Graphics 400, or similar"), "balanced");
  assert.equal(initialQuality("high", "Intel UHD Graphics 630"), "high");
  assert.equal(initialQuality(null, "GeForce GTX 1050"), "high");
  assert.equal(initialQuality("high", "llvmpipe, or similar"), "low");
  assert.equal(initialQuality(null, "ANGLE (Google, Vulkan SwiftShader)"), "low");
});
