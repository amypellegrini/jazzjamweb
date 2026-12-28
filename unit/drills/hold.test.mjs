import { test } from "node:test";
import assert from "node:assert/strict";
import { repeatDelay } from "../../src/assets/js/drills/hold.mjs";

test("waits longest before the first repeat, so a short press stays a click", () => {
  assert.ok(repeatDelay(0) >= 300);
  for (let steps = 1; steps < 50; steps++) assert.ok(repeatDelay(steps) < repeatDelay(0));
});

test("repeats faster and faster, down to a pace that can still be followed", () => {
  for (let steps = 1; steps < 50; steps++) assert.ok(repeatDelay(steps + 1) <= repeatDelay(steps));
  assert.ok(repeatDelay(10) < repeatDelay(1) / 2);
  assert.equal(repeatDelay(50), 60);
});
