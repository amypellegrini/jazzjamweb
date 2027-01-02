import { test, expect, type Page } from "@playwright/test";
import { deliberately } from "./support/deliberately";
import { openWholeLessons } from "./support/whole-lessons";

// Playing a drill (amypellegrini/jazzjamweb#112). The site under test is built without a render
// endpoint, so the box plays its stand-in (src/assets/js/drills/standin.mjs): the same contract
// as the real endpoint (v2 on amypellegrini/musicpracticepro#859), answered inside the page from
// the score the site publishes, with a tone and a click. The last tests point the page at an endpoint instead, served from here.
const LESSON = "/courses/block-chords/building-block-chords/";
const SCORES = "/assets/courses/block-chords/drills/c6-positions/";

type Seen = { state: string; block?: string; repeat?: string; at: number; left: string; shown: boolean };
type Block = { repeat: number; index: number; startSeconds: number };
type Render = { durationSeconds: number; countInBeats: number; blocks: Block[] };

const box = (page: Page) => page.locator("article section.drills");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const state = (page: Page) => box(page).getAttribute("data-state");

/** Records every gain the page creates from now on, so a test can read what is audible. */
async function recordGains(page: Page) {
  await page.addInitScript(() => {
    const gains: GainNode[] = ((window as any).drillGains = []);
    const create = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = create.call(this);
      gains.push(gain);
      return gain;
    };
  });
}

/** Opens the lesson, recording every gain the page creates. */
async function open(page: Page) {
  await recordGains(page);
  await page.goto(LESSON);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
}

/** The fastest drill there is: 240 bpm, so a pass of the exercise takes three seconds. */
async function fastest(page: Page, repeats: string) {
  while (await button(page, "Faster").isEnabled()) await button(page, "Faster").click();
  await expect(box(page).locator(".drills-tempo-value")).toHaveText("240");
  await button(page, repeats).click();
}

