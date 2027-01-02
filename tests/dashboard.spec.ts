import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

// The Practice Grid (amypellegrini/jazzjamweb#117), the first version of /dashboard: every drill of
// the course, split into started (its keys row, as the drill shows it, each key a link to the drill
// in that key) and not started (its name, linked to the drill). It runs against the auth harness
// (tests/support/auth-harness.mjs): the real Worker in front of a fake Supabase.
const course = JSON.parse(
  readFileSync(path.join(__dirname, "../src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);
const TOTAL = course.exercises.length;
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;

const C6 = {
  id: "block-chords/c6-positions",
  title: "Block chords scale in all keys",
  drill: "/courses/block-chords/building-block-chords/",
  anchor: "#drill-c6-positions",
};
const M7 = {
  id: "block-chords/m7-positions",
  title: "Building the minor 7th block chords in all keys",
  drill: "/courses/block-chords/minor-seventh-block-chords/",
  anchor: "#drill-m7-positions",
};

test.use({ baseURL: AUTH_ORIGIN });
test.beforeEach(({ page }) => page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" })));

let counter = 0;
const uniqueEmail = () => `dashboard-${Date.now()}-${++counter}@example.com`;

// Signs the browser in the way a finished sign-in leaves it: the Worker's two cookies. The account
// has the course, so its drills open.
async function seedSession(context: BrowserContext, email = uniqueEmail()) {
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.request.post(`${FAKE}/__control/entitlements`, { data: { email, held: ["block_chords"] } });
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

type Run = { exerciseId: string; key: string; tempoBpm: number; assessment?: string };

/** Stores runs for the signed-in student through the real API, as the Drills box does. */
async function practise(page: Page, runs: Run[]) {
  await page.goto("/account/");
  const statuses = await page.evaluate(async (runs) => {
    const statuses = [];
    for (const run of runs) {
      const response = await fetch("/api/practice-sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repeats: 4, ...run }),
      });
      statuses.push(response.status);
    }
    return statuses;
  }, runs);
  expect(statuses).toEqual(runs.map(() => 201));
}

const HISTORY: Run[] = [
  { exerciseId: C6.id, key: "C", tempoBpm: 60, assessment: "attempted" },
  { exerciseId: C6.id, key: "C", tempoBpm: 120, assessment: "done" }, // the latest answer counts
  { exerciseId: C6.id, key: "Eb", tempoBpm: 80, assessment: "progress" },
  { exerciseId: M7.id, key: "Gb", tempoBpm: 70, assessment: "attempted" },
];

const started = (page: Page) => page.getByRole("region", { name: "Started", exact: true });
const notStarted = (page: Page) => page.getByRole("region", { name: "Not started", exact: true });
const row = (page: Page, title: string) => started(page).getByRole("group", { name: title, exact: true });
const signIn = (page: Page) => page.getByRole("main").getByRole("link", { name: "Sign in", exact: true });

test.describe("Practice Grid", () => {
  test("splits the drills into started, with their keys, and not started, by name", async ({ page, context }) => {
    await seedSession(context);
    await practise(page, HISTORY);
    await page.goto("/dashboard/");
    await expect(started(page).getByRole("group")).toHaveCount(2);
    await expect(row(page, C6.title).getByRole("link")).toHaveCount(12);
    await expect(row(page, M7.title).getByRole("link")).toHaveCount(12);

    await expect(notStarted(page).getByRole("link")).toHaveCount(TOTAL - 2);
    for (const { title } of [C6, M7])
      await expect(notStarted(page).getByRole("link", { name: title, exact: true })).toHaveCount(0);
    // A drill that is not started shows no keys.
    await expect(notStarted(page).locator("[data-key]")).toHaveCount(0);
  });

  test("counts a run that was never assessed as practice", async ({ page, context }) => {
    await seedSession(context);
    await practise(page, [{ exerciseId: C6.id, key: "F", tempoBpm: 60 }]);
    await page.goto("/dashboard/");
    await expect(started(page).getByRole("group")).toHaveCount(1);
    // As in the drill, whose keys show assessments only.
    await expect(row(page, C6.title).locator('[data-key="F"]')).toHaveAttribute("aria-label", "F6, not started");
  });

  for (const width of [1280, 375]) {
    test(`shows a started drill's keys exactly as the drill does, ${width}px wide`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 });
      await seedSession(context);
      await practise(page, HISTORY);

      const look = (selector: string) =>
        page.locator(selector).evaluate((keys) =>
          [...keys.querySelectorAll<HTMLElement>("[data-key]")].map((key) => {
            const style = getComputedStyle(key);
            const text = (el: Element) => {
              const { color, fontSize, fontWeight, fontFamily, lineHeight } = getComputedStyle(el);
              return { text: el.textContent, color, fontSize, fontWeight, fontFamily, lineHeight };
            };
            return {
              key: key.dataset.key,
              label: key.getAttribute("aria-label"),
              status: key.dataset.status,
              background: style.backgroundColor,
              border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
              radius: style.borderRadius,
              underline: style.textDecorationLine,
              align: style.textAlign,
              height: Math.round(key.getBoundingClientRect().height),
              spans: [...key.children].map(text),
            };
          }),
        );

      await page.goto("/dashboard/");
      const c6 = row(page, C6.title);
      await expect(c6.locator('[data-key="C"]')).toHaveAttribute("aria-label", "C6, done at 120 bpm");
      await expect(c6.locator('[data-key="C"]')).toHaveText("C✓ 120");
      await expect(c6.locator('[data-key="Eb"]')).toHaveAttribute("aria-label", "E♭6, in progress at 80 bpm");
      await expect(c6.locator('[data-key="F"]')).toHaveAttribute("aria-label", "F6, not started");
      await expect(row(page, M7.title).locator('[data-key="Gb"]')).toHaveText("F♯↓ 70");
      const grid = {
        c6: await look('[data-exercise="block-chords/c6-positions"] .drills-keys'),
        m7: await look('[data-exercise="block-chords/m7-positions"] .drills-keys'),
      };

      await page.goto(C6.drill);
      await expect(page.locator('.drills-keys [data-key="C"]')).toHaveAttribute("data-status", "done");
      expect(grid.c6).toEqual(await look(".drills-keys"));
      await page.goto(M7.drill);
      await expect(page.locator('.drills-keys [data-key="Gb"]')).toHaveAttribute("data-status", "attempted");
      expect(grid.m7).toEqual(await look(".drills-keys"));
    });
  }

  test("a key opens its drill with that key selected", async ({ page, context }) => {
    await seedSession(context);
    await practise(page, HISTORY);
    // A practised key of one drill, and one still to practise of another.
    for (const [drill, key, chord] of [
      [M7, "Gb", "F♯m7"],
      [C6, "Ab", "A♭6"],
    ] as const) {
      await page.goto("/dashboard/");
      await row(page, drill.title).locator(`[data-key="${key}"]`).click();
      await expect(page).toHaveURL(`${AUTH_ORIGIN}${drill.drill}?key=${key}${drill.anchor}`);
      await expect(page.locator('.drills-keys [aria-pressed="true"]')).toHaveAttribute("data-key", key);
      await expect(page.locator(".drills-chord")).toHaveText(chord);
      await expect(page.locator(".drills-keys")).toBeInViewport();
    }
  });

  test("every drill name leads to its own drill in the course", async ({ page, context }) => {
    await seedSession(context);
    await page.goto("/dashboard/");
    await expect(notStarted(page).getByRole("link")).toHaveCount(TOTAL);
    const links = await notStarted(page)
      .getByRole("link")
      .evaluateAll((all) => all.map((a) => ({ name: a.textContent!.trim(), href: a.getAttribute("href")! })));
    const plain = (text: string) => text.replace(/&nbsp;|\u00a0/g, " ");
    for (const [i, { name, href }] of links.entries()) {
      const lesson = course.lessons.find((l: { slug: string }) => l.slug === course.exercises[i].lesson);
      const [url, id] = href.split("#");
      expect(url).toBe(lesson.url);
      // As the signed-in student: a lesson may be served in full only to them.
      const html = await page.evaluate(async (url) => (await fetch(url)).text(), url);
      expect(html, href).toContain(`<section class="drills" id="${id}"`);
      expect(plain(html.match(/class="drills-title"[^>]*>([^<]*)</)![1])).toBe(plain(name));
    }

    await notStarted(page).getByRole("link", { name: C6.title, exact: true }).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${C6.drill}${C6.anchor}`);
    await expect(page.locator(".drills-title")).toBeInViewport();
  });

  test("tells a student who has not practised yet that nothing is started", async ({ page, context }) => {
    await seedSession(context);
    await page.goto("/dashboard/");
    await expect(started(page)).toContainText("You haven't started any drills yet.");
    await expect(started(page).getByRole("group")).toHaveCount(0);
    await expect(started(page).getByRole("list", { name: "Key status" })).toBeHidden();
  });

  test("has no Not started section once every drill is started", async ({ page, context }) => {
    await seedSession(context);
    await practise(
      page,
      course.exercises.map(({ id }: { id: string }) => ({ exerciseId: id, key: "C", tempoBpm: 60, assessment: "done" })),
    );
    await page.goto("/dashboard/");
    await expect(started(page).getByRole("group")).toHaveCount(TOTAL);
    await expect(notStarted(page)).toBeHidden();
  });

  test("shows only the signed-in student's own practice", async ({ page, context }) => {
    await seedSession(context);
    await practise(page, HISTORY);
    await context.clearCookies();
    await seedSession(context);
    await practise(page, [{ exerciseId: M7.id, key: "D", tempoBpm: 100, assessment: "done" }]);
    await page.goto("/dashboard/");
    await expect(started(page).getByRole("group")).toHaveCount(1);
    await expect(row(page, M7.title).locator("[data-status]")).toHaveCount(1);
    await expect(row(page, M7.title).locator('[data-key="D"]')).toHaveText("D✓ 100");
  });

  test("shows a key practised since, when the student comes back with the back button", async ({ page, context }) => {
    await seedSession(context);
    await practise(page, HISTORY);
    await page.goto("/dashboard/");
    await expect(started(page).getByRole("group")).toHaveCount(2);
    // What a page restored from the back/forward cache is told.
    await page.evaluate(async (exerciseId) => {
      await fetch("/api/practice-sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ exerciseId, key: "G", tempoBpm: 90, repeats: 4, assessment: "done" }),
      });
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    }, C6.id);
    await expect(row(page, C6.title).locator('[data-key="G"]')).toHaveText("G✓ 90");
  });

  test("asks a signed-out visitor to sign in, and brings them back", async ({ page }) => {
    const email = uniqueEmail();
    await page.request.post(`${FAKE}/__control/users`, { data: { email, password: "correct horse battery" } });
    await page.goto("/dashboard/");
    await expect(signIn(page)).toBeVisible();
    await expect(started(page)).toBeHidden();
    await expect(notStarted(page)).toBeHidden();

    await signIn(page).click();
    // The sign-in page's script has put the way back into its form.
    await expect(page.locator('main form input[name="next"]')).toHaveValue("/dashboard/");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("correct horse battery");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}/dashboard/`);
    await expect(started(page)).toBeVisible();
    await expect(signIn(page)).toBeHidden();
  });

  test("says so when the practice cannot be loaded, without taking the student for signed out", async ({ page, context }) => {
    await seedSession(context);
    await page.route("**/api/practice-sessions", (route) =>
      route.fulfill({ status: 503, json: { error: "unavailable" } }),
    );
    await page.goto("/dashboard/");
    await expect(page.getByRole("alert")).toHaveText("Your practice could not be loaded. Please try again later.");
    await expect(signIn(page)).toBeHidden();
    await expect(started(page)).toBeHidden();
  });

  test("answers at /dashboard", async ({ page }) => {
    const response = await page.goto("/dashboard");
    expect(response!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
  });

  for (const width of [320, 375]) {
    test(`fits a ${width}px phone`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 844 });
      await seedSession(context);
      await practise(page, HISTORY);
      await page.goto("/dashboard/");
      await expect(started(page).getByRole("group")).toHaveCount(2);
      const spills = await page.evaluate(() =>
        [...document.querySelectorAll("header *, main *")]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((el) => el.outerHTML.slice(0, 80)),
      );
      expect(spills).toEqual([]);
    });
  }
});

