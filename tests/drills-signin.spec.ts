import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { openWholeLessons } from "./support/whole-lessons";
import { deliberately } from "./support/deliberately";

// "Log in to save your progress" before the Drills box (amypellegrini/jazzjamweb#139). A signed-out
// student is invited to sign in, in a red "Alert" box laid out like a lesson note, between Exercise 1
// and its Drills (owner's desk check, 18-12-2026), and comes back to the lesson they left; the drills
// still play without it. Every test runs against the auth harness (tests/support/auth-harness.mjs): the real
// Worker in front of a fake Supabase. The site plays the stand-in render.
const LESSON = "/courses/block-chords/building-block-chords/";
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const CTA = "Log in to save your progress";
const ALMOST = "Almost, I had a few mistakes (I need more reps)";

const box = (page: Page) => page.locator("article section.drills");
const alert = (page: Page) => page.locator("article .signin-alert");
const cta = (page: Page) => alert(page).getByRole("link", { name: CTA, exact: true });
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const key = (page: Page, name: string) => box(page).locator(`.drills-keys button[data-key="${name}"]`);

let counter = 0;
const uniqueEmail = () => `drills-signin-${Date.now()}-${++counter}@example.com`;

async function open(page: Page, path = LESSON) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.goto(path);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
}

// Signs the browser in the way a finished sign-in leaves it: the Worker's two cookies.
async function seedSession(context: BrowserContext, email: string) {
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

test.describe("Log in to save your progress", () => {
  test.describe.configure({ timeout: 60_000 });
  // The invitation shows only on the Worker's signed_out answer, so every test runs behind it.
  test.use({ baseURL: AUTH_ORIGIN });

  test("invites a signed-out student to sign in, and back to this lesson afterwards", async ({ page }) => {
    await open(page);
    await expect(cta(page)).toBeVisible();
    await expect(cta(page)).toHaveAttribute("href", `/account/sign-in/?next=${encodeURIComponent(LESSON)}`);
  });

  test("puts the invitation in its own box, after Exercise 1 and before the Drills", async ({ page }) => {
    await open(page);
    await expect(alert(page)).toHaveCount(1);
    await expect(box(page).getByRole("link", { name: CTA })).toHaveCount(0);
    const around = await alert(page).evaluate((el) => ({
      before: el.previousElementSibling?.matches("details.exercise") ?? false,
      label: el.previousElementSibling?.querySelector(".exercise-label")?.textContent,
      after: el.nextElementSibling?.matches("section.drills") ?? false,
    }));
    expect(around).toEqual({ before: true, label: "Exercise 1", after: true });
  });

  test("lays the box out like a lesson note, titled Alert, in red", async ({ page }) => {
    await open(page);
    await expect(alert(page)).toHaveClass(/\bnote\b/);
    await expect(alert(page).locator(".note-alert-title")).toHaveText("Alert");
    await expect(alert(page).locator(".note-alert-title")).toBeVisible();
    const look = await alert(page).evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        border: style.borderLeftColor,
        background: style.backgroundColor,
        title: getComputedStyle(el.querySelector(".note-alert-title")!).color,
        label: getComputedStyle(el, "::before").content,
      };
    });
    expect(look).toEqual({
      border: "rgb(200, 30, 30)",
      background: "rgb(253, 240, 240)",
      title: "rgb(163, 22, 22)",
      label: "none", // its own title, not the notes' "Note"
    });
  });

  test("explains why to log in, then offers a blue link with a chevron in the UI font", async ({ page }) => {
    await open(page);
    // Owner's wording, verbatim (desk check feedback, 18-12-2026).
    await expect(alert(page).locator("p").first()).toHaveText(
      "To save your progress on the drills below you need to be logged in.",
    );
    const explanationFirst = await alert(page).evaluate((el) => {
      const explanation = [...el.querySelectorAll("p")].find((p) => !p.querySelector("a"))!;
      const link = el.querySelector("a")!;
      return !!(explanation.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(explanationFirst).toBe(true);

    // The chevron is decoration: the link is still named by its words alone.
    await expect(cta(page)).toHaveCount(1);
    const chevron = cta(page).locator("svg.note-alert-chevron");
    await expect(chevron).toHaveCount(1);
    await expect(chevron).toHaveAttribute("aria-hidden", "true");
    await expect(chevron).toBeVisible();

    const look = await cta(page).evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.color, font: style.fontFamily };
    });
    // The lesson page's link blue, not the alert's red title.
    expect(look.color).toBe("rgb(37, 99, 235)");
    expect(look.font).toMatch(/system-ui/);
    expect(look.font).not.toMatch(/Accidentals|Georgia/);

    await cta(page).hover();
    expect(await cta(page).evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("underline");
    await page.mouse.move(0, 0);
    await cta(page).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect(await cta(page).evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  });

  test("leaves the lesson notes as they were, and keeps the box out of the narration", async ({ page }) => {
    // A lesson with notes of its own.
    await openWholeLessons(page);
    await page.goto("/courses/block-chords/diminished-passing-tones/");
    const note = page.locator("article aside.note").first();
    await expect(note).toBeVisible();
    expect(await note.evaluate((el) => getComputedStyle(el, "::before").content)).toBe('"Note"');
    expect(await note.evaluate((el) => getComputedStyle(el).borderLeftColor)).toBe("rgb(74, 144, 196)");

    await open(page);
    // Narration (scripts/narration/narrate.py and the read-along) reads article > h1/h2/h3/p/aside.
    const narrated = await page.evaluate(() =>
      [...document.querySelectorAll("article > :is(h1, h2, h3, p, aside)")].some((el) =>
        el.matches(".signin-alert"),
      ),
    );
    expect(narrated).toBe(false);
  });

  test("is hidden in the page as served, so a signed-in student never sees it flash", async ({ request }) => {
    const html = await (await request.get(LESSON)).text();
    expect(html).toMatch(/<div class="note note-alert signin-alert"[^>]*\shidden[\s>]/);
  });

  for (const width of [320, 375, 390]) {
    test(`shows the invitation on a ${width}px phone, without sideways scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await open(page);
      await expect(cta(page)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow).toBe(false);
      const frame = (await alert(page).boundingBox())!;
      const link = (await cta(page).boundingBox())!;
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.x + frame.width).toBeLessThanOrEqual(width);
      expect(link.x).toBeGreaterThanOrEqual(frame.x);
      expect(link.x + link.width).toBeLessThanOrEqual(frame.x + frame.width);
      // Big enough to hit with a thumb.
      expect(link.height).toBeGreaterThanOrEqual(44);
    });
  }

  test.describe("with the Worker", () => {

    test("a signed-out student still plays the drills, with the invitation in view", async ({ page }) => {
      await open(page);
      await expect(cta(page)).toBeVisible();
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
      await button(page, "Stop").click();
      await expect(box(page)).toHaveAttribute("data-state", "idle");
    });

    // Only the Worker's signed_out answer says the student is signed out (worker/practice.mjs).
    // An outage, any other answer, or no answer at all says nothing about who they are.
    for (const [what, answer] of [
      ["storage is unavailable (503)", { status: 503, json: { error: "unavailable" } }],
      ["the API is not there (404)", { status: 404, body: "Not found" }],
      ["the answer is not JSON", { status: 401, body: "<html>oops</html>" }],
    ] as const) {
      test(`keeps the invitation hidden when ${what}`, async ({ page }) => {
        await page.route("**/api/practice-sessions", (route) => route.fulfill(answer));
        await open(page);
        await page.waitForLoadState("networkidle");
        await expect(alert(page)).toBeHidden();
      });
    }

    test("keeps the invitation hidden when the request fails on the network", async ({ page }) => {
      await page.route("**/api/practice-sessions", (route) => route.abort("failed"));
      await open(page);
      await page.waitForLoadState("networkidle");
      await expect(alert(page)).toBeHidden();
    });

    test("shows the invitation on the Worker's signed_out answer", async ({ page }) => {
      const answer = await page.request.get(`${AUTH_ORIGIN}/api/practice-sessions`);
      expect(answer.status()).toBe(401);
      expect(await answer.json()).toEqual({ error: "signed_out" });
      await open(page);
      await expect(cta(page)).toBeVisible();
    });

    test("a signed-in student is not invited", async ({ page, context }) => {
      await seedSession(context, uniqueEmail());
      await open(page);
      // Their stored progress has been asked for and answered, so the box knows who they are.
      await expect(key(page, "C")).toHaveAttribute("aria-label", "C6, not started");
      await page.waitForLoadState("networkidle");
      await expect(cta(page)).toBeHidden();
    });

    test("following the invitation signs the student in, back on the lesson, where a drilled key is saved", async ({
      page,
    }) => {
      const email = uniqueEmail();
      await page.request.post(`${FAKE}/__control/users`, { data: { email, password: "correct horse battery" } });
      await open(page);
      await cta(page).click();
      await expect(page).toHaveURL(/\/account\/sign-in\//);
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill("correct horse battery");
      await page.getByRole("button", { name: "Sign in" }).click();

      await expect(page).toHaveURL(`${AUTH_ORIGIN}${LESSON}`);
      await expect(box(page)).toHaveAttribute("data-state", "idle");
      await page.waitForLoadState("networkidle");
      await expect(cta(page)).toBeHidden();

      // Four repeats at 240 bpm in E, answered, then the page again.
      await key(page, "E").click();
      while (await button(page, "Faster").isEnabled()) await button(page, "Faster").click();
      await button(page, "4×").click();
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
      const stored = page.waitForResponse(
        (response) => response.url().endsWith("/api/practice-sessions") && response.request().method() === "POST",
      );
      await deliberately(page);
      await box(page).getByRole("button", { name: ALMOST, exact: true }).click();
      expect((await stored).status()).toBe(201);

      await page.reload();
      await expect(key(page, "E")).toHaveAttribute("aria-label", "E6, in progress at 240 bpm");
      await expect(cta(page)).toBeHidden();
    });
  });
});
