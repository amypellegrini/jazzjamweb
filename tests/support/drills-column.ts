import { expect, type Page } from "@playwright/test";

// The full-screen Drills box where the screen has room for more than a phone's layout: one centred
// column, all of it on the screen (amypellegrini/jazzjamweb#148, the seventh acceptance criterion).

const box = (page: Page) => page.locator("article section.drills:not([data-demo])");

/** Lets the sheet music be fitted after a change: that takes a frame. */
export const fitted = (page: Page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

export const column = (page: Page) =>
  box(page).evaluate((el) => {
    const shown = (part: Element) => part.getClientRects().length > 0 && getComputedStyle(part).visibility === "visible";
    const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
    const sides = (selector: string) => [rect(selector).left, el.clientWidth - rect(selector).right].map(Math.round);
    const img = el.querySelector<HTMLImageElement>(".drills-score img")!;
    const staff = img.getBoundingClientRect();
    const screen = document.scrollingElement!;
    const probe = document.createElement("div");
    probe.style.cssText = "position: absolute; width: 100px; height: 100px; overflow-y: scroll";
    document.body.append(probe);
    const bar = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return {
      /** What sticks out of the screen, by any amount one could see. */
      outside: [...el.querySelectorAll("*")]
        .filter((part) => shown(part) && !part.closest("svg svg, .drills-spinner"))
        .filter((part) => {
          const r = part.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (r.top < -0.5 || r.left < -0.5 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5);
        })
        .filter((part) => !part.closest(".keyboard svg")) // drawn past its own frame, which cuts it
        .map((part) => part.className || part.tagName),
      scrolls: [
        el.scrollHeight - el.clientHeight,
        el.scrollWidth - el.clientWidth,
        el.offsetWidth - el.clientWidth,
        innerWidth - screen.clientWidth,
      ],
      sides: { head: sides(".drills-head"), keys: sides(".drills-keys"), transport: sides(".drills-transport") },
      /** The room a scroll bar takes in this browser. */
      bar,
      /** How far down the screen each part is. */
      tops: [".drills-head", ".drills-keys", ".drills-panel", ".drills-score", ".keyboard", ".drills-transport"].map((part) => Math.round(rect(part).top)),
      panel: sides(".drills-panel"),
      staffSides: sides(".drills-score img"),
      staff: staff.width,
      stretched: Math.abs(staff.width / staff.height / (img.naturalWidth / img.naturalHeight) - 1),
      width: rect(".drills-keys").width,
      buttons: Math.min(...[...el.querySelectorAll("button")].filter(shown).map((b) => b.getBoundingClientRect().height)),
      text: Math.min(
        ...[...el.querySelectorAll("button, p, .drills-group-label, .drills-legend li")].filter(shown).map((t) => parseFloat(getComputedStyle(t).fontSize)),
      ),
      /** What is left over the first part and under the last, question and answers included. */
      room: [
        rect(".drills-head").top + el.scrollTop,
        el.scrollHeight - el.scrollTop - Math.max(rect(".drills-transport").bottom, rect(".drills-assess").bottom),
      ],
      height: innerHeight,
    };
  });

/** One column in the middle of the screen, in proportion, whatever its height. */
export async function expectColumn(page: Page) {
  await fitted(page);
  const seen = await column(page);
  const [left, right] = seen.sides.keys;
  expect(Math.abs(left - right), "centred").toBeLessThanOrEqual(1);
  for (const [name, sides] of Object.entries(seen.sides)) expect(sides, name).toEqual(seen.sides.keys);
  // Upright: no wider than the screen is high, bar a short one, where it keeps room for the controls.
  expect(seen.width).toBeLessThanOrEqual(Math.max(seen.height, 660));
  for (const room of seen.room) expect(room, "clear of the screen's edge").toBeGreaterThanOrEqual(5.5);
  // The white panel is the column's own, with the staff inside it in the middle.
  expect(seen.panel[0]).toBeGreaterThanOrEqual(0);
  expect(left - seen.panel[0]).toBeLessThanOrEqual(18);
  expect(seen.staffSides[0]).toBeGreaterThanOrEqual(left);
  expect(Math.abs(seen.staffSides[0] - seen.staffSides[1])).toBeLessThanOrEqual(1);
  expect(seen.stretched).toBeLessThan(0.01);
  expect(seen.buttons).toBeGreaterThanOrEqual(seen.height < 720 ? 35.9 : 43.9);
  expect(seen.text).toBeGreaterThanOrEqual(12);
  expect(seen.scrolls.slice(1), "no scroll bar at the side, nor sideways").toEqual([0, 0, 0]);
  return seen;
}

/** That column, with all of it on the screen. */
export async function expectAllOnScreen(page: Page) {
  const seen = await expectColumn(page);
  expect(seen.bar, "scroll bars take up room, or the next line proves nothing").toBeGreaterThan(0);
  expect(seen.outside).toEqual([]);
  expect(seen.scrolls).toEqual([0, 0, 0, 0]);
  return seen;
}
