import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

// The Drills box (amypellegrini/jazzjamweb#112): under an exercise's own box, the same exercise
// in every key against a rendered piano stem and drums backing. Everything it shows comes from
// the course data, read here from the same file the site is built from.
const course = JSON.parse(
  readFileSync(
    path.join(__dirname, "../src/courses/block-chords/block-chords.11tydata.json"),
    "utf8",
  ),
);
const exercise = course.exercises[0];
const LESSON = "/courses/block-chords/building-block-chords/";
const flat = (key: string) => key.replace("b", "♭");

const box = (page: Page) => page.locator("article section.drills");

test.describe("Drills box on the lesson page", () => {
  test("leaves the Exercise box exactly as it was", async ({ request }) => {
    const html = await (await request.get(LESSON)).text();
    const exerciseBox = html.match(/<details class="exercise">[\s\S]*?<\/details>/)![0];
    // The markup of the box as it was before the Drills box existed, with only its direction
    // wording since changed to "ascending" and "descending" (amypellegrini/jazzjamweb#92), then put
    // in parentheses (amypellegrini/jazzjamweb#105).
    expect(createHash("sha1").update(exerciseBox).digest("hex")).toBe(
      "0fa432ebdaf805d1e8ed426ea1ef3f769e9c20c0",
    );
  });

  test("follows the Exercise box, in the purple palette", async ({ page }) => {
    await page.goto(LESSON);
    await expect(box(page)).toHaveCount(1);
    // With only the sign-in alert between them (tests/drills-signin.spec.ts).
    const previous = await box(page).evaluate((el) => {
      const before = el.previousElementSibling!;
      return before.matches(".signin-alert") ? before.previousElementSibling!.className : before.className;
    });
    expect(previous).toBe("exercise");
    await expect(box(page).locator(".drills-label")).toHaveText("Drills");
    await expect(box(page).getByRole("heading")).toHaveText(exercise.drill.title);
    await expect(box(page).locator(".drills-intro")).toHaveText(exercise.drill.intro);
    const colours = await box(page).evaluate((el) => {
      const style = getComputedStyle(el);
      const label = getComputedStyle(el.querySelector(".drills-label")!);
      return [style.backgroundColor, style.borderTopColor, label.backgroundColor];
    });
    // #F4F1FB on #D6CDF0, with the #4C2F96 badge.
    expect(colours).toEqual(["rgb(244, 241, 251)", "rgb(214, 205, 240)", "rgb(76, 47, 150)"]);
    // The exercise keeps its own warm tint.
    await expect(page.locator("article details.exercise")).toHaveCSS(
      "background-color",
      "rgb(253, 246, 231)",
    );
  });

  test("appears only under an exercise the course data gives a drill", async ({ page }) => {
    await page.goto("/courses/block-chords/sixth-diminished-scale/");
    await expect(page.locator("article details.exercise")).toHaveCount(1);
    await expect(page.locator(".drills")).toHaveCount(0);
  });

  test("names the drill by its score, with nothing the render endpoint has to know", async ({
    page,
  }) => {
    await page.goto(LESSON);
    const config = JSON.parse((await box(page).locator(".drills-config").textContent())!);
    expect(exercise.id).toBe("block-chords/c6-positions");
    // Contract v2 (amypellegrini/musicpracticepro#859): the endpoint renders the score the site
    // publishes, so the course data names no engine exercise.
    expect(Object.keys(exercise.drill).sort()).toEqual(["chord", "intro", "score", "title"]);
    expect(config.scores).toBe(`/assets/courses/block-chords/drills/${exercise.drill.score}/`);
    expect(config).not.toHaveProperty("exercise");
  });

  test("lists all twelve keys, C first and selected", async ({ page }) => {
    await page.goto(LESSON);
    const keys = box(page).locator(".drills-keys button");
    await expect(keys.locator(".drills-key-name")).toHaveText(course.drills.keys.map(flat));
    expect(course.drills.keys).toHaveLength(12);
    expect(course.drills.keys[0]).toBe("C");
    await expect(keys.first()).toHaveAttribute("aria-pressed", "true");
    await expect(box(page).locator('.drills-keys button[aria-pressed="true"]')).toHaveCount(1);
    // Nothing is tracked yet: every key reads as not started.
    for (const key of course.drills.keys)
      await expect(
        box(page).getByRole("button", { name: `${flat(key)}6, not started`, exact: true }),
      ).toBeVisible();
  });

  test("shows the selected key's sheet music and chord symbol", async ({ page, request }) => {
    await page.goto(LESSON);
    const score = box(page).locator(".drills-score img");
    const chord = box(page).locator(".drills-chord");
    await expect(chord).toHaveText("C6");
    await expect(score).toHaveAttribute("src", /\/drills\/c6-positions\/C\.svg$/);
    for (const key of course.drills.keys) {
      await box(page).getByRole("button", { name: `${flat(key)}6, not started` }).click();
      await expect(chord).toHaveText(`${flat(key)}6`);
      await expect(score).toHaveAttribute(
        "src",
        `/assets/courses/block-chords/drills/${exercise.drill.score}/${key}.svg`,
      );
      await expect(score).toHaveAttribute("alt", new RegExp(`${flat(key)}6`));
      // A real engraving of that key: it loads, and names the key's chord above the staff.
      await expect.poll(() => score.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      const svg = await (await request.get((await score.getAttribute("src"))!)).text();
      expect(svg).toContain('class="Harmony"');
      const blocks = await (
        await request.get(`/assets/courses/block-chords/drills/${exercise.drill.score}/${key}.cursor.json`)
      ).json();
      expect(blocks).toHaveLength(9);
      // The MusicXML that SVG was engraved from is published beside it: the render endpoint
      // fetches it from the site and renders the audio from the same file.
      const xml = await request.get(`/assets/courses/block-chords/drills/${exercise.drill.score}/${key}.musicxml`);
      expect(xml.status()).toBe(200);
      expect(await xml.text()).toContain("<score-partwise");
    }
  });

  test("offers the tempo, repeats and sound controls the course data sets", async ({ page }) => {
    await page.goto(LESSON);
    await expect(box(page).locator(".drills-tempo-value")).toHaveText(String(course.drills.tempo.start));
    const repeats = box(page).locator(".drills-repeats button");
    await expect(repeats).toHaveText(["1×", "4×", "8×"]);
    await expect(box(page).getByRole("button", { name: "Loop" })).toHaveCount(0);
    await expect(repeats.nth(1)).toHaveAttribute("aria-pressed", "true");
    for (const name of ["Piano", "Backing"])
      await expect(box(page).getByRole("button", { name, exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    await expect(box(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
  });

  test("steps the tempo by 5 bpm and keeps it within 40 to 240", async ({ page }) => {
    await page.goto(LESSON);
    expect(course.drills.tempo).toMatchObject({ min: 40, max: 240, step: 5, start: 60 });
    const value = box(page).locator(".drills-tempo-value");
    const slower = box(page).getByRole("button", { name: "Slower" });
    const faster = box(page).getByRole("button", { name: "Faster" });
    await faster.click();
    await expect(value).toHaveText("65");
    await slower.click();
    await slower.click();
    await expect(value).toHaveText("55");
    // Down to the bottom exactly, and no further.
    for (let i = 0; i < 3; i++) await slower.click();
    await expect(value).toHaveText("40");
    await expect(slower).toBeDisabled();
    await slower.click({ force: true });
    await expect(value).toHaveText("40");
    // Up to the top exactly: forty steps of five from 40.
    for (let i = 0; i < 40; i++) await faster.click();
    await expect(value).toHaveText("240");
    await expect(faster).toBeDisabled();
    await faster.click({ force: true });
    await expect(value).toHaveText("240");
  });

  test("lines the tempo's − and + up with the other transport buttons", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(LESSON);
    const rows = await box(page).locator(".drills-controls").evaluate((el) =>
      [...el.querySelectorAll("button")].map((b) => {
        const r = b.getBoundingClientRect();
        return { name: b.textContent!.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom) };
      }),
    );
    expect(rows.map((r) => r.name)).toEqual(["Play", "−", "+", "1×", "4×", "8×", "Piano", "Backing"]);
    // One row at desktop width: every button shares the Play button's top and bottom.
    for (const r of rows) {
      expect(r.top, r.name).toBe(rows[0].top);
      expect(r.bottom, r.name).toBe(rows[0].bottom);
    }
  });

  test("leaves the lesson's narration and example numbering alone", async ({ page }) => {
    await page.goto(LESSON);
    await expect(page.locator(".example-title")).toHaveText(["Example 1", "Example 2"]);
    await expect(page.locator("article .exercise-label")).toHaveText("Exercise 1");
    await expect(page.locator("#listen")).toBeVisible();
  });

  for (const width of [320, 390]) {
    test(`fits a ${width}px phone without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(LESSON);
      await expect(box(page).locator(".drills-keys button")).toHaveCount(12);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
      // Every control sits inside the box, and is big enough to hit with a thumb.
      const controls = await box(page).evaluate((el) => {
        const frame = el.getBoundingClientRect();
        // The answers to the self-assessment are not shown until a run asks for them.
        return [...el.querySelectorAll("button")].filter((b) => b.getClientRects().length).map((b) => {
          const r = b.getBoundingClientRect();
          return {
            name: b.textContent!.trim(),
            inside: r.left >= frame.left && r.right <= frame.right,
            width: r.width,
            height: r.height,
          };
        });
      });
      expect(controls.length).toBeGreaterThanOrEqual(12 + 1 + 2 + 3 + 2);
      for (const c of controls) {
        expect(c.inside, c.name).toBe(true);
        expect(c.height, c.name).toBeGreaterThanOrEqual(44);
        expect(c.width, c.name).toBeGreaterThanOrEqual(40);
      }
      // The keys wrap into rows instead of shrinking into one.
      const rows = await box(page).evaluate(
        (el) => new Set([...el.querySelectorAll(".drills-keys button")].map((b) => b.getBoundingClientRect().top)).size,
      );
      expect(rows).toBeGreaterThan(1);
    });
  }

  for (const width of [320, 375, 430]) {
    test(`spreads the transport across the box on a ${width}px phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(LESSON);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
      const layout = await box(page).locator(".drills-transport").evaluate((el) => {
        const frame = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const left = frame.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        const right =
          frame.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
        // Each row of controls: the leftmost and rightmost edge of the buttons in it.
        const rows = new Map<number, { left: number; right: number; names: string[] }>();
        for (const b of el.querySelectorAll(".drills-controls button")) {
          const r = b.getBoundingClientRect();
          const top = Math.round(r.top);
          const row = rows.get(top) ?? { left: Infinity, right: -Infinity, names: [] };
          row.left = Math.min(row.left, r.left);
          row.right = Math.max(row.right, r.right);
          row.names.push(b.textContent!.trim());
          rows.set(top, row);
        }
        const track = el.querySelector(".drills-progress-track")!.getBoundingClientRect();
        return { left, right, rows: [...rows.values()], track: track.width };
      });
      const inner = layout.right - layout.left;
      // Every row of buttons runs from one side of the transport to the other.
      for (const row of layout.rows) {
        const name = row.names.join(" ");
        expect(Math.abs(row.left - layout.left), name).toBeLessThanOrEqual(1);
        expect(Math.abs(row.right - layout.right), name).toBeLessThanOrEqual(1);
      }
      // The progress track takes most of its row, beside the status slot.
      expect(layout.track).toBeGreaterThan(inner * 0.55);
    });
  }
});
