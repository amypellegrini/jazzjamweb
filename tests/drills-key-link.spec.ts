import { test, expect, type Page } from "@playwright/test";
import { openWholeLessons } from "./support/whole-lessons";

// A link to one key of one drill (amypellegrini/jazzjamweb#117): ?key=<key>#drill-<score> opens the
// lesson at that drill with the key selected. The dashboard's keys link this way.
const LESSON = "/courses/block-chords/minor-seventh-block-chords/"; // opens on D without a link
const DRILL = "drill-m7-positions";

// The link is for a student who can read the lesson.
test.beforeEach(({ page }) => openWholeLessons(page));

const box = (page: Page) => page.locator("article section.drills");
const pressed = (page: Page) => box(page).locator('.drills-keys button[aria-pressed="true"]');

async function open(page: Page, path: string) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.goto(path);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
}

for (const width of [1280, 375]) {
  test(`opens the drill in view with the linked key selected, ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, `${LESSON}?key=Gb#${DRILL}`);
    await expect(pressed(page)).toHaveCount(1);
    await expect(pressed(page)).toHaveAttribute("data-key", "Gb");
    // The chord and the score are the linked key's, not only its button.
    await expect(box(page).locator(".drills-chord")).toHaveText("F♯m7");
    const score = box(page).locator(".drills-score img");
    await expect(score).toHaveAttribute("src", /\/m7-positions\/Gb\.svg$/);
    await expect(score).toHaveAttribute("alt", "Sheet music for the F♯m7 drill");
    await expect(box(page).locator(".drills-keys")).toBeInViewport();
    await expect(box(page).locator(".drills-title")).toBeInViewport();
  });
}

test("plays the linked key", async ({ page }) => {
  await open(page, `${LESSON}?key=Eb#${DRILL}`);
  await box(page).getByRole("button", { name: "Play", exact: true }).click();
  await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
  expect(await box(page).evaluate((el: any) => el.drills.request().score)).toMatch(/\/m7-positions\/Eb\.musicxml$/);
});

for (const [what, link] of [
  ["a key that is not one of the twelve", `?key=H#${DRILL}`],
  ["a link to another drill", "?key=Gb#drill-another"],
  ["a link to the drill alone", `#${DRILL}`],
]) {
  test(`opens on the exercise's own key with ${what}`, async ({ page }) => {
    await open(page, `${LESSON}${link}`);
    await expect(pressed(page)).toHaveAttribute("data-key", "D");
    await expect(box(page).locator(".drills-chord")).toHaveText("Dm7");
  });
}
