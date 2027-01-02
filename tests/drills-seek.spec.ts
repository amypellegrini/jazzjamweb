import { test, expect, type Browser, type Page } from "@playwright/test";
import { deliberately } from "./support/deliberately";
import { openWholeLessons } from "./support/whole-lessons";

// The Drills box's progress bar (amypellegrini/jazzjamweb#220): it spans the box, has a round handle
// like a media player's, and a click or a drag on it jumps to that point. The bpm reading beside it
// fits its buttons' row, and the spinner and the status are in the sheet music's panel. The site
// under test plays the stand-in render (src/assets/js/drills/standin.mjs).
const LESSON = "/courses/block-chords/building-block-chords/";

const box = (page: Page) => page.locator("article section.drills");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const slider = (page: Page) => box(page).getByRole("slider", { name: "Position in the drill" });
const status = (page: Page) => box(page).locator(".drills-status");
const setPace = (page: Page, to: number) => page.evaluate((to) => ((window as any).pace = to), to);

/** Opens the lesson with an audio clock that can be slowed down, noting what is started on it. */
async function open(page: Page, repeats = "4×", path = LESSON) {
  await page.addInitScript(() => {
    const clock = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime")!;
    let last = 0;
    let at = 0;
    (window as any).pace = 1;
    Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
      ...clock,
      get() {
        const now = clock.get!.call(this);
        at += (now - last) * (window as any).pace;
        last = now;
        return at;
      },
    });
    const starts: any[] = ((window as any).starts = []);
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      starts.push({ when, offset });
      return start.call(this, when, offset);
    };
    const gains: GainNode[] = ((window as any).gains = []);
    const create = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = create.call(this);
      gains.push(gain);
      return gain;
    };
  });
  await page.goto(path);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  await expect(box(page).locator(".keyboard svg")).toBeVisible();
  await expect
    .poll(() => box(page).locator(".drills-score img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
  await button(page, repeats).click();
}

/** Where on the screen a point of the bar is, 0 to 1: the middle of the handle when it is there. */
async function spot(page: Page, at: number) {
  await slider(page).scrollIntoViewIfNeeded();
  const bar = (await box(page).locator(".drills-progress").boundingBox())!;
  const handle = (await box(page).locator(".drills-progress-handle").boundingBox())!;
  return { x: bar.x + handle.width / 2 + at * (bar.width - handle.width), y: bar.y + bar.height / 2 };
}
async function click(page: Page, at: number) {
  const { x, y } = await spot(page, at);
  await page.mouse.click(x, y);
}

/** How far along the bar the handle is, 0 to 1. */
const handleAt = (page: Page) =>
  box(page).evaluate((el) => {
    const bar = el.querySelector(".drills-progress")!.getBoundingClientRect();
    const handle = el.querySelector(".drills-progress-handle")!.getBoundingClientRect();
    return (handle.left - bar.left) / (bar.width - handle.width);
  });

const starts = (page: Page): Promise<{ when: number; offset: number }[]> => page.evaluate(() => (window as any).starts);

/** What the render has at a point of its music, 0 to 1. */
const expected = (page: Page, at: number) =>
  box(page).evaluate((el: any, at) => {
    const { blocks, durationSeconds } = el.drills.render();
    const seconds = blocks[0].startSeconds + at * (durationSeconds - blocks[0].startSeconds);
    const { repeat, index } = blocks.findLast((b: any) => b.startSeconds <= seconds);
    return { seconds, repeat, index };
  }, at);

/** Sound, cursor, counter and handle are all at that point: a pixel's worth off it at the most. */
async function expectAt(page: Page, at: number, repeats: number) {
  const { seconds, repeat, index } = await expected(page, at);
  const off = await box(page).evaluate((el: any) => el.drills.render().durationSeconds / el.querySelector(".drills-progress").clientWidth);
  const [piano, backing] = (await starts(page)).slice(-2);
  expect(backing, "both stems from the same point at the same instant").toEqual(piano);
  expect(Math.abs(piano.offset - seconds), "sound").toBeLessThanOrEqual(off);
  await expect(box(page)).toHaveAttribute("data-repeat", String(repeat));
  await expect(box(page)).toHaveAttribute("data-block", String(index));
  await expect(status(page)).toHaveText(`Repeat ${repeat + 1} of ${repeats}`);
  await expect(box(page).locator(".drills-cursor")).toBeVisible();
  await expect.poll(() => handleAt(page)).toBeCloseTo(at, 1);
}

const PLACES = [
  { name: "a desktop", width: 1280, height: 800, full: false },
  { name: "a phone", width: 390, height: 844, full: false },
  { name: "a small phone", width: 320, height: 640, full: false },
  { name: "a desktop, full screen", width: 1280, height: 800, full: true },
  { name: "a short desktop, full screen", width: 960, height: 540, full: true },
  { name: "a phone, full screen", width: 390, height: 844, full: true },
];

test.describe("Drills progress bar", () => {
  for (const { name, width, height, full } of PLACES)
    test(`spans the box and has a round handle, with the bpm in its buttons' row, on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      if (full) await button(page, "Full screen").click();
      await click(page, 0.5);
      const seen = await box(page).evaluate((el) => {
        const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
        const row = rect(".drills-controls");
        const track = rect(".drills-progress-track");
        const handle = el.querySelector(".drills-progress-handle")!;
        const { width, height, left, top } = handle.getBoundingClientRect();
        const step = rect(".drills-step");
        /** The digits' and the letters' own line boxes. */
        const line = (selector: string) => {
          const range = document.createRange();
          range.selectNodeContents(el.querySelector(selector)!);
          return [rect(selector), range.getBoundingClientRect()];
        };
        const [value, digits] = line(".drills-tempo-value");
        const [unit, letters] = line(".drills-unit");
        return {
          sides: [track.left - row.left, row.right - track.right],
          handle: [width, height],
          round: getComputedStyle(handle).borderRadius,
          middle: [left + width / 2 - (track.left + track.width / 2), top + height / 2 - (track.top + track.height / 2)],
          stacked: letters.top + letters.height / 2 - (digits.top + digits.height / 2),
          apart: unit.top - value.bottom,
          room: [value.top - step.top, step.bottom - unit.bottom],
          across: digits.left + digits.width / 2 - (letters.left + letters.width / 2),
        };
      });
      for (const side of seen.sides) expect(Math.abs(side)).toBeLessThanOrEqual(1);
      expect(seen.handle[0]).toBe(seen.handle[1]);
      expect(seen.handle[0]).toBeGreaterThanOrEqual(14);
      expect(seen.round).toBe("50%");
      for (const off of seen.middle) expect(Math.abs(off)).toBeLessThanOrEqual(1);
      // The number over "bpm", both within the height of − and +, in the middle of it.
      expect(seen.stacked).toBeGreaterThan(8);
      expect(seen.apart).toBeGreaterThanOrEqual(-0.5);
      for (const room of seen.room) expect(room).toBeGreaterThanOrEqual(-0.1);
      expect(Math.abs(seen.room[0] - seen.room[1])).toBeLessThanOrEqual(1);
      expect(Math.abs(seen.across)).toBeLessThanOrEqual(1);
    });

  test("jumps to a clicked point of the run: sound, cursor and repeat counter", async ({ page }) => {
    await open(page);
    await button(page, "Play").click();
    // In the count-in: the jump leaves the rest of it out.
    await expect(status(page)).toHaveText("Count-in");
    await setPace(page, 0.001);
    for (const at of [0.6, 0.3, 0.9]) {
      await click(page, at);
      await expectAt(page, at, 4);
      await expect(box(page).locator(".drills-count-in-number")).toHaveText("");
    }
    // At the very start too, the music is what plays next.
    await click(page, 0);
    await expectAt(page, 0, 4);
    // …and it goes on from there.
    await setPace(page, 1);
    await expect(box(page)).toHaveAttribute("data-block", "1");
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await button(page, "Stop").click();
  });

  test("follows a drag and jumps on letting go, the run going on meanwhile", async ({ page }) => {
    await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await click(page, 0.05);
    const before = (await starts(page)).length;
    const from = await spot(page, 0.05);
    const to = await spot(page, 0.8);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y + 60, { steps: 8 });
    const heard = await box(page).evaluate((el: any) => el.drills.position());
    await expect.poll(() => box(page).evaluate((el: any) => el.drills.position())).toBeGreaterThan(heard + 0.2);
    expect(await handleAt(page)).toBeCloseTo(0.8, 2);
    await expect(status(page)).toHaveText("Repeat 1 of 4");
    expect(await starts(page)).toHaveLength(before);
    await setPace(page, 0.001);
    await page.mouse.up();
    await expectAt(page, 0.8, 4);
    expect(await starts(page)).toHaveLength(before + 2);
    await button(page, "Stop").click();
  });

  test("starts from where the handle was moved while nothing played, with no count-in", async ({ page }) => {
    await open(page);
    await box(page).evaluate((el) => {
      const seen: string[] = ((window as any).seen = []);
      const note = () => seen.push(`${el.dataset.block}|${el.querySelector(".drills-count-in-number")!.textContent}`);
      new MutationObserver(() => el.dataset.state === "playing" && note()).observe(el, { attributes: true, childList: true, subtree: true });
    });
    await click(page, 0.55);
    expect(await starts(page)).toEqual([]);
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    expect(await handleAt(page)).toBeCloseTo(0.55, 2);
    await setPace(page, 0.001);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expectAt(page, 0.55, 4);
    // Not one frame of the count-in.
    for (const frame of await page.evaluate(() => (window as any).seen as string[])) expect(frame).toMatch(/^(undefined|\d+)\|$/);

    // Stopped, the handle is back at the start, and the next run counts in as ever.
    await button(page, "Stop").click();
    await expect(slider(page)).toHaveValue("0");
    expect(await handleAt(page)).toBe(0);
    await button(page, "Play").click();
    await expect(status(page)).toHaveText("Count-in");
    expect((await starts(page)).at(-1)!.offset).toBe(0);
    await button(page, "Stop").click();
  });

  for (const [end, at] of [["start", 0], ["end", 1]] as const)
    test(`counts in when the handle was left at the ${end}`, async ({ page }) => {
      await open(page);
      await click(page, 0.4);
      await click(page, at);
      await button(page, "Play").click();
      await expect(status(page)).toHaveText("Count-in");
      expect(await handleAt(page)).toBe(0);
      expect((await starts(page)).at(-1)!.offset).toBe(0);
      await button(page, "Stop").click();
    });

  test("can be moved while the audio is prepared, and keeps its place when that fails", async ({ page }) => {
    let answer: "abort" | "continue" = "abort";
    let release = () => {};
    await open(page);
    // The stand-in reads the score it plays.
    await page.route("**/drills/c6-positions/C.musicxml", async (route) => {
      await new Promise<void>((done) => (release = done));
      await route[answer]();
    });
    await click(page, 0.2);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    expect(await handleAt(page)).toBeCloseTo(0.2, 2);
    release();
    await expect(box(page).getByRole("alert")).toBeVisible();
    expect(await handleAt(page)).toBeCloseTo(0.2, 2);

    answer = "continue";
    await setPace(page, 0.001);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await click(page, 0.7);
    release();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expectAt(page, 0.7, 4);
    await button(page, "Stop").click();
  });

  test("keeps a sound that is off silent after a jump, and turns it on again", async ({ page }) => {
    const audible = () => page.evaluate(() => (window as any).gains.slice(-2).map((g: GainNode) => g.gain.value));
    await open(page);
    await button(page, "Backing").click();
    await click(page, 0.5);
    await button(page, "Play").click();
    await expect(status(page)).toHaveText("Repeat 3 of 4");
    expect(await audible()).toEqual([1, 0]);
    await button(page, "Piano").click();
    await click(page, 0.3);
    await expect(status(page)).toHaveText("Repeat 2 of 4");
    expect(await audible()).toEqual([0, 0]);
    await button(page, "Backing").click();
    await button(page, "Piano").click();
    expect(await audible()).toEqual([1, 1]);
    await button(page, "Stop").click();
  });

  test("does not end the run under a held handle", async ({ page }) => {
    await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await click(page, 0.95);
    const { x, y } = await spot(page, 0.95);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await setPace(page, 60); // past the music, and past the stems
    await page.waitForTimeout(500);
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(status(page)).toHaveText("Repeat 4 of 4");
    await setPace(page, 0.001);
    const back = await spot(page, 0.3);
    await page.mouse.move(back.x, back.y);
    await page.mouse.up();
    await expectAt(page, 0.3, 4);
    // Let go at the end, the run is over. Few of its repeats were played, so nothing is asked.
    await click(page, 1);
    await expect(box(page)).toHaveAttribute("data-state", "idle");
  });

  test("is a slider for the keyboard and for screen readers", async ({ page }) => {
    await open(page);
    await slider(page).focus();
    await page.keyboard.press("PageUp");
    const value = Number(await slider(page).inputValue());
    expect(value).toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
    expect(Number(await slider(page).inputValue())).toBeGreaterThan(value);
    await expect(slider(page)).toHaveAttribute("aria-valuetext", `${Math.round(value) + 1}%`);
    const ring = await box(page).locator(".drills-progress-handle").evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(ring).toBe("solid");
    await setPace(page, 0.001);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expectAt(page, (value + 1) / 100, 4);
    await slider(page).focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("PageUp");
    await expectAt(page, (value * 6 + 1) / 100, 4);
    await button(page, "Stop").click();
  });

  test("a second press meant for an answer does not move the handle that takes its place", async ({ page }) => {
    await open(page);
    await button(page, "Play").click();
    await setPace(page, 60);
    await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 15_000 });
    await deliberately(page);
    // The answer and the second press come in one go, as in a double tap.
    await box(page).evaluate((el) => {
      el.querySelector<HTMLElement>('[data-assessment="done"]')!.click();
      const bar = el.querySelector(".drills-progress")!;
      const { left, width, top } = bar.getBoundingClientRect();
      bar.setPointerCapture = () => {};
      for (const type of ["pointerdown", "pointerup"])
        bar.dispatchEvent(new PointerEvent(type, { isPrimary: true, button: 0, clientX: left + width / 2, clientY: top }));
    });
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(slider(page)).toHaveValue("0");
  });
});

// "Only after 4 reps really played: skipped repeats don't count." (Owner, at sign-off, 02-01-2027.)
test.describe("Drills question after jumping", () => {
  test.describe.configure({ timeout: 60_000 });
  /** Plays, forty times as fast, until the run is that far, 0 to 1, then all but stops the clock. */
  const playTo = async (page: Page, at: number) => {
    await box(page).evaluate(
      (el: any, at) =>
        new Promise<void>((done) => {
          const { blocks, durationSeconds } = el.drills.render();
          const first = blocks[0].startSeconds;
          (window as any).pace = 40;
          const look = () => {
            if (el.drills.position() < first + at * (durationSeconds - first)) return requestAnimationFrame(look);
            (window as any).pace = 0.001;
            requestAnimationFrame(() => done());
          };
          look();
        }),
      at,
    );
  };
  const play = async (page: Page) => {
    await setPace(page, 0.001);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
  };
  const ends = async (page: Page, asked: boolean) => {
    await expect(box(page)).toHaveAttribute("data-state", asked ? "assess" : "idle", { timeout: 15_000 });
    await expect(box(page).locator(".drills-assess")).toBeVisible({ visible: asked });
  };
  const toTheEnd = (page: Page) => setPace(page, 40);

  test("is not asked after a jump to the end, nor to a later repeat and Stop", async ({ page }) => {
    await open(page);
    await play(page);
    await click(page, 1);
    await ends(page, false);
    await button(page, "8×").click();
    await play(page);
    await click(page, 0.7); // in the sixth of eight
    await expect(status(page)).toHaveText("Repeat 6 of 8");
    await button(page, "Stop").click();
    await ends(page, false);
  });

  test("is not asked when part of one of the four was jumped over", async ({ page }) => {
    await open(page);
    await play(page);
    await playTo(page, 0.3);
    await click(page, 0.45); // within the second repeat
    await toTheEnd(page);
    await ends(page, false);
    // Nor when the run started part-way into the first.
    await click(page, 0.1);
    await play(page);
    await toTheEnd(page);
    await ends(page, false);
  });

  test("counts four of eight around a jump, each played through", async ({ page }) => {
    await open(page, "8×");
    await play(page);
    await playTo(page, 2.2 / 8); // two
    await click(page, 5.6 / 8);
    await playTo(page, 7.9 / 8); // the seventh, and the last of them not yet
    await button(page, "Stop").click();
    await ends(page, false);
    await play(page);
    await playTo(page, 2.2 / 8);
    await click(page, 5.6 / 8);
    await toTheEnd(page); // the seventh and the eighth
    await ends(page, true);
  });

  test("counts a repeat again when it is played through again", async ({ page }) => {
    await open(page);
    await play(page);
    await playTo(page, 0.55); // two
    await click(page, -0.005); // back to the very start, with no count-in
    await playTo(page, 0.55); // and the same two
    await button(page, "Stop").click();
    await ends(page, true);
  });

  test("counts a repeat whole when a jump back inside it replays a part", async ({ page }) => {
    await open(page);
    await play(page);
    await playTo(page, 0.4);
    await click(page, 0.35);
    await toTheEnd(page);
    await ends(page, true);
  });

  test("counts four from a jump during the count-in to the start of the music", async ({ page }) => {
    await open(page);
    await play(page);
    await expect(status(page)).toHaveText("Count-in");
    await click(page, -0.005);
    await toTheEnd(page);
    await ends(page, true);
  });

  test("counts what was played under a held handle, to the end of the audio", async ({ page }) => {
    await open(page);
    await play(page);
    const from = await spot(page, 0.5);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await setPace(page, 60);
    // Past the end of the music, which the handle keeps from ending the run.
    await expect
      .poll(() => box(page).evaluate((el: any) => el.drills.position() - el.drills.render().durationSeconds), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await setPace(page, 0.001);
    await page.mouse.up(); // all four were played, and it goes on from half way
    await expectAt(page, 0.5, 4);
    await button(page, "Stop").click();
    await ends(page, true);
  });

  test("never asks after one repeat, however it is played", async ({ page }) => {
    await open(page, "1×");
    await play(page);
    await playTo(page, 0.9);
    await click(page, -0.005);
    await toTheEnd(page);
    await ends(page, false);
  });
});

// "I was hoping the chord that would be playing at that point would be highlighted." (Owner, at
// sign-off, 02-01-2027.)
test.describe("Drills chord under the handle, with nothing playing", () => {
  test.describe.configure({ timeout: 60_000 });
  const cursor = (page: Page) => box(page).locator(".drills-cursor");
  /** What the sheet music and the keyboard chart have highlighted: the cursor's place, and the keys. */
  const marked = (page: Page) =>
    box(page).evaluate((el) => {
      const at = el.querySelector<HTMLElement>(".drills-cursor")!;
      const keys = [...el.querySelectorAll(".keyboard svg *")];
      return {
        cursor: at.hidden ? null : at.style.cssText,
        keys: keys.flatMap((key, i) => (key.classList.contains("sounding") ? [i] : [])),
      };
    });
  const NONE = { cursor: null, keys: [] };
  const drag = async (page: Page, ...to: number[]) => {
    const from = await spot(page, 0);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const at of to) {
      const { x, y } = await spot(page, at);
      await page.mouse.move(x, y, { steps: 3 });
    }
  };

  const TWO_FIVE_ONE = "/courses/block-chords/two-five-one-passing-tones-on-the-one-chord/";
  for (const [name, path, set, at] of [
    ["one line", LESSON, [], 0.53],
    ["one line, once through, faster", LESSON, ["1×", "Faster", "Faster"], 0.3],
    ["several lines of uneven notes", TWO_FIVE_ONE, [], 0.61],
    ["several lines, eight times, slower, in another key", TWO_FIVE_ONE, ["8×", "Slower", "key"], 0.287],
  ] as const)
    test(`is the one Play starts on, and looks the same, with ${name}`, async ({ page }) => {
      await openWholeLessons(page);
      await open(page, "4×", path);
      for (const control of set)
        await (control === "key" ? box(page).locator('.drills-keys [data-key="Eb"]') : button(page, control)).click();
      await expect(box(page).locator(".keyboard svg")).toBeVisible();
      expect(await marked(page)).toEqual(NONE);
      await click(page, at);
      await expect(cursor(page)).toBeVisible();
      await expect.poll(async () => (await marked(page)).keys.length).toBeGreaterThan(0);
      const idle = await marked(page);
      const look = await cursor(page).evaluate((el) => {
        const { backgroundColor, width, height, opacity } = getComputedStyle(el);
        return { backgroundColor, width, height, opacity };
      });

      // Every change to the highlight from here to the playing run, to see that there is none.
      await cursor(page).evaluate((el) => {
        (window as any).changes = [];
        new MutationObserver(() => (window as any).changes.push(`${(el as HTMLElement).hidden} ${(el as HTMLElement).style.cssText}`)).observe(el, { attributes: true });
      });
      await setPace(page, 0.001);
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "playing");
      await expect(box(page)).toHaveAttribute("data-block", /\d/);
      expect(await marked(page)).toEqual(idle);
      for (const change of await page.evaluate(() => (window as any).changes)) expect(change).toBe(`false ${idle.cursor}`);
      expect(
        await cursor(page).evaluate((el) => {
          const { backgroundColor, width, height, opacity } = getComputedStyle(el);
          return { backgroundColor, width, height, opacity };
        }),
      ).toEqual(look);

      // Stopped, the handle is back at the start, and nothing is highlighted.
      await button(page, "Stop").click();
      expect(await marked(page)).toEqual(NONE);
    });

  test("follows the handle while it is dragged, and moves nothing else", async ({ page }) => {
    await open(page, "1×");
    const places = () =>
      box(page).evaluate((el) =>
        [...el.querySelectorAll("*")]
          .filter((part) => !part.closest(".drills-progress, .drills-cursor"))
          .map((part) => JSON.stringify(part.getBoundingClientRect())),
      );
    await spot(page, 0);
    const before = await places();
    await drag(page, 0.12);
    await expect(cursor(page)).toBeVisible();
    const seen = new Set([(await marked(page)).cursor]);
    for (const at of [0.25, 0.4, 0.6, 0.95]) {
      const { x, y } = await spot(page, at);
      await page.mouse.move(x, y);
      seen.add((await marked(page)).cursor);
    }
    expect(seen.size, "a chord of its own at each").toBe(5);
    expect(await places()).toEqual(before);
    // Back at the start it counts in, and at the end it plays from the beginning: no chord is next.
    for (const at of [-0.02, 0.5, 1.02, 0.5]) {
      const { x, y } = await spot(page, at);
      await page.mouse.move(x, y);
      if (at === 0.5) expect((await marked(page)).cursor).not.toBeNull();
      else expect(await marked(page)).toEqual(NONE);
    }
    await page.mouse.up();
    expect((await marked(page)).cursor).not.toBeNull();
    expect(await starts(page), "nothing sounds").toEqual([]);
  });

  test("moves with the slider's keys", async ({ page }) => {
    await open(page, "1×");
    await slider(page).focus();
    await page.keyboard.press("ArrowRight");
    await expect(cursor(page)).toBeVisible();
    const first = await marked(page);
    await page.keyboard.press("PageUp");
    expect(await marked(page)).not.toEqual(first);
    await page.keyboard.press("Home");
    expect(await marked(page)).toEqual(NONE);
    await page.keyboard.press("End");
    expect(await marked(page)).toEqual(NONE);
  });

  test("changes with the key and the repeats, and not with the tempo", async ({ page }) => {
    await open(page);
    await click(page, 0.3);
    await expect(cursor(page)).toBeVisible();
    const four = await marked(page);
    await button(page, "Faster").click();
    expect(await marked(page)).toEqual(four);
    await button(page, "1×").click(); // 0.3 of one time through is another chord than 0.3 of four
    expect(await marked(page)).not.toEqual(four);
    await button(page, "4×").click();
    expect(await marked(page)).toEqual(four);
    await box(page).locator('.drills-keys [data-key="F"]').click();
    await expect.poll(async () => (await marked(page)).keys.length).toBe(four.keys.length);
    expect(await marked(page)).not.toEqual(four);
    await expect(cursor(page)).toBeVisible();
  });

  test("appears once what it is worked out from arrives, and is asked for again after a failure", async ({ page }) => {
    await open(page);
    let fail = true;
    let asked = 0;
    await page.route("**/drills/c6-positions/C.musicxml", async (route) => {
      asked++;
      await (fail ? route.abort() : route.continue());
    });
    await drag(page, 0.2, 0.5, 0.3);
    expect(await marked(page)).toEqual(NONE);
    expect(asked, "once, however far it is dragged").toBe(1);
    fail = false;
    await page.mouse.up();
    await expect(cursor(page)).toBeVisible();
    await expect(box(page).getByRole("alert")).toBeHidden();
  });

  test("is not there for a key whose positions are missing, and comes with them on a later try", async ({ page }) => {
    await open(page);
    await page.route("**/drills/c6-positions/F.cursor.json", (route) => route.fulfill({ status: 404 }));
    await box(page).locator('.drills-keys [data-key="F"]').click();
    await click(page, 0.3);
    await expect.poll(async () => (await marked(page)).keys.length).toBeGreaterThan(0); // the chart is there
    await expect(cursor(page)).toBeHidden();
    await page.unroute("**/drills/c6-positions/F.cursor.json");
    await click(page, 0.31);
    await expect(cursor(page)).toBeVisible();
  });

  test("stays while the audio is prepared, when that fails, and when it is stopped", async ({ page }) => {
    await open(page);
    await click(page, 0.3);
    await expect(cursor(page)).toBeVisible();
    const idle = await marked(page);
    let release = () => {};
    await page.route("**/drills/c6-positions/C.musicxml", async (route) => {
      await new Promise<void>((done) => (release = done));
      await route.abort();
    });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    expect(await marked(page)).toEqual(idle);
    await click(page, 0.72); // and it still follows the handle
    const moved = await marked(page);
    expect(moved).not.toEqual(idle);
    release();
    await expect(box(page).getByRole("alert")).toBeVisible();
    expect(await marked(page)).toEqual(moved);

    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    expect(await marked(page)).toEqual(moved);
  });

  test("is gone once a run has played to its end", async ({ page }) => {
    await open(page, "1×");
    await click(page, 0.5);
    await expect(cursor(page)).toBeVisible();
    await setPace(page, 40);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    expect(await marked(page)).toEqual(NONE);
  });

  for (const { name, width, height, full } of PLACES)
    test(`is drawn over its chord on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, "1×");
      if (full) await button(page, "Full screen").click();
      await click(page, 0.5);
      await expect(cursor(page)).toBeVisible();
      const { over, sheet } = await box(page).evaluate((el) => {
        const rect = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
        return { over: rect(".drills-cursor"), sheet: rect(".drills-score img") };
      });
      expect(over.width).toBeGreaterThan(0);
      expect(over.left).toBeGreaterThan(sheet.left);
      expect(over.right).toBeLessThan(sheet.right);
      expect(over.height).toBeGreaterThan(sheet.height / 4);
    });
});

