import { test, expect, type Page } from "@playwright/test";

// The keyboard chart of the Drills box (amypellegrini/jazzjamweb#145): the one the notated examples
// have, under the drill's score, in the chosen key, its keys lit block by block as the drill plays.
const LESSON = "/courses/block-chords/building-block-chords/";
const SCORES = "/assets/courses/block-chords/drills/c6-positions/";

const box = (page: Page) => page.locator("article section.drills");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const chart = (page: Page) => box(page).locator(".keyboard svg");
const lit = (page: Page) => box(page).locator(".keyboard rect.sounding");
const rects = (svg: string) => [...svg.matchAll(/<rect [^>]*x="([^"]+)"/g)].map((m) => m[1]);

/** The chart on the page is the published one of this key. */
async function showsKey(page: Page, key: string) {
  const published = rects(await (await page.request.get(`${SCORES}${key}.keyboard.svg`)).text());
  expect(published.length).toBeGreaterThan(0);
  await expect
    .poll(() => chart(page).locator("rect[x]").evaluateAll((els) => els.map((el) => el.getAttribute("x"))))
    .toEqual(published);
  await expect(chart(page)).toHaveCount(1);
}

/** Records the lit keys, by their place in the chart, at every change of block. */
const record = (page: Page) =>
  box(page).evaluate((el) => {
    const seen: any[] = ((window as any).chartSeen = []);
    new MutationObserver(() =>
      seen.push({
        block: el.dataset.block,
        lit: [...el.querySelectorAll(".keyboard rect")].flatMap((r, i) => (r.classList.contains("sounding") ? [i] : [])),
      }),
    ).observe(el, { attributes: true, attributeFilter: ["data-block"] });
  });

async function fastest(page: Page) {
  while (await button(page, "Faster").isEnabled()) await button(page, "Faster").click();
}

test.describe("Drills keyboard chart", () => {
  test("shows one keyboard under the score, looking like the exercise's own", async ({ page }) => {
    await page.goto(LESSON);
    await showsKey(page, "C");
    await expect(lit(page)).toHaveCount(0);
    const look = await page.evaluate(() => {
      const of = (selector: string) => {
        const svg = document.querySelector(`${selector} .keyboard svg`)!;
        return [svg.getAttribute("viewBox"), svg.getAttribute("aria-hidden"), svg.querySelectorAll("rect").length];
      };
      const score = document.querySelector(".drills-score")!.getBoundingClientRect();
      const keyboard = document.querySelector(".drills .keyboard svg")!.getBoundingClientRect();
      return { drill: of(".drills"), exercise: of("details.exercise"), below: keyboard.top >= score.bottom };
    });
    expect(look.drill).toEqual(look.exercise);
    expect(look.below).toBe(true);
  });

  test("follows the chosen key, whichever chart arrives last", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route(`**${SCORES}F.keyboard.svg`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(LESSON);
    await showsKey(page, "C");
    await button(page, "F6, not started").click();
    await button(page, "E♭6, not started").click();
    await showsKey(page, "Eb");
    const late = page.waitForResponse(`**${SCORES}F.keyboard.svg`);
    release();
    await (await late).finished();
    await showsKey(page, "Eb");
  });

  test("lights the keys of each block while it plays, and none in the count-in or after", async ({ page }) => {
    await page.goto(LESSON);
    await button(page, "E♭6, not started").click();
    await showsKey(page, "Eb");
    await fastest(page);
    await button(page, "1×").click();
    await record(page);
    await button(page, "Play").click();
    await expect(lit(page).first()).toBeAttached({ timeout: 15_000 });
    // In the colour the examples light their keys in.
    expect(await lit(page).first().evaluate((el) => getComputedStyle(el).fill)).toBe("rgb(160, 198, 232)");
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await expect(lit(page)).toHaveCount(0);

    const { chords } = await (await page.request.get(`${SCORES}Eb.keys.json`)).json();
    const seen: { block?: string; lit: number[] }[] = await page.evaluate(() => (window as any).chartSeen);
    const countIn = seen.filter((s) => s.block === "-1");
    expect(countIn.length).toBeGreaterThan(0);
    for (const s of countIn) expect(s.lit).toEqual([]);
    const sorted = (keys: number[]) => [...keys].sort((a, b) => a - b);
    expect(seen.filter((s) => Number(s.block) >= 0).map((s) => s.lit)).toEqual(chords.map(sorted));
  });

  test("clears the keys when the drill is stopped part-way", async ({ page }) => {
    await page.goto(LESSON);
    await showsKey(page, "C");
    await fastest(page);
    await button(page, "Play").click();
    await expect(lit(page).first()).toBeAttached({ timeout: 15_000 });
    await button(page, "Stop").click();
    await expect(lit(page)).toHaveCount(0);
    await showsKey(page, "C");
  });

  test("plays without a chart when it fails to load, and asks for it again on Play", async ({ page }) => {
    let asked = 0;
    await page.route(`**${SCORES}C.keys.json`, (route) => (++asked === 1 ? route.abort() : route.continue()));
    await page.goto(LESSON);
    await expect.poll(() => asked).toBe(1);
    await expect(chart(page)).toHaveCount(0);
    await fastest(page);
    await button(page, "Play").click();
    await showsKey(page, "C");
    await expect(lit(page).first()).toBeAttached({ timeout: 15_000 });
    expect(asked).toBe(2);
    await button(page, "Stop").click();
  });
});
