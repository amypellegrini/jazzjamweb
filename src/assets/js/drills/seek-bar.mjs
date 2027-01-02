// The Drills box's progress bar, which is also how to jump to another point (#220): a range input
// that is drawn by the elements beside it (.drills-progress in drills.css). The input takes the
// focus, the keys and a screen reader's gestures. Pointers are followed here instead, the same way
// for a mouse, a pen and a finger, as browsers differ in what a tap on a range input's track does.
//
// The bar moves with the run (show) until it is held; then it moves with the pointer, and the run
// goes on where it was until the pointer lets go.

/**
 * @param bar     the .drills-progress element
 * @param seek    called with the point chosen, 0 to 1: once a press or a drag, on letting go, and
 *                on every step of the slider's keys
 * @param moved   called each time a pointer has moved the handle without letting go of it, and when
 *                the handle goes back because the pointer was taken away
 * @param accepts whether a press is meant for the bar
 */
export function createSeekBar(bar, { seek, moved = () => {}, accepts = () => true }) {
  const input = bar.querySelector(".drills-seek");
  const handle = bar.querySelector(".drills-progress-handle");
  let run = 0; // where the run is, whatever the pointer is doing
  let held = null; // where the pointer has the handle, or null when nothing holds it
  let said = "";

  const draw = (at) => {
    bar.style.setProperty("--at", at);
    // Drawn on every frame of a run, but assistive technology hears of it once a percent.
    const text = `${Math.round(at * 100)}%`;
    if (text === said) return;
    said = text;
    input.value = at * 100;
    input.setAttribute("aria-valuetext", text);
  };

  // The handle stays within the bar, so its middle travels the bar's width less its own.
  const pointAt = ({ clientX }) => {
    const { left, width } = bar.getBoundingClientRect();
    const size = handle.offsetWidth;
    return Math.max(0, Math.min(1, (clientX - left - size / 2) / (width - size)));
  };

  const hold = (event) => {
    draw((held = pointAt(event)));
    moved();
  };

  bar.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || !accepts(event)) return;
    event.preventDefault(); // no text selected on the way; the input is focused by hand instead
    input.focus({ preventScroll: true });
    bar.setPointerCapture(event.pointerId);
    hold(event);
  });
  bar.addEventListener("pointermove", (event) => {
    if (held !== null && event.isPrimary) hold(event);
  });
  bar.addEventListener("pointerup", (event) => {
    if (held === null || !event.isPrimary) return;
    held = null;
    draw((run = pointAt(event)));
    seek(run);
  });
  // Also after pointerup, when there is nothing left to do. Without one, the browser took the
  // pointer away: the student has not let go anywhere.
  bar.addEventListener("lostpointercapture", () => {
    if (held === null) return;
    held = null;
    draw(run);
    moved();
  });
  input.addEventListener("input", () => {
    held = null;
    draw((run = Number(input.value) / 100));
    seek(run);
  });

  return {
    /** Moves the bar to where the run is, 0 to 1. While it is held, that waits. */
    show(at) {
      run = at;
      if (held === null) draw(at);
    },
    /** Where the handle is, 0 to 1, held or not. */
    at: () => held ?? run,
    dragging: () => held !== null,
  };
}
