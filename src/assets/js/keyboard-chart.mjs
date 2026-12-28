// The keyboard chart of a score: a compact piano that lights the keys of the chord being played.
// Shared by the lessons' notated examples (src/_layouts/block-chords-lesson.njk) and the Drills box
// (drills/drills-box.mjs), so both show the same diagram. The files are drawn by
// scripts/keyboards/keyboard.js; the look is `.keyboard` in the lesson layout.

/**
 * @param base the score's path without its extension
 * @returns { svg, keys }: the chart, not yet on the page, and keys[i] = the keys chord i plays
 */
export async function loadKeyboardChart(base) {
  const load = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`no keyboard chart (${response.status})`);
    return response;
  };
  const [data, text] = await Promise.all([
    load(`${base}.keys.json`).then((r) => r.json()),
    load(`${base}.keyboard.svg`).then((r) => r.text()),
  ]);
  const svg = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  svg.setAttribute("aria-hidden", "true"); // the score carries the description
  const rects = svg.querySelectorAll("rect");
  return { svg, keys: data.chords.map((chord) => chord.map((j) => rects[j])) };
}