/** A phone, with a finger to drag on it. */
async function phone(browser: Browser, height: number) {
  const context = await browser.newContext({ viewport: { width: 390, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const touch = (type: string, ...touchPoints: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type: type as any, touchPoints });
  const swipe = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await touch("touchStart", from);
    for (let i = 1; i <= 12; i++) {
      await touch("touchMove", { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 });
      await page.waitForTimeout(16);
    }
    await touch("touchEnd");
    await page.waitForTimeout(300);
  };
  return { context, page, swipe };
}

test.describe("Drills progress bar by touch", () => {
  for (const full of [false, true])
    test(`is dragged with a thumb without scrolling ${full ? "the full-screen box" : "the page"}`, async ({ browser }) => {
      const { context, page, swipe } = await phone(browser, full ? 600 : 844); // 600: shorter than the box, which scrolls
      await open(page);
      if (full) await button(page, "Full screen").click();
      await box(page).locator(".drills-transport").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const scrolled = () => box(page).evaluate((el) => [window.scrollY, el.scrollTop]);
      const before = await scrolled();
      const from = await spot(page, 0);
      expect(await scrolled()).toEqual(before);
      // A thumb drifts, and lands beside the handle rather than on it.
      const to = await spot(page, 0.6);
      await swipe({ x: from.x, y: from.y + 14 }, { x: to.x, y: to.y - 90 });
      expect(await scrolled()).toEqual(before);
      expect(await handleAt(page)).toBeCloseTo(0.6, 1);
      await setPace(page, 0.001);
      await button(page, "Play").tap();
      await expect(box(page)).toHaveAttribute("data-state", "playing");
      await expectAt(page, await handleAt(page), 4);
      const again = await spot(page, 0.6);
      const back = await spot(page, 0.2);
      await swipe(again, { x: back.x, y: back.y + 80 });
      expect(await scrolled()).toEqual(before);
      await expectAt(page, 0.2, 4);
      // The same drag anywhere else does scroll, or none of this proves anything.
      const words = (await box(page).getByText("Sound", { exact: true }).boundingBox())!;
      await swipe({ x: 200, y: words.y + 8 }, { x: 200, y: words.y + 128 });
      expect(await scrolled()).not.toEqual(before);
      await context.close();
    });
});

test.describe("Drills status and spinner in the sheet music panel", () => {
  for (const { name, width, height, full } of PLACES)
    test(`shows both there, and moves nothing, on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      let release = () => {};
      const held = new Promise<void>((done) => (release = done));
      await open(page, "8×");
      // The stand-in reads the score it plays: held, the drill goes on preparing.
      await page.route("**/drills/c6-positions/C.musicxml", async (route) => {
        await held;
        await route.continue();
      });
      if (full) await button(page, "Full screen").click();
      const layout = () =>
        box(page).evaluate((el) =>
          [".drills-panel", ".drills-chord", ".drills-score img", ".keyboard", ".drills-controls", ".drills-progress", ".drills-transport"].map((part) => {
            const { left, top, width, height } = el.querySelector(part)!.getBoundingClientRect();
            const from = el.querySelector(".drills-head")!.getBoundingClientRect();
            return [part, ...[left - from.left, top - from.top, width, height].map(Math.round)];
          }),
        );
      const idle = await layout();
      await button(page, "Play").click();
      const spinner = box(page).locator(".drills-spinner");
      await expect(spinner).toBeVisible();
      expect(
        await spinner.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const music = el.closest("section")!.querySelector(".drills-score img")!.getBoundingClientRect();
          return [r.left + r.right - music.left - music.right, r.top + r.bottom - music.top - music.bottom].map((twice) => Math.abs(Math.round(twice / 2)));
        }),
      ).toEqual([0, 0]);
      expect(await layout()).toEqual(idle);
      release();
      await expect(status(page)).toHaveText("Count-in");
      await expect(spinner).toBeHidden();
      expect(await layout()).toEqual(idle);
      await click(page, 0.99);
      await expect(status(page)).toHaveText("Repeat 8 of 8");
      expect(await layout()).toEqual(idle);
      // At the right end of the chord name's row.
      const { right, head, lines } = await box(page).evaluate((el) => {
        const row = el.querySelector(".drills-panel-head")!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(".drills-status-text")!);
        const words = range.getBoundingClientRect();
        return { right: row.right - words.right, head: [words.top >= row.top - 1, words.bottom <= row.bottom + 1], lines: range.getClientRects().length };
      });
      expect(Math.abs(right)).toBeLessThanOrEqual(1);
      expect(head).toEqual([true, true]);
      expect(lines).toBe(1);
      await button(page, "Stop").click();
    });
});

// Where the box is a column in full screen, the message has its own line under the bar. It once shared
// the bar's, and the bar was drawn across it: visible to a test, and not to a reader.
test.describe("Drills error beside the progress bar", () => {
  const WIDER = [
    { name: "a large desktop, full screen", width: 1920, height: 1080, full: true },
    { name: "a phone on its side, full screen", width: 844, height: 390, full: true },
  ];
  for (const live of [false, true]) // the live site has no line about its stand-in sound
    for (const { name, width, height, full } of [...PLACES, ...WIDER])
      test(`can be read, with nothing drawn over it, on ${name}${live ? ", as on the live site" : ""}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        if (live)
          await page.route(`**${LESSON}`, async (route) => {
            const response = await route.fetch();
            await route.fulfill({ response, body: (await response.text()).replace(/<div class="drills-standin">[^<]*<\/div>/, "") });
          });
        await open(page);
        await expect(box(page).locator(".drills-standin")).toHaveCount(live ? 0 : 1);
        let fail = true;
        await page.route("**/drills/c6-positions/C.musicxml", (route) => (fail ? route.abort() : route.continue()));
        if (full) await button(page, "Full screen").click();
        const layout = () =>
          box(page).evaluate((el) => {
            const from = el.querySelector(".drills-head")!.getBoundingClientRect();
            return [".drills-keys", ".drills-score img", ".keyboard", ".drills-controls", ".drills-progress"].map((part) => {
              const { left, top, width, height } = el.querySelector(part)!.getBoundingClientRect();
              return [part, ...[left - from.left, top - from.top, width, height].map(Math.round)];
            });
          });
        await click(page, 0.4); // the handle in the middle of the words
        const idle = await layout();
        await button(page, "Play").click();
        const error = box(page).getByRole("alert");
        await expect(error).toHaveText("The drill's audio could not be loaded. Please try again.");
        await expect(box(page)).toHaveAttribute("data-state", "idle");
        expect(await layout()).toEqual(idle);

        // What is at the words, all along them, is the message, and no part of the bar is there.
        await error.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        const seen = await error.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const bar = el.closest("section")!.querySelector(".drills-progress")!.getBoundingClientRect();
          const covered: string[] = [];
          for (const { left, top, width, height } of range.getClientRects())
            for (let x = 0; x <= 20; x++)
              for (const y of [0.1, 0.5, 0.9]) {
                const at = document.elementFromPoint(left + 1 + ((width - 2) * x) / 20, top + height * y);
                if (at !== el) covered.push(at?.className ?? "off the screen");
              }
          return { covered, gap: range.getBoundingClientRect().top - bar.bottom };
        });
        expect(seen.covered).toEqual([]);
        expect(seen.gap).toBeGreaterThanOrEqual(0);
        // The very same picture as with all that is near it taken away.
        const clip = (await error.boundingBox())!;
        const painted = await page.screenshot({ clip });
        await page.addStyleTag({ content: ".drills-progress, .drills-progress *, .drills-standin { visibility: hidden !important }" });
        const alone = await page.screenshot({ clip });
        expect(painted.equals(alone), "nothing painted over the message").toBe(true);
        await page.evaluate(() => document.head.querySelector("style:last-of-type")!.remove());

        // The bar is still there to use, and Play tries again from the handle.
        await click(page, 0.7);
        fail = false;
        await setPace(page, 0.001);
        await button(page, "Play").click();
        await expect(box(page)).toHaveAttribute("data-state", "playing");
        await expect(error).toBeHidden();
        await expectAt(page, 0.7, 4);
        expect(await layout()).toEqual(idle);
        await button(page, "Stop").click();
      });
});
