import { test } from "node:test";
import assert from "node:assert/strict";
import { displayBudget } from "../field/daylight.js";

test("Desktop High uses multisampling at 1080p and keeps UHD native", () => {
  assert.deepEqual(displayBudget(1920, 1080, 1, true, false, false), {
    ratio: 1,
    samples: 4,
    shadow: 3072,
  });
  assert.deepEqual(displayBudget(3840, 2160, 2, true, false, false), {
    ratio: 1,
    samples: 0,
    shadow: 3072,
  });
  const scaled = displayBudget(2560, 1440, 2, true, false, false);
  assert.equal(scaled.ratio, 1.5);
  assert.equal(scaled.samples, 0);
  assert.equal(displayBudget(5120, 2880, 1, true, false, false).ratio, 1);
});
test("Handheld, software and Performance budgets bypass multisampling", () => {
  assert.deepEqual(displayBudget(900, 450, 3, true, true, false), {
    ratio: 1.2,
    samples: 0,
    shadow: 1536,
  });
  assert.deepEqual(displayBudget(900, 450, 2, true, false, true), {
    ratio: 1.5,
    samples: 0,
    shadow: 2048,
  });
  for (const handheld of [true, false])
    assert.deepEqual(displayBudget(1920, 1080, 3, false, handheld, false), {
      ratio: 1,
      samples: 0,
      shadow: 1024,
    });
});
