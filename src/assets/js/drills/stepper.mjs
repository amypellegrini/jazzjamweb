// Stepping through a drill's chords without playing it (amypellegrini/jazzjamweb#146): Previous and
// Next, the left and right arrow keys, or a tap on the sheet music select a chord, which is marked
// on the score, lit on the keyboard chart and sounded once. The box says what a chord looks and
// sounds like; this decides which one is selected. Only while nothing plays: a run marks its own.

/** The chord a step from `index` lands on: -1 is none selected, which only a step forward leaves. */
export function stepFrom(index, direction, count) {
  if (index < 0 && direction < 0) return -1;
  return Math.max(0, Math.min(count - 1, index + direction));
}

/**
 * The chord nearest a point of the sheet music, -1 when there are none. Everything is in percent of
 * the sheet, as the positions are: { x, top, bottom }, without top and bottom on a score of one line.
 * The line comes first, so a tap never takes a chord of the line above or below. Any point is some
 * chord's: on a phone they are closer together than a finger is wide.
 */
export function chordAt(positions, x, y) {
  const off = ({ top = 0, bottom = 100 }) => Math.max(top - y, y - bottom, 0);
  let nearest = -1;
  positions.forEach((position, i) => {
    const best = positions[nearest];
    const closer =
      !best ||
      off(position) < off(best) ||
      (off(position) === off(best) && Math.abs(position.x - x) < Math.abs(best.x - x));
    if (closer) nearest = i;
  });
  return nearest;
}

/**
 * @param box       the Drills box
 * @param idle      whether stepping is allowed now
 * @param positions the selected key's positions, [] until they have loaded
 * @param ready     fetches what is missing of the key's positions and chart; resolves when done.
 *                  Called in the click, before anything is awaited
 * @param show      marks chord i on the score and the chart; -1 clears both
 * @param sound     sounds chord i once, called in the click; resolves when it does, rejects if it cannot
 * @param silence   stops it
 */
export function createStepper(box, { idle, positions, ready, show, sound, silence }) {
  const panel = box.querySelector(".drills-panel");
  const score = box.querySelector(".drills-score");
  const buttons = [...box.querySelectorAll("[data-chord-step]")];
  const words = box.querySelector(".drills-chord-at");
  const error = box.querySelector(".drills-error");
  const resting = words.textContent;
  let index = -1;
  let visit = 0; // a new one each time the selection is cleared: a step still waiting is dropped
  let landed = 0; // the latest chord landed on, the only one whose sound is still of interest

  const update = () => {
    const count = positions().length;
    for (const button of buttons) {
      button.disabled = !idle();
      // Not disabled at the ends: that would take the focus from a student stepping by keyboard.
      const direction = Number(button.dataset.chordStep);
      const end = count > 0 ? stepFrom(index, direction, count) === index : direction < 0;
      button.setAttribute("aria-disabled", String(end));
    }
    words.textContent = index < 0 ? resting : `Step ${index + 1} of ${count}`;
  };

  const waiting = (on) => box.toggleAttribute("data-chord-loading", on);

  const hush = () => {
    landed++;
    waiting(false);
    silence();
  };

  const clear = () => {
    visit++;
    hush();
    if (index >= 0) show(-1);
    index = -1;
    update();
  };

  const land = async (next) => {
    if (next < 0 || !idle()) return;
    index = next;
    show(index);
    update();
    error.hidden = true;
    const mine = ++landed;
    waiting(true);
    try {
      await sound(index);
    } catch (cause) {
      if (mine !== landed) return;
      console.error(cause);
      error.textContent = "The sound of this chord could not be loaded. Please try again.";
      error.hidden = false;
    } finally {
      if (mine === landed) waiting(false);
    }
  };

  /** Lands on the chord `choose` picks, at once, or as soon as the key's positions are there. */
  const select = async (choose) => {
    if (!idle()) return;
    if (!positions().length) {
      const mine = visit;
      await ready();
      if (mine !== visit || !positions().length) return;
    } else ready(); // a chart that failed to load is asked for again
    await land(choose());
  };

  const step = (direction) =>
    select(() => {
      const next = stepFrom(index, direction, positions().length);
      return next === index ? -1 : next; // nothing further that way: nothing sounds again
    });

  for (const button of buttons) button.addEventListener("click", () => step(Number(button.dataset.chordStep)));

  score.addEventListener("click", (event) => {
    const { left, top, width, height } = score.getBoundingClientRect();
    const x = ((event.clientX - left) / width) * 100;
    const y = ((event.clientY - top) / height) * 100;
    select(() => chordAt(positions(), x, y));
  });

  // Anywhere in the panel: on the buttons, or on the sheet music once it has been clicked.
  panel.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction || !idle()) return;
    event.preventDefault(); // the page does not scroll sideways
    step(direction);
  });

  // One player at a time on the page: narration or an example that starts silences the chord.
  document.addEventListener("play", (event) => event.target instanceof HTMLMediaElement && hush(), true);

  return {
    clear,
    /**
     * Silences the chord, and forgets one whose audio is on its way. For the caller to call as the
     * page is left, which cancels that request: no error for the visitor to come back to. Not a
     * pagehide listener here, for the reason given in hold.mjs.
     */
    hush,
    /** Call when the box changes mode: a run that starts takes over from the selected chord. */
    update: () => (idle() ? update() : clear()),
    /** Call when the selected chord has more to show: its key's chart has arrived. */
    refresh: () => index >= 0 && show(index),
  };
}
