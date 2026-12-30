// Press and hold on a button (amypellegrini/jazzjamweb#149): held down, by mouse, pen or finger,
// it repeats its step until it is released, faster the longer it is held.
//
// A press released before the first repeat is left alone: the browser's own click does its single
// step, as it does for the keyboard and for screen readers.

const FIRST_MS = 400; // held this long, a press is a hold and no longer a click
const SLOWEST_MS = 200; // the wait after the first repeat…
const SPEED_UP = 0.88; // …each wait after it is this much of the one before…
const FASTEST_MS = 60; // …down to this one

/** How long a held button waits before its next step, after `steps` steps. */
export const repeatDelay = (steps) =>
  steps === 0 ? FIRST_MS : Math.max(FASTEST_MS, SLOWEST_MS * SPEED_UP ** (steps - 1));

/**
 * Makes `button` repeat while it is held. `start` runs before a hold's first step, `step` for each
 * one, returning false when there is no further to go, and `end` once after the last. Returns
 * { end }, which ends a hold from outside.
 */
export function holdToRepeat(button, { start, step, end }) {
  let pointer = null; // the pointer pressing the button, until it lifts: a hold can end before that
  let steps = 0; // the steps of the latest press: any at all, and it was a hold
  let timer = 0;
  let holding = false;

  const finish = () => {
    clearTimeout(timer);
    if (!holding) return;
    holding = false;
    end();
  };

  const repeat = () => {
    if (!holding) {
      holding = true;
      start();
    }
    steps++;
    // At the end of the range the button is disabled, and a disabled button may never hear its
    // release, so the hold ends here.
    if (step()) timer = setTimeout(repeat, repeatDelay(steps));
    else finish();
  };

  button.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    finish();
    pointer = event.pointerId;
    steps = 0;
    timer = setTimeout(repeat, repeatDelay(0));
  });

  // The click that ends a hold is not a step of its own. A click without a pointer (detail 0) is
  // the keyboard's, and always is one.
  button.addEventListener("click", (event) => {
    if (steps > 0 && event.detail > 0) event.stopPropagation();
    steps = 0;
  });

  // A long press on a phone would open a menu over the button. It is kept away for as long as the
  // finger is down, the hold over or not, and just after, when Windows asks for it. A right click
  // still opens one. Heard on the window, as the button hears nothing once it is disabled.
  window.addEventListener(
    "contextmenu",
    (event) => {
      if (!button.contains(event.target)) return;
      if (pointer !== null || event.pointerType === "touch") event.preventDefault();
    },
    true,
  );

  // Released, wherever the pointer is by then; or taken away with no release to hear. A page being
  // left is for the caller to end(): another pagehide listener, run before the caller's own, would
  // let a request the navigation cancelled fail before the caller has given it up.
  const release = () => {
    pointer = null;
    finish();
  };
  for (const type of ["pointerup", "pointercancel"])
    window.addEventListener(type, (event) => event.pointerId === pointer && release(), true);
  window.addEventListener("blur", release);

  return { end: finish };
}