/** Records, from now on, every change of the box's state and block, with the clock's reading. */
async function record(page: Page) {
  await box(page).evaluate((el: any) => {
    const seen: any[] = ((window as any).drillSeen = []);
    const cursor = el.querySelector(".drills-cursor");
    new MutationObserver(() =>
      seen.push({
        state: el.dataset.state,
        block: el.dataset.block,
        repeat: el.dataset.repeat,
        at: el.drills.position(),
        left: cursor.style.left,
        shown: !cursor.hidden,
      }),
    ).observe(el, { attributes: true, attributeFilter: ["data-state", "data-block", "data-repeat"] });
  });
}
/** Waits for the selected key's sheet music and keyboard chart, so the panel has its final size. */
async function scoreLoaded(page: Page) {
  await expect
    .poll(() => box(page).locator(".drills-score img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(box(page).locator(".keyboard svg")).toBeVisible();
}

/** Where the transport row, the progress tracker and the score sit on the page, to the pixel. */
const layout = (page: Page) =>
  box(page).evaluate((el) =>
    Object.fromEntries(
      [".drills-transport", ".drills-progress", ".drills-score"].map((selector) => {
        const r = el.querySelector(selector)!.getBoundingClientRect();
        return [selector, [r.left, r.top + window.scrollY, r.width, r.height].map(Math.round)];
      }),
    ),
  );

/** What the muted-sound note reads on screen: the words a sighted student sees. */
const muted = (page: Page) =>
  box(page).locator(".drills-note").evaluate((el: HTMLElement) => el.innerText.trim());

const seen = (page: Page): Promise<Seen[]> => page.evaluate(() => (window as any).drillSeen);
const render = (page: Page): Promise<Render> => box(page).evaluate((el: any) => el.drills.render());
const audible = (page: Page): Promise<number[]> =>
  page.evaluate(() => (window as any).drillGains.slice(-2).map((g: GainNode) => g.gain.value));

test.describe("Drills playback", () => {
  test("says it is playing a stand-in, not the real render", async ({ page }) => {
    await open(page);
    await expect(box(page).locator(".drills-standin")).toContainText("stand-in");
  });

  test("asks for the selected key, tempo and repeats", async ({ page }) => {
    await open(page);
    await button(page, "E♭6, not started").click();
    await fastest(page, "1×");
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    // The drill goes by the score the site publishes for that key (contract v2).
    expect(await box(page).evaluate((el: any) => el.drills.request())).toEqual({
      score: `${SCORES}Eb.musicxml`,
      tempo: 240,
      repeats: 1,
    });
    await button(page, "Stop").click();
  });

  test("counts in for eight beats, then moves the cursor block by block on the audio's clock", async ({
    page,
    request,
  }) => {
    await open(page);
    await fastest(page, "1×");
    await record(page);
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Count-in");
    await expect(box(page).locator(".drills-cursor")).toBeHidden();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 1");
    const played = await render(page);
    // Eight beats at 240 bpm before the first block.
    expect(played.countInBeats).toBe(8);
    expect(played.blocks[0].startSeconds).toBeCloseTo(2, 5);
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });

    const changes = await seen(page);
    const positions = await (await request.get(`${SCORES}C.cursor.json`)).json();
    // Nothing is under the cursor during the count-in…
    const countIn = changes.filter((c) => c.state === "playing" && c.block === "-1");
    expect(countIn.length).toBeGreaterThan(0);
    for (const c of countIn) expect(c.shown).toBe(false);
    // …then each of the nine blocks, once and in order, on its own place in the score…
    const blocks = changes.filter((c) => c.state === "playing" && Number(c.block) >= 0);
    expect(blocks.map((c) => Number(c.block))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    blocks.forEach((c, i) => {
      expect(c.shown, `block ${i}`).toBe(true);
      expect(c.left, `block ${i}`).toBe(`${positions[i].x}%`);
      // …and at the moment the render says that block sounds: the cursor reads the clock the
      // stems are scheduled on, so it lands inside the block's own span of the audio.
      const start = played.blocks[i].startSeconds;
      const end = played.blocks[i + 1]?.startSeconds ?? played.durationSeconds;
      expect(c.at, `block ${i}`).toBeGreaterThanOrEqual(start);
      expect(c.at, `block ${i}`).toBeLessThan(end);
    });
    await expect(box(page).locator(".drills-cursor")).toBeHidden();
    // It stopped when the music did, though the stand-in's stems ring on like the real ones.
    const over = changes.findLast((c) => c.state === "idle")!;
    expect(over.at).toBeGreaterThanOrEqual(played.durationSeconds);
    expect(over.at).toBeLessThan(played.durationSeconds + 0.5);
  });

  // The count-in's visual cue (#147): the top edge of the sheet music box is a straight line
  // with a dot on each click, and the number being counted is in the middle of the row under it.
  type Frame = { at: number; number: string; passed: number; bar: number };
  /** Plays a drill and reads the cue on every frame until the exercise has started. */
  const watchCountIn = async (page: Page) => {
    await box(page).evaluate((el: any) => {
      const frames: Frame[] = ((window as any).cueFrames = []);
      const bar = el.querySelector(".drills-count-in");
      const fill = bar.querySelector(".drills-count-in-fill");
      const frame = () => {
        if (el.dataset.state === "playing") {
          frames.push({
            at: el.drills.position(),
            number: el.querySelector(".drills-count-in-number").innerText.trim(),
            passed: bar.querySelectorAll(".drills-count-in-stop[data-passed]").length,
            bar: fill.getBoundingClientRect().width / bar.getBoundingClientRect().width,
          });
          if (Number(el.dataset.block) >= 0) return;
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-block", /^\d+$/, { timeout: 20_000 });
    return page.evaluate(() => (window as any).cueFrames as Frame[]);
  };

  for (const [tempo, stepsUp] of [[60, 0], [120, 12]])
    test(`shows the count-in at ${tempo} bpm: a stop passed on each click, the bar full on beat one`, async ({ page }) => {
      test.setTimeout(60_000);
      await open(page);
      for (let i = 0; i < stepsUp; i++) await button(page, "Faster").click();
      await expect(box(page).locator(".drills-tempo-value")).toHaveText(String(tempo));
      const frames = await watchCountIn(page);
      const beat = 60 / tempo;
      expect((await render(page)).blocks[0].startSeconds).toBeCloseTo(8 * beat, 5);

      // "1... 2... 1, 2, 3, 4": each number appears as its stop is passed, on its click.
      const changes = frames.filter((f, i) => f.passed > 0 && f.passed !== frames[i - 1]?.passed);
      expect(changes.map((f) => f.number)).toEqual(["1", "2", "1", "2", "3", "4"]);
      expect(changes.map((f) => f.passed)).toEqual([1, 2, 3, 4, 5, 6]);
      // On every frame the stops passed are the clicks the clock has reached. The clock can move on
      // a little between the page's reading of it and this one, never the other way.
      const clicked = (at: number) => [0, 2, 4, 5, 6, 7].filter((click) => click * beat <= at).length;
      for (const f of frames.filter((f) => f.passed > 0)) {
        expect(f.passed, `stops at ${f.at}`).toBeLessThanOrEqual(clicked(f.at));
        expect(f.passed, `stops at ${f.at}`).toBeGreaterThanOrEqual(clicked(f.at - 0.05));
      }
      // The bar runs with the clock, and is full on the first beat of the exercise, not before.
      const last = frames.at(-1)!;
      for (const f of frames.slice(0, -1)) {
        expect(Math.abs(f.bar - f.at / (8 * beat)), `bar at ${f.at}`).toBeLessThan(0.06);
        expect(f.at).toBeLessThan(8 * beat + 0.05);
      }
      expect(last.bar).toBeCloseTo(1, 2);
      expect(last.number).toBe("");
      expect(last.at).toBeGreaterThanOrEqual(8 * beat);

      // Stopped, it is back at its start.
      await button(page, "Stop").click();
      await expect(box(page).locator(".drills-count-in-fill")).toHaveCSS("width", "0px");
      await expect(box(page).locator(".drills-count-in-stop[data-passed]")).toHaveCount(0);
    });

  /** Where the sheet music box and what the count-in shows in it sit in the Drills box: the page
   *  above it may still be loading. */
  const countInLayout = (page: Page) =>
    box(page).evaluate((el) => {
      // On screen, where a point can be tested for what is drawn there.
      el.querySelector(".drills-panel")!.scrollIntoView({ block: "center", behavior: "instant" });
      const from = el.getBoundingClientRect();
      const px = (n: number) => Math.round(n * 10) / 10;
      const rect = (target: Element | Range) => {
        const r = target.getBoundingClientRect();
        return {
          left: px(r.left - from.left),
          right: px(r.right - from.left),
          top: px(r.top - from.top),
          bottom: px(r.bottom - from.top),
          width: px(r.width),
          height: px(r.height),
        };
      };
      const of = (selector: string) => rect(el.querySelector(selector)!);
      /** Where an element's words are, which its own box may not say: the note's every wording. */
      const words = (selector: string) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(selector)!);
        return rect(range);
      };
      /** Whether the middle and all four sides of a dot are on screen: not cut off, nor covered. */
      const whole = (dot: Element) => {
        const { left, right, top, bottom } = dot.getBoundingClientRect();
        const [x, y] = [(left + right) / 2, (top + bottom) / 2];
        return [[x, y], [left + 1, y], [right - 1, y], [x, top + 1], [x, bottom - 1]].every(
          ([px, py]) => document.elementFromPoint(px, py) === dot,
        );
      };
      const radius = (selector: string) => getComputedStyle(el.querySelector(selector)!).borderRadius;
      return {
        radii: { panel: radius(".drills-panel"), bar: radius(".drills-count-in"), fill: radius(".drills-count-in-fill") },
        stopsWhole: [...el.querySelectorAll(".drills-count-in-stop")].map(whole),
        panel: of(".drills-panel"),
        bar: of(".drills-count-in"),
        stops: [...el.querySelectorAll(".drills-count-in-stop")].map(rect),
        head: of(".drills-panel-head"),
        chord: words(".drills-chord"),
        number: of(".drills-count-in-number"),
        note: words(".drills-note"),
        score: of(".drills-score"),
      };
    });

  // The exercise with the longest chord name, too: its row has the least room.
  for (const lesson of [LESSON, "/courses/block-chords/two-five-one-block-chords/"])
    for (const width of [1280, 390, 360])
      test(`shows the count-in as the top edge of the sheet music box, ${width}px wide: ${lesson}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openWholeLessons(page);
        await page.goto(lesson);
        await expect(box(page)).toHaveAttribute("data-state", "idle");
        // D♭ has the widest chord name of every drill.
        await box(page).locator('.drills-keys [data-key="Db"]').click();
        await expect(box(page).locator(".drills-chord")).toContainText("D♭");
        await expect(box(page).locator(".drills-score img")).toHaveAttribute("src", /Db\.svg$/);
        await scoreLoaded(page);
        const idle = await countInLayout(page);

        // The line is the box's top side, from one edge to the other: thin and straight, its ends
        // square over the box's own rounded corners.
        expect(Math.abs(idle.bar.left - idle.panel.left)).toBeLessThan(1);
        expect(Math.abs(idle.bar.right - idle.panel.right)).toBeLessThan(1);
        expect(Math.abs(idle.bar.top - idle.panel.top)).toBeLessThan(1);
        expect(idle.bar.height).toBeGreaterThanOrEqual(3);
        expect(idle.bar.height).toBeLessThanOrEqual(5);
        expect(idle.radii).toEqual({ panel: "6px", bar: "0px", fill: "0px" });
        // Each dot is centred on the line where its click falls, the first one on the line's very
        // end, and stands out from the line, whole.
        const middle = (r: { top: number; bottom: number }) => (r.top + r.bottom) / 2;
        expect(idle.stops).toHaveLength(6);
        [0, 0.25, 0.5, 0.625, 0.75, 0.875].forEach((at, i) => {
          const dot = idle.stops[i];
          const click = idle.panel.left + at * idle.panel.width;
          expect(Math.abs((dot.left + dot.right) / 2 - click), `dot ${i + 1} across`).toBeLessThan(1);
          expect(Math.abs(middle(dot) - middle(idle.bar)), `dot ${i + 1} on the line`).toBeLessThan(1);
          expect(dot.height).toBeGreaterThanOrEqual(idle.bar.height * 2);
          expect(dot.width).toBe(dot.height);
        });
        expect(idle.stopsWhole).toEqual(Array(6).fill(true));

        // The number is in the middle of the box, on the chord name's line, clear of that name and
        // of every wording of the muted note. The row is one line high, whatever the note needs,
        // and there is no other before the sheet music.
        const across = (r: { left: number; right: number }) => (r.left + r.right) / 2;
        expect(Math.abs(across(idle.number) - across(idle.panel)), "number in the middle").toBeLessThan(1);
        expect(idle.head.top).toBeGreaterThanOrEqual(idle.stops[0].bottom);
        expect(idle.number.top).toBeLessThan(idle.chord.bottom);
        expect(idle.number.bottom).toBeGreaterThan(idle.chord.top);
        expect(idle.number.left - idle.chord.right, "chord name to number").toBeGreaterThanOrEqual(4);
        expect(idle.note.left - idle.number.right, "number to note").toBeGreaterThanOrEqual(4);
        expect(idle.note.right).toBeLessThanOrEqual(idle.head.right + 1);
        expect(idle.note.top).toBeGreaterThanOrEqual(idle.stops[0].bottom);
        expect(idle.note.bottom).toBeLessThanOrEqual(idle.score.top + 1);
        expect(idle.head.height).toBeLessThanOrEqual(24);
        expect(idle.score.top - idle.head.bottom).toBeLessThan(1);

        // Nothing moves as the number comes and goes, whatever the note says.
        await button(page, "Piano").click();
        await button(page, "Backing").click();
        await button(page, "Play").click();
        await expect(box(page).locator(".drills-count-in-number")).toHaveText("2", { timeout: 15_000 });
        expect(await countInLayout(page)).toEqual(idle);
        await expect(box(page)).toHaveAttribute("data-block", /^\d+$/, { timeout: 15_000 });
        await expect(box(page).locator(".drills-count-in-number")).toHaveText("");
        expect(await countInLayout(page)).toEqual(idle);
        await button(page, "Stop").click();
        expect(await countInLayout(page)).toEqual(idle);
      });

  test("plays the chosen number of repeats, then stops on its own", async ({ page }) => {
    test.setTimeout(60_000);
    await open(page);
    await fastest(page, "4×");
    await record(page);
    await button(page, "Play").click();
    await expect(button(page, "Stop")).toBeVisible();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 4 of 4", { timeout: 20_000 });
    // Four repeats played through: the run ends asking the student how it went (#118).
    await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 15_000 });
    // Once it is answered the tracker is back at its start, ready for the next run.
    await deliberately(page);
    await box(page).locator('[data-assessment="done"]').click();
    await expect(button(page, "Play")).toBeVisible();
    await expect(box(page).locator(".drills-progress")).toBeVisible();
    await expect(box(page).locator(".drills-status")).toHaveText("");

    const played = await render(page);
    expect(played.blocks).toHaveLength(4 * 9);
    const passes = (await seen(page))
      .filter((c) => c.state === "playing" && Number(c.block) >= 0)
      .map((c) => `${c.repeat}:${c.block}`);
    // Every block of every pass, once, in order: four times through and no further.
    expect([...new Set(passes)]).toEqual(played.blocks.map((b) => `${b.repeat}:${b.index}`));
  });

  test("locks key, tempo and repeats while it plays, and frees them when stopped", async ({ page }) => {
    await open(page);
    await button(page, "Play").click();
    const locked = box(page).locator(".drills-keys button, .drills-step, .drills-repeats button");
    await expect(locked).toHaveCount(12 + 2 + 3);
    // Locked from the click, before the audio has even loaded.
    for (const control of await locked.all()) await expect(control).toBeDisabled();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await button(page, "F6, not started").click({ force: true });
    await button(page, "Faster").click({ force: true });
    await button(page, "8×").click({ force: true });
    await expect(box(page).locator(".drills-chord")).toHaveText("C6");
    await expect(box(page).locator(".drills-tempo-value")).toHaveText("60");
    await expect(button(page, "4×")).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, "Piano")).toBeEnabled();
    await expect(button(page, "Backing")).toBeEnabled();

    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    for (const control of await box(page).locator(".drills-keys button, .drills-repeats button").all())
      await expect(control).toBeEnabled();
    await expect(box(page).locator(".drills-cursor")).toBeHidden();
    await button(page, "F6, not started").click();
    await expect(box(page).locator(".drills-chord")).toHaveText("F6");
  });

  test("silences the piano and keeps the backing going when Piano is off", async ({ page }) => {
    await open(page);
    await fastest(page, "4×");
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 4");
    expect(await audible(page)).toEqual([1, 1]); // piano, backing

    await button(page, "Piano").click();
    await expect(button(page, "Piano")).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => muted(page)).toBe("Piano muted");
    expect(await audible(page)).toEqual([0, 1]);
    // The run carries on: same clock, the cursor keeps moving.
    const before = await box(page).evaluate((el: any) => el.drills.position());
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 2 of 4");
    expect(await state(page)).toBe("playing");
    expect(await box(page).evaluate((el: any) => el.drills.position())).toBeGreaterThan(before);

    await button(page, "Piano").click();
    expect(await audible(page)).toEqual([1, 1]);
    await expect.poll(() => muted(page)).toBe("");
    await button(page, "Stop").click();
  });

  test("silences the backing when Backing is off, after the count-in, which is always heard", async ({ page }) => {
    await open(page);
    await fastest(page, "4×");
    // Chosen before Play: the count-in still sounds, and the backing goes silent with the first block.
    await button(page, "Backing").click();
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    expect(await audible(page)).toEqual([1, 1]);
    // Turning Backing on and off again during the count-in does not silence it.
    await button(page, "Backing").click();
    await button(page, "Backing").click();
    expect(await box(page).getAttribute("data-block")).toBe("-1");
    expect(await audible(page)).toEqual([1, 1]);
    // It falls silent on the audio clock, at the first block: watched frame by frame, the backing
    // is up until then and down from then on.
    const first = (await render(page)).blocks[0].startSeconds;
    const { lastHeard, firstSilent } = await box(page).evaluate(
      (el: any) =>
        new Promise<{ lastHeard: number; firstSilent: number }>((resolve) => {
          let lastHeard = 0;
          const backing = (window as any).drillGains.at(-1) as GainNode;
          const frame = () => {
            const at = el.drills.position();
            if (backing.gain.value > 0) lastHeard = at;
            else return resolve({ lastHeard, firstSilent: at });
            requestAnimationFrame(frame);
          };
          frame();
        }),
    );
    expect(lastHeard).toBeLessThan(first);
    expect(firstSilent).toBeGreaterThanOrEqual(first);
    expect(firstSilent - first).toBeLessThan(0.1);
    expect(await audible(page)).toEqual([1, 0]);
    // After the count-in, Backing works as it always has.
    await button(page, "Backing").click();
    expect(await audible(page)).toEqual([1, 1]);
    await button(page, "Backing").click();
    expect(await audible(page)).toEqual([1, 0]);
    expect(await state(page)).toBe("playing");
    await button(page, "Stop").click();
  });

  test("stops the Exercise box's player when a drill starts, and the drill when that player starts", async ({
    page,
  }) => {
    await open(page);
    await page.locator("article details.exercise summary").click();
    const audio = page.locator("article details.exercise audio");
    const paused = () => audio.evaluate((a: HTMLAudioElement) => a.paused);
    await audio.evaluate((a: HTMLAudioElement) => ((a.muted = true), a.play()));
    await expect.poll(paused).toBe(false);

    await button(page, "Play").click();
    await expect.poll(paused).toBe(true);
    await expect(box(page)).toHaveAttribute("data-state", "playing");

    await audio.evaluate((a: HTMLAudioElement) => a.play());
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect.poll(paused).toBe(false);
    await expect(button(page, "Play")).toBeVisible();
  });

  test("stops the read-along narration when a drill starts, and the drill when the narration starts", async ({
    page,
  }) => {
    await open(page);
    const listen = page.locator("#listen");
    await expect(listen).toBeVisible();
    const silent = () => page.evaluate(() => [...document.querySelectorAll("audio")].every((a) => a.paused));

    await listen.click();
    await expect(listen).toHaveText("❚❚ Pause");
    await expect.poll(silent).toBe(false);

    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    // The narration has stopped, and its button offers to carry on.
    await expect(listen).toHaveText("▶ Listen");
    await expect.poll(silent).toBe(true);

    await listen.click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(listen).toHaveText("❚❚ Pause");
    await expect.poll(silent).toBe(false);
    await listen.click();
  });

  // The first notated example the read-along plays, and its own player.
  const example = (page: Page) => page.locator("article > figure").filter({ has: page.locator("audio") }).first();
  const own = (page: Page, action: "play" | "pause") =>
    example(page)
      .locator("audio")
      .evaluate((a: HTMLAudioElement, act) => (act === "play" ? a.play() : a.pause()), action);
  const sounding = (page: Page) => example(page).locator("audio").evaluate((a: HTMLAudioElement) => !a.paused);

  test("the Listen button follows an example resumed on its own player after a drill paused it", async ({ page }) => {
    await open(page);
    const listen = page.locator("#listen");
    await listen.click();
    await example(page).locator(".example-title").click();
    await expect.poll(() => sounding(page)).toBe(true);
    await expect(listen).toHaveText("❚❚ Pause");

    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(listen).toHaveText("▶ Listen");
    await expect.poll(() => sounding(page)).toBe(false);

    await own(page, "play");
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(listen).toHaveText("❚❚ Pause");
    await listen.click();
    await expect(listen).toHaveText("▶ Listen");
    await expect.poll(() => sounding(page)).toBe(false);
  });

  test("the Listen button follows an example paused and resumed on its own player during read-along", async ({
    page,
  }) => {
    await open(page);
    const listen = page.locator("#listen");
    await listen.click();
    await example(page).locator(".example-title").click();
    await expect.poll(() => sounding(page)).toBe(true);

    await own(page, "pause");
    await expect(listen).toHaveText("▶ Listen");
    await own(page, "play");
    await expect(listen).toHaveText("❚❚ Pause");
    await listen.click();
    await expect(listen).toHaveText("▶ Listen");
    await expect.poll(() => sounding(page)).toBe(false);
  });

  test("shows the cursor once the score's positions arrive, even part-way through a run", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route(`**${SCORES}C.cursor.json`, async (route) => {
      await held;
      await route.continue();
    });
    await open(page);
    await fastest(page, "4×");
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 4");
    await expect(box(page).locator(".drills-cursor")).toBeHidden();
    release();
    await expect(box(page).locator(".drills-cursor")).toBeVisible();
    await button(page, "Stop").click();
  });

  test("asks again for the score's positions on Play when they failed to load", async ({ page }) => {
    let asked = 0;
    await page.route(`**${SCORES}C.cursor.json`, (route) => (++asked === 1 ? route.abort() : route.continue()));
    await open(page);
    await expect.poll(() => asked).toBe(1);
    await fastest(page, "1×");
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 1");
    await expect(box(page).locator(".drills-cursor")).toBeVisible();
    expect(asked).toBe(2);
    await button(page, "Stop").click();
  });

  test("wakes the audio inside the click that starts a drill, not once it has loaded", async ({ page }) => {
    // iOS Safari starts a suspended AudioContext only from inside a user gesture: a resume()
    // after the render and stems have loaded may never start it. Here every context reads as
    // suspended until it is resumed, and each resume() says whether a click was being handled.
    await page.addInitScript(() => {
      const resumes: boolean[] = ((window as any).drillResumes = []);
      let inClick = false;
      window.addEventListener("click", () => (inClick = true), true);
      window.addEventListener("click", () => (inClick = false));
      const woken = new WeakSet<BaseAudioContext>();
      const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "state")!;
      Object.defineProperty(BaseAudioContext.prototype, "state", {
        get() {
          return woken.has(this) ? state.get!.call(this) : "suspended";
        },
      });
      const resume = AudioContext.prototype.resume;
      AudioContext.prototype.resume = function () {
        resumes.push(inClick);
        woken.add(this);
        return resume.call(this);
      };
    });
    await open(page);
    await fastest(page, "1×");
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    expect(await page.evaluate(() => (window as any).drillResumes[0])).toBe(true);
    await button(page, "Stop").click();
  });

  test("says which sounds are muted, in space kept for it, so nothing moves", async ({ page }) => {
    await open(page);
    await scoreLoaded(page);
    const before = await layout(page);
    expect(await muted(page)).toBe("");
    // The toggles keep their names; only the note says what is silent.
    await button(page, "Piano").click();
    await expect.poll(() => muted(page)).toBe("Piano muted");
    expect(await layout(page)).toEqual(before);
    await button(page, "Backing").click();
    await expect.poll(() => muted(page)).toBe("Piano muted · Drums muted");
    expect(await layout(page)).toEqual(before);
    await button(page, "Piano").click();
    await expect.poll(() => muted(page)).toBe("Drums muted");
    expect(await layout(page)).toEqual(before);

    // The same while a drill plays.
    await fastest(page, "4×");
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 4");
    expect(await layout(page)).toEqual(before);
    await button(page, "Piano").click();
    await expect.poll(() => muted(page)).toBe("Piano muted · Drums muted");
    expect(await layout(page)).toEqual(before);
    await button(page, "Backing").click();
    await expect.poll(() => muted(page)).toBe("Piano muted");
    expect(await layout(page)).toEqual(before);
    await button(page, "Piano").click();
    await expect.poll(() => muted(page)).toBe("");
    expect(await layout(page)).toEqual(before);
    await button(page, "Stop").click();
  });

  test("keeps the progress tracker in place before, during and after a run", async ({ page }) => {
    await open(page);
    await fastest(page, "1×");
    await scoreLoaded(page);
    const progress = box(page).locator(".drills-progress");
    // Idle: the tracker is there, at its start.
    await expect(progress).toBeVisible();
    await expect(box(page).locator(".drills-progress-fill")).toHaveCSS("width", "0px");
    const before = await layout(page);

    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Count-in");
    expect(await layout(page)).toEqual(before);
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 1");
    expect(await layout(page)).toEqual(before);
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await expect(progress).toBeVisible();
    expect(await layout(page)).toEqual(before);

    // Stopped by hand, the same.
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 1");
    await button(page, "Stop").click();
    await expect(progress).toBeVisible();
    expect(await layout(page)).toEqual(before);
  });

  test("plays on a phone, with nothing spilling sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await fastest(page, "1×");
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText("Repeat 1 of 1");
    await expect(box(page).locator(".drills-cursor")).toBeVisible();
    const fits = await box(page).evaluate((el) => {
      const frame = el.getBoundingClientRect();
      const cursor = el.querySelector(".drills-cursor")!.getBoundingClientRect();
      return (
        document.documentElement.scrollWidth <= window.innerWidth &&
        cursor.left >= frame.left &&
        cursor.right <= frame.right
      );
    });
    expect(fits).toBe(true);
    await button(page, "Stop").click();
  });
});

// A fixture answer to the contract's request, and short silent stems to go with it. Its timing is
// deliberately not what 60 bpm would give: the page has to follow the render, not do the sums.
const ENDPOINT = "https://render.test/v1";
const fixture = {
  score: `${SCORES}C.musicxml`,
  tempo: 60,
  repeats: 4,
  countInBeats: 8,
  durationSeconds: 3, // the music; the stems ring on for two seconds more
  stems: { piano: "/stems/piano.wav", backing: "https://stems.test/backing.wav" },
  blocks: [0, 1, 2].map((index) => ({ repeat: 0, index, startSeconds: 0.6 + index * 0.7 })),
};
function silence(seconds: number) {
  const rate = 8000;
  const wav = Buffer.alloc(44 + seconds * rate, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + seconds * rate, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(seconds * rate, 40);
  return wav;
}
const cors = { "Access-Control-Allow-Origin": "*" };

/** The lesson as it is built with DRILLS_RENDER_URL set, and that endpoint served by the test. */
type Answer = { status: number; body: unknown; afterMs?: number };
async function openAgainstEndpoint(page: Page, answer: Answer | ((url: string) => Promise<Answer>)) {
  const calls: string[] = [];
  await page.route(`**${LESSON}`, async (route) => {
    const response = await route.fetch();
    const html = (await response.text())
      .replace('"endpoint":""', `"endpoint":"${ENDPOINT}"`)
      .replace(/<div class="drills-standin">[^<]*<\/div>/, "");
    await route.fulfill({ response, body: html });
  });
  await page.route("https://render.test/**", async (route) => {
    const url = route.request().url();
    // Usage reports go to the same endpoint; drills-tracking.spec.ts covers them.
    if (url.endsWith("/drills/events")) return route.fulfill({ status: 204, headers: cors });
    calls.push(url);
    if (url.includes("/drills/render")) {
      const { status, body, afterMs } = typeof answer === "function" ? await answer(url) : answer;
      // A first render takes the engine many seconds; a cached one is instant.
      if (afterMs) await new Promise((done) => setTimeout(done, afterMs));
      return route.fulfill({ status, json: body, headers: cors });
    }
    await route.fulfill({ body: silence(5), contentType: "audio/wav", headers: cors });
  });
  await page.route("https://stems.test/**", async (route) => {
    calls.push(route.request().url());
    await route.fulfill({ body: silence(5), contentType: "audio/wav", headers: cors });
  });
  await page.goto(LESSON);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  return calls;
}

test.describe("Drills playback against a render endpoint", () => {
  test("fetches the render and both stems from the configured endpoint, and follows its timing", async ({
    page,
  }) => {
    const calls = await openAgainstEndpoint(page, { status: 200, body: fixture });
    await expect(box(page).locator(".drills-standin")).toHaveCount(0);
    await record(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    expect(calls).toEqual([
      `${ENDPOINT}/drills/render?score=${encodeURIComponent(`${SCORES}C.musicxml`)}&tempo=60&repeats=4`,
      "https://render.test/stems/piano.wav",
      "https://stems.test/backing.wav",
    ]);
    const changes = await seen(page);
    const blocks = changes.filter((c) => c.state === "playing" && Number(c.block) >= 0);
    expect(blocks.map((c) => Number(c.block))).toEqual([0, 1, 2]);
    blocks.forEach((c, i) => {
      expect(c.at).toBeGreaterThanOrEqual(fixture.blocks[i].startSeconds);
      expect(c.at).toBeLessThan(fixture.blocks[i + 1]?.startSeconds ?? fixture.durationSeconds);
    });
    // The run is over when the render says the music is, while the stems are still ringing.
    const over = changes.findLast((c) => c.state === "idle")!;
    expect(over.at).toBeGreaterThanOrEqual(fixture.durationSeconds);
    expect(over.at).toBeLessThan(fixture.durationSeconds + 0.5);
  });

  test("draws no cursor when the render's blocks are not the score's", async ({ page }) => {
    // Three blocks a pass here, nine on the page's sheet music: a cursor would point at the
    // wrong notes, so the drill plays without one.
    await openAgainstEndpoint(page, { status: 200, body: fixture });
    await record(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    const blocks = (await seen(page)).filter((c) => c.state === "playing");
    expect(blocks.length).toBeGreaterThan(0);
    for (const c of blocks) expect(c.shown).toBe(false);
  });

  test("waits for a slow render with the controls locked, and starts the clock only once it has both stems", async ({
    page,
  }) => {
    await openAgainstEndpoint(page, { status: 200, body: fixture, afterMs: 2500 });
    await record(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await expect(box(page).locator(".drills-status")).toHaveText("Preparing the audio…");
    await expect(button(page, "Stop")).toBeVisible();
    await expect(button(page, "Faster")).toBeDisabled();
    await expect(box(page).locator(".drills-cursor")).toBeHidden();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 10_000 });
    const changes = await seen(page);
    // Nothing moved while it loaded…
    for (const c of changes.filter((c) => c.state === "loading")) expect(c.at).toBe(0);
    // …and the count-in began at the start of the stems, not part-way in.
    const first = changes.find((c) => c.state === "playing")!;
    expect(first.at).toBeLessThan(0.3);
    await button(page, "Stop").click();
  });

  test("shows a small spinner while it waits, announced to assistive technology, with nothing moving", async ({
    page,
  }) => {
    await openAgainstEndpoint(page, { status: 200, body: fixture, afterMs: 2500 });
    await scoreLoaded(page);
    const spinner = box(page).locator(".drills-spinner");
    await expect(spinner).toBeHidden();
    const before = await layout(page);

    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await expect(spinner).toBeVisible();
    const size = (await spinner.boundingBox())!;
    expect(size.width).toBeLessThanOrEqual(24);
    expect(size.height).toBeLessThanOrEqual(24);
    // In place of the words on screen, which stay for a screen reader in the status region.
    const status = box(page).getByRole("status");
    await expect(status).toHaveText("Preparing the audio…");
    const words = (await box(page).getByText("Preparing the audio…").boundingBox())!;
    expect(words.width).toBeLessThanOrEqual(1);
    expect(await layout(page)).toEqual(before);

    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 10_000 });
    await expect(spinner).toBeHidden();
    expect(await layout(page)).toEqual(before);
    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    expect(await layout(page)).toEqual(before);
  });

  test("holds the spinner still for anyone who asks for less motion", async ({ page }) => {
    await openAgainstEndpoint(page, { status: 200, body: fixture, afterMs: 2500 });
    await button(page, "Play").click();
    const spinner = box(page).locator(".drills-spinner");
    await expect(spinner).toBeVisible();
    const animation = () => spinner.evaluate((el) => getComputedStyle(el).animationName);
    expect(await animation()).not.toBe("none");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await animation()).toBe("none");
    await button(page, "Stop").click();
  });

  test("says a long wait is expected the first time", async ({ page }) => {
    await openAgainstEndpoint(page, { status: 200, body: fixture, afterMs: 6000 });
    await button(page, "Play").click();
    await expect(box(page).locator(".drills-status")).toHaveText(
      "Still preparing: a new key or tempo can take half a minute the first time.",
      { timeout: 8000 },
    );
    await button(page, "Stop").click();
  });

  test("does not start a drill that was stopped while it loaded", async ({ page }) => {
    await openAgainstEndpoint(page, { status: 200, body: fixture, afterMs: 1500 });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(button(page, "Faster")).toBeEnabled();
    await page.waitForTimeout(2500);
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    expect(await box(page).evaluate((el: any) => el.drills.position())).toBe(0);
  });

  test("keeps the playing run's count-in when a stopped run's render lands after it started", async ({ page }) => {
    // Play at 60 bpm and Stop while it prepares, then Play at 240: the 60 bpm render (eight
    // seconds of count-in) is held until the 240 bpm run (two seconds) is playing.
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let landed = () => {};
    const stale = new Promise<void>((done) => (landed = done));
    const at = (tempo: number, startSeconds: number, durationSeconds: number) => ({
      ...fixture,
      tempo,
      repeats: 1,
      durationSeconds,
      blocks: [0, 1, 2].map((index) => ({ repeat: 0, index, startSeconds: startSeconds + index * 0.5 })),
    });
    await recordGains(page);
    await openAgainstEndpoint(page, async (url) => {
      if (!url.includes("tempo=60")) return { status: 200, body: at(240, 2, 4.5) };
      await held;
      setTimeout(landed, 500); // time for the page to take the answer and fetch what it asks for
      return { status: 200, body: at(60, 8, 12) };
    });
    await button(page, "1×").click();
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await button(page, "Stop").click();
    await fastest(page, "1×");
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    release();
    await stale;
    // Past the playing run's count-in, Backing off silences the backing at once.
    await expect.poll(() => box(page).evaluate((el: any) => el.drills.position())).toBeGreaterThan(2.1);
    await button(page, "Backing").click();
    expect(await audible(page)).toEqual([1, 0]);
    expect((await render(page)).blocks[0].startSeconds).toBe(2);
    await button(page, "Stop").click();
  });

  test("says so, and frees the controls, when the endpoint refuses", async ({ page }) => {
    await openAgainstEndpoint(page, { status: 404, body: { error: "the site has no such score" } });
    await button(page, "Play").click();
    await expect(box(page).getByRole("alert")).toHaveText(
      "The drill's audio could not be loaded. Please try again.",
    );
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(button(page, "Play")).toBeEnabled();
    await expect(button(page, "Faster")).toBeEnabled();
  });
});