test.describe("The Dashboard link in the site navigation", () => {
  const nav = (page: Page) => page.getByRole("navigation", { name: "Account" });
  const link = (page: Page) => nav(page).getByRole("link", { name: "Dashboard", exact: true });

  for (const from of ["/", "/courses/block-chords/", C6.drill, "/privacy-policy/"]) {
    test(`takes a signed-in student to it from ${from}`, async ({ page, context }) => {
      await seedSession(context);
      await page.goto(from);
      await link(page).click();
      await expect(page).toHaveURL(`${AUTH_ORIGIN}/dashboard/`);
      await expect(link(page)).toHaveAttribute("aria-current", "page");
    });

    test(`is not shown to a signed-out visitor on ${from}`, async ({ page }) => {
      await page.goto(from);
      await expect(nav(page).getByRole("link", { name: "Sign in" })).toBeVisible();
      await expect(link(page)).toBeHidden();
    });

    test(`leaves room for the rest of the header on a 320px phone on ${from}`, async ({ page, context }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await seedSession(context, `a.student.with.a.long.address.${uniqueEmail()}`);
      await page.goto(from);
      await expect(link(page)).toBeVisible();
      const boxes = await page.evaluate(() =>
        [".site-logo", ".account-dashboard", ".account-email", ".account-status button"]
          .map((selector) => document.querySelector(selector)?.getBoundingClientRect())
          .filter((box) => box !== undefined)
          .map(({ left, right, top, bottom }) => ({ left, right, top, bottom })),
      );
      for (const [i, a] of boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(0);
        expect(a.right).toBeLessThanOrEqual(320);
        expect(a.right - a.left).toBeGreaterThan(50);
        for (const b of boxes.slice(i + 1))
          expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
      }
    });
  }
});
