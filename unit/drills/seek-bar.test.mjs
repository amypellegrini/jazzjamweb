import { test } from "node:test";
import assert from "node:assert/strict";
import { createSeekBar } from "../../src/assets/js/drills/seek-bar.mjs";

// A stand-in bar, 216 px wide from x = 100, with a 16 px handle: its middle travels from 108 to 308.
function fakeBar() {
  const part = (extra = {}) => {
    const listeners = {};
    return {
      attributes: {},
      addEventListener: (type, fn) => (listeners[type] = fn),
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      fire: (type, event = {}) => listeners[type]?.({ isPrimary: true, button: 0, pointerId: 1, timeStamp: 0, preventDefault() {}, ...event }),
      ...extra,
    };
  };
  const input = part({ value: "0", focus() {} });
  const parts = { ".drills-seek": input, ".drills-progress-handle": { offsetWidth: 16 } };
  const bar = part({
    style: { setProperty: (name, value) => (bar.at = Number(value)) },
    querySelector: (selector) => parts[selector],
    getBoundingClientRect: () => ({ left: 100, width: 216 }),
    setPointerCapture() {},
  });
  return { bar, input };
}
function setUp(options = {}) {
  const { bar, input } = fakeBar();
  const sought = [];
  const seekBar = createSeekBar(bar, { seek: (at) => sought.push(at), ...options });
  return { bar, input, sought, seekBar };
}

test("shows where it is on the bar and to assistive technology", () => {
  const { bar, input, seekBar } = setUp();
  seekBar.show(0.254);
  assert.equal(bar.at, 0.254);
  assert.equal(Number(input.value), 25.4);
  assert.equal(input.attributes["aria-valuetext"], "25%");
});

test("a click puts the handle's middle under the pointer and jumps there once", () => {
  const { bar, sought } = setUp();
  bar.fire("pointerdown", { clientX: 158 });
  assert.equal(bar.at, 0.25);
  assert.deepEqual(sought, [], "nothing jumps until the pointer lets go");
  bar.fire("pointerup", { clientX: 158 });
  bar.fire("lostpointercapture");
  assert.deepEqual(sought, [0.25]);
});

test("a drag follows the pointer, not the run, and jumps to where it lets go", () => {
  const { bar, sought, seekBar } = setUp();
  bar.fire("pointerdown", { clientX: 108 });
  assert.equal(seekBar.dragging(), true);
  bar.fire("pointermove", { clientX: 208 });
  seekBar.show(0.01); // the run goes on meanwhile
  assert.equal(bar.at, 0.5);
  bar.fire("pointermove", { clientX: 900 });
  assert.equal(bar.at, 1, "no further than the end");
  bar.fire("pointerup", { clientX: 258 });
  assert.equal(seekBar.dragging(), false);
  assert.deepEqual(sought, [0.75]);
  bar.fire("pointermove", { clientX: 108 });
  assert.equal(bar.at, 0.75, "a pointer that only passes over it moves nothing");
});

test("a drag the browser takes away goes back to where the run is", () => {
  const { bar, sought, seekBar } = setUp();
  seekBar.show(0.2);
  bar.fire("pointerdown", { clientX: 258 });
  seekBar.show(0.3);
  bar.fire("pointercancel");
  bar.fire("lostpointercapture");
  assert.equal(bar.at, 0.3);
  assert.deepEqual(sought, []);
});

test("leaves other buttons, a second finger and a press that is not for it alone", () => {
  const { bar, sought } = setUp({ accepts: (event) => event.timeStamp > 500 });
  for (const event of [{ button: 2, timeStamp: 900 }, { isPrimary: false, timeStamp: 900 }, { timeStamp: 100 }]) {
    bar.fire("pointerdown", { clientX: 208, ...event });
    bar.fire("pointerup", { clientX: 208, ...event });
  }
  assert.deepEqual(sought, []);
});

test("jumps with the slider's own keys, and with a screen reader's gestures, which change its value", () => {
  const { bar, input, sought } = setUp();
  input.value = "40";
  input.fire("input");
  assert.equal(bar.at, 0.4);
  assert.deepEqual(sought, [0.4]);
});

test("says where the handle is each time the pointer moves it, and where it goes back to", () => {
  const moves = [];
  const { bar, sought, seekBar } = setUp({ moved: () => moves.push(seekBar.at()) });
  seekBar.show(0.2);
  assert.equal(seekBar.at(), 0.2);
  assert.deepEqual(moves, [], "the run's own progress is no move of the student's");
  bar.fire("pointerdown", { clientX: 158 });
  bar.fire("pointermove", { clientX: 208 });
  bar.fire("lostpointercapture");
  assert.deepEqual(moves, [0.25, 0.5, 0.2]);
  assert.deepEqual(sought, []);
});
