import { test, expect, type Page, type BrowserContext, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";

// "Continue the course where you left off" (amypellegrini/jazzjamweb#140). The course records a
// lesson as read when the student uses its link to the next one (the last lesson, when it opens),
// in their account; the outline's stops only show it, and the course page's button continues at the
// first lesson not read. Every test runs against the auth harness
// (tests/support/auth-harness.mjs): the real Worker in front of a fake Supabase.
const BASE = "/courses/block-chords/";
const course = JSON.parse(
  readFileSync("src/courses/block-chords/block-chords.11tydata.json", "utf8"),
) as { lessons: { url: string; slug: string; title: string; part: number; access?: string }[] };
const lessons = course.lessons;
const last = lessons.length - 1;
const lastOfPart1 = lessons.findLastIndex((l) => l.part === 1);
const idOf = (i: number) => `block-chords/${lessons[i].slug}`;

const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;
const API = "/api/lesson-reads";

const CONTINUE = "Continue where you left off";
const START = "Start the course";
// Where it starts: the introduction (tests/block-chords-intro.spec.ts).
const INTRO = `${BASE}how-to-use-this-course/`;

let counter = 0;
const uniqueEmail = () => `course-progress-${Date.now()}-${process.pid}-${++counter}@example.com`;

// Every account here has the course, unless a test says otherwise: without it the lessons from the
// third on are teasers, which nobody reads (tests/paywall.spec.ts).
const own = (context: BrowserContext, email: string, held = ["block_chords"]) =>
  context.request.post(`${FAKE}/__control/entitlements`, { data: { email, held } });

// Signs the browser in through the Worker, with whatever cookies it sets.
async function signIn(context: BrowserContext, email = uniqueEmail(), held?: string[]) {
  // Makes the account, with the fake's own password, if there is none yet.
  await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  await own(context, email, held);
  const response = await context.request.post(`${AUTH_ORIGIN}/auth/sign-in`, {
    form: { email, password: "password" },
    maxRedirects: 0,
  });
  const lines = response.headersArray().filter(({ name }) => name.toLowerCase() === "set-cookie");
  await context.addCookies(
    lines.map(({ value: line }) => {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/)!;
      return { name, value, url: AUTH_ORIGIN, httpOnly: /; HttpOnly/i.test(line), secure: true, sameSite: "Lax" as const };
    }),
  );
}

// A session from before the Worker gave the page the student's key: its two session cookies alone.
async function signInWithoutKey(context: BrowserContext, email = uniqueEmail()) {
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await own(context, email);
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

const markRead = async (context: BrowserContext, ...indexes: number[]) => {
  for (const i of indexes) {
    const response = await context.request.post(`${AUTH_ORIGIN}${API}`, { data: { lessonId: idOf(i) } });
    expect(response.status()).toBe(201);
  }
};
const stored = async (context: BrowserContext): Promise<string[]> =>
  (await (await context.request.get(`${AUTH_ORIGIN}${API}`)).json()).lessons;

const isRead = (r: { url(): string; method(): string }) => r.url().endsWith(API) && r.method() === "GET";
const isRecord = (r: { url(): string; method(): string }) => r.url().endsWith(API) && r.method() === "POST";

// Opens a course page and waits for the answer on what has been read.
async function open(page: Page, path: string) {
  const answered = page.waitForResponse((r) => isRead(r.request()));
  await page.goto(`${AUTH_ORIGIN}${path}`);
  await answered;
}

const unavailable = (route: Route) =>
  route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });

const station = (page: Page, i: number) => page.locator("nav.course-index .track-station").nth(i);
const readStations = (page: Page) => page.locator("nav.course-index .track-station.is-completed");
const next = (page: Page) => page.locator('.lesson-nav a[rel="next"]');
const cta = (page: Page) => page.locator("a.course-start");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe("Lessons read, in the outline", () => {
  test("using the link to the next lesson marks the lesson just left as read", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[0].url);
    await expect(readStations(page)).toHaveCount(0);

    await next(page).click();

    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    await expect(station(page, 0).getByRole("img", { name: "Read" })).toBeVisible();
    // Only that one: the lesson now open is not read by being visited.
    await expect(readStations(page)).toHaveCount(1);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("the step from a part's last lesson, to the next part's cover, marks it read too", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[lastOfPart1].url);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BASE}part-2/`);
    await expect(station(page, lastOfPart1)).toHaveClass(/is-completed/);
  });

  test("leaving a lesson any other way keeps it unread", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[1].url);
    await page.locator('.lesson-nav a[rel="prev"]').click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[0].url}`);
    // The outline's own link to the lesson that comes next is not the link to the next lesson.
    await station(page, 1).locator("a").click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await open(page, BASE);
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("opening the last lesson marks it read", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[last].url);
    await expect(station(page, last)).toHaveClass(/is-completed/);
    await expect(readStations(page)).toHaveCount(1);
    expect(await stored(context)).toEqual([idOf(last)]);
  });

  test("a lesson read on one device shows as read after signing in on another", async ({ page, context, browser }) => {
    const email = uniqueEmail();
    await signIn(context, email);
    await open(page, lessons[0].url);
    await next(page).click();
    await expect(station(page, 0)).toHaveClass(/is-completed/);

    const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const phone = await other.newPage();
    await open(phone, BASE);
    await expect(readStations(phone)).toHaveCount(0);
    await signIn(other, email);
    await open(phone, BASE);
    await expect(station(phone, 0)).toHaveClass(/is-completed/);
    await expect(readStations(phone)).toHaveCount(1);
    await other.close();
  });

  test("a part's station fills once all its lessons are read", async ({ page, context }) => {
    await signIn(context);
    const part1 = page.locator("nav.course-index .course-part:not(.course-intro)").first();
    const image = () =>
      part1.locator(".course-part-title").evaluate((el) => getComputedStyle(el, "::before").backgroundImage);
    const ofPart1 = lessons.slice(0, lastOfPart1 + 1).map((_, i) => i);
    await markRead(context, ...ofPart1.slice(1));
    await open(page, BASE);
    await expect(readStations(page)).toHaveCount(lastOfPart1);
    await expect(part1).not.toHaveClass(/is-completed/);
    expect(await image()).toContain("radial-gradient");

    await markRead(context, 0);
    await open(page, BASE);
    await expect(part1).toHaveClass(/is-completed/);
    expect(await image()).toBe("none");
  });

  test("the stops are not controls: nothing marks a lesson by hand", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[0].url);
    await expect(page.locator("nav.course-index .track-stop")).toHaveCount(lessons.length);
    await expect(page.locator("nav.course-index button")).toHaveCount(0);
    await station(page, 0).locator(".track-stop").click();
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });
});

test.describe("Whose lesson it is", () => {
  // Someone else signs in to the same browser, in the tab the first student used.
  const handOver = async (context: BrowserContext) => {
    await context.clearCookies();
    await signIn(context);
  };

  test("a lesson opened in a new tab is not credited to the next student to sign in", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[0].url);
    const tab = context.waitForEvent("page");
    await next(page).click({ button: "middle" });
    await (await tab).close();
    await expect.poll(() => stored(context)).toEqual([idOf(0)]);

    await handOver(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("a lesson still waiting to be stored is not credited to the next student to sign in", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[0].url);
    await page.route(`**${API}`, unavailable);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await page.goto(`${AUTH_ORIGIN}/`);
    await page.unroute(`**${API}`);

    await handOver(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("a lesson is recorded for a student who signed in from another tab after opening it", async ({ page, context }) => {
    await open(page, lessons[0].url);
    await signIn(context);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect.poll(() => stored(context)).toEqual([idOf(0)]);
  });

  test("a lesson left after someone else signed in from another tab is theirs", async ({ page, context }) => {
    const first = uniqueEmail();
    await signIn(context, first);
    await open(page, lessons[0].url);
    await handOver(context);
    await page.route(`**${API}`, unavailable);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await page.waitForLoadState("networkidle");
    await page.unroute(`**${API}`);

    await open(page, BASE);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);

    await context.clearCookies();
    await signIn(context, first);
    expect(await stored(context)).toEqual([]);
  });

  // The first page's answer, still on its way, is about whoever was signed in when it was asked for.
  test("a late answer about nobody does not drop the lesson of a student who has signed in since", async ({
    page,
    context,
  }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    let reads = 0;
    await page.route(`**${API}`, async (route) => {
      if (isRecord(route.request())) return unavailable(route);
      if (++reads > 1) return route.continue();
      await held;
      await route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed_out"}' });
    });
    const asked = page.waitForRequest(isRead);
    await page.goto(`${AUTH_ORIGIN}${lessons[0].url}`);
    await asked;
    await signIn(context);
    const refused = page.waitForResponse((r) => isRecord(r.request()));
    const tab = context.waitForEvent("page");
    await next(page).click({ button: "middle" });
    await (await tab).close();
    await refused;
    const answered = page.waitForResponse((r) => isRead(r.request()));
    answer();
    await (await answered).finished();
    await page.waitForTimeout(200); // time for the page to act on it

    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("one student's lesson being stored does not drop the same lesson of the next", async ({ page, context }) => {
    const first = uniqueEmail();
    await signIn(context, first);
    let finish = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    let records = 0;
    await page.route(`**${API}`, async (route) => {
      if (!isRecord(route.request())) return route.continue();
      if (++records > 1) return unavailable(route);
      await held;
      await route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
    });
    await open(page, lessons[0].url);
    await page.waitForLoadState("networkidle");
    const openInTab = async () => {
      const asked = page.waitForRequest(isRecord);
      const tab = context.waitForEvent("page");
      await next(page).click({ button: "middle" });
      await (await tab).close();
      await asked;
    };
    await openInTab();
    await handOver(context);
    const failed = page.waitForResponse((r) => isRecord(r.request()) && r.status() === 503);
    await openInTab();
    await failed;
    const done = page.waitForResponse((r) => isRecord(r.request()) && r.status() === 201);
    finish();
    await (await done).finished();
    await page.waitForTimeout(200); // time for the page to act on it

    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("two students' waiting records of one lesson are kept apart", async ({ page, context }) => {
    const first = uniqueEmail();
    await signIn(context, first);
    await page.route(`**${API}`, unavailable);
    await open(page, lessons[0].url);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await handOver(context);
    await page.goto(`${AUTH_ORIGIN}${lessons[0].url}`);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await page.waitForLoadState("networkidle");
    await context.clearCookies();
    await signIn(context, first);
    await page.unroute(`**${API}`);

    await open(page, BASE);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("a session with no key for the page still records, and keeps what it can", async ({ page, context }) => {
    await signInWithoutKey(context);
    let records = 0;
    await page.route(`**${API}`, (route) =>
      isRecord(route.request()) && ++records === 1 ? unavailable(route) : route.continue(),
    );
    await open(page, lessons[0].url);
    await page.waitForLoadState("networkidle");
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    await open(page, lessons[last].url);
    await expect(station(page, last)).toHaveClass(/is-completed/);
    expect((await stored(context)).sort()).toEqual([idOf(0), idOf(last)].sort());
  });

  test("a session with no key is still known after Back restores the page twice", async ({ page, context }) => {
    await signInWithoutKey(context);
    await open(page, lessons[0].url);
    for (let i = 0; i < 2; i++) {
      const answered = page.waitForResponse((r) => isRead(r.request()));
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await (await answered).finished();
      await page.waitForTimeout(200); // time for the page to act on it
    }
    let records = 0;
    await page.route(`**${API}`, (route) =>
      isRecord(route.request()) && ++records === 1 ? unavailable(route) : route.continue(),
    );
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
  });

  test("a lesson left after signing out in another tab is not recorded, then or later", async ({ page, context }) => {
    const email = uniqueEmail();
    await signIn(context, email);
    await open(page, lessons[0].url);
    await context.clearCookies();
    const answered = page.waitForResponse((r) => isRead(r.request()));
    await next(page).click();
    expect((await answered).status()).toBe(401);

    await signIn(context, email);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });
});

test.describe("Recording never gets in the way", () => {
  test("a lost record does not hold the student back, and is stored from the next page", async ({ page, context }) => {
    await signIn(context);
    let attempts = 0;
    await page.route(`**${API}`, (route) =>
      isRecord(route.request()) && ++attempts === 1 ? route.abort("failed") : route.continue(),
    );
    await open(page, lessons[0].url);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(attempts).toBe(2);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("lessons left during an outage are stored once it is over, however long it lasted", async ({ page, context }) => {
    await signIn(context);
    await open(page, lessons[0].url);
    const { student } = await (await context.request.get(`${AUTH_ORIGIN}${API}`)).json();
    await page.route(`**${API}`, unavailable);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await page.waitForLoadState("networkidle");
    expect(await stored(context)).toEqual([]);

    await page.unroute(`**${API}`);
    await page.clock.setSystemTime(Date.now() + 60 * 60 * 1000);
    const sentAgain = page.waitForRequest(isRecord);
    await open(page, BASE);
    // Sent as that student's, so the Worker can turn it down if somebody else is signed in by then.
    expect((await sentAgain).postDataJSON()).toEqual({ lessonId: idOf(0), student });
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    await expect(cta(page)).toHaveAttribute("href", lessons[1].url);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("two lessons left while nothing can be stored are both stored afterwards", async ({ page, context }) => {
    await signIn(context);
    await page.route(`**${API}`, (route) => (isRecord(route.request()) ? unavailable(route) : route.continue()));
    await open(page, lessons[0].url);
    for (const i of [1, 2]) {
      const answered = page.waitForResponse((r) => isRead(r.request()));
      await next(page).click();
      await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[i].url}`);
      await answered;
      await page.waitForLoadState("networkidle");
    }
    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(readStations(page)).toHaveCount(2);
    expect((await stored(context)).sort()).toEqual([idOf(0), idOf(1)].sort());
  });

  test("the last lesson, opened while nothing can be stored, is stored afterwards", async ({ page, context }) => {
    await signIn(context);
    await page.route(`**${API}`, (route) => (isRecord(route.request()) ? unavailable(route) : route.continue()));
    await open(page, lessons[last].url);
    await page.waitForLoadState("networkidle");
    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(station(page, last)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(last)]);
  });

  test("the last lesson, opened in an outage, is stored afterwards", async ({ page, context }) => {
    await signIn(context);
    await page.route(`**${API}`, unavailable);
    await open(page, lessons[last].url);
    await page.waitForLoadState("networkidle");
    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(station(page, last)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(last)]);
  });

  test("the last lesson, left before any answer, is stored afterwards", async ({ page, context }) => {
    await signIn(context);
    await page.route(`**${API}`, (route) => (isRecord(route.request()) ? unavailable(route) : undefined));
    const asked = page.waitForRequest(isRead);
    await page.goto(`${AUTH_ORIGIN}${lessons[last].url}`);
    await asked;
    await page.goto(`${AUTH_ORIGIN}/`);
    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(station(page, last)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(last)]);
  });

  test("the last lesson, opened in an outage, is not credited to the next student to sign in", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await page.route(`**${API}`, unavailable);
    await open(page, lessons[last].url);
    await page.waitForLoadState("networkidle");
    await page.goto(`${AUTH_ORIGIN}/`);
    await page.unroute(`**${API}`);
    await context.clearCookies();
    await signIn(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("the last lesson is not credited to someone who signs in while its page is still asking", async ({
    page,
    context,
  }) => {
    await signIn(context);
    let ask = () => {};
    const held = new Promise<void>((resolve) => (ask = resolve));
    await page.route(`**${API}`, async (route) => {
      if (isRecord(route.request())) return unavailable(route);
      await held;
      // Asked again with the cookies of whoever is signed in by now.
      await route.fulfill({ response: await context.request.get(`${AUTH_ORIGIN}${API}`) });
    });
    const asked = page.waitForRequest(isRead);
    await page.goto(`${AUTH_ORIGIN}${lessons[last].url}`);
    await asked;
    await context.clearCookies();
    await signIn(context);
    const answered = page.waitForResponse((r) => isRead(r.request()));
    ask();
    await (await answered).finished();
    await page.waitForTimeout(200); // time for the page to act on it
    await page.unroute(`**${API}`);

    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("a browser that blocks storage still records the lesson", async ({ page, context }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw new Error("blocked");
        },
      });
    });
    await signIn(context);
    await open(page, lessons[0].url);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect.poll(() => stored(context)).toEqual([idOf(0)]);
  });

  test("a record that never gets an answer does not hold the student back", async ({ page, context }) => {
    await signIn(context);
    await page.route(`**${API}`, (route) => (isRecord(route.request()) ? undefined : route.continue()));
    await open(page, lessons[0].url);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(page.locator("article h1")).toHaveText(lessons[1].title);
  });

  test("what is known to be read shows without waiting for a slow record", async ({ page, context }) => {
    await signIn(context);
    await markRead(context, 1);
    await page.route(`**${API}`, (route) => (isRecord(route.request()) ? undefined : route.continue()));
    await open(page, lessons[2].url);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[3].url}`);
    await expect(station(page, 1)).toHaveClass(/is-completed/);

    await open(page, lessons[last].url);
    await expect(station(page, 1)).toHaveClass(/is-completed/);
  });

  for (const status of [503, 404]) {
    test(`with ${status} answers, the lessons still lead on and the original button stays`, async ({ page, context }) => {
      await signIn(context);
      await markRead(context, 0);
      await page.route(`**${API}`, (route) =>
        route.fulfill({ status, contentType: "application/json", body: '{"error":"unavailable"}' }),
      );
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      await open(page, lessons[1].url);
      await next(page).click();
      await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[2].url}`);
      await expect(page.locator("article h1")).toHaveText(lessons[2].title);
      await open(page, BASE);
      await expect(cta(page)).toHaveText(START);
      await expect(cta(page)).toHaveAttribute("href", INTRO);
      await expect(readStations(page)).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
});

// The student clicks before the page has heard who is signed in, on the first page of the tab.
test.describe("Moving on before the first answer on what has been read", () => {
  // Opens the first lesson with its answer held back for good, and clicks next. The record that
  // sends is given to `onRecord`; later requests go through, unless `then` handles them.
  async function moveOnAtOnce(
    page: Page,
    onRecord: (route: Route) => unknown,
    then: (route: Route) => unknown = (route) => route.continue(),
  ) {
    let reads = 0;
    let records = 0;
    await page.route(`**${API}`, (route) => {
      if (isRecord(route.request())) return ++records === 1 ? onRecord(route) : then(route);
      return ++reads === 1 ? undefined : then(route);
    });
    const asked = page.waitForRequest(isRead);
    await page.goto(`${AUTH_ORIGIN}${lessons[0].url}`);
    await asked;
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
  }
  const waitingInTab = (page: Page) => page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));

  const troubles: [string, (route: Route) => unknown][] = [
    ["is slow", () => undefined],
    ["fails once", unavailable],
  ];
  for (const [trouble, onRecord] of troubles) {
    test(`the lesson just left shows as read, and is stored, when its record ${trouble}`, async ({ page, context }) => {
      await signIn(context);
      await moveOnAtOnce(page, onRecord);
      await expect(station(page, 0)).toHaveClass(/is-completed/);
      await expect(readStations(page)).toHaveCount(1);
      expect(await stored(context)).toEqual([idOf(0)]);
    });
  }

  test("lessons left during an outage, before anyone could be known, are stored once it is over", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await moveOnAtOnce(page, unavailable, unavailable);
    await page.waitForLoadState("networkidle");
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[2].url}`);
    await page.waitForLoadState("networkidle");
    expect(await stored(context)).toEqual([]);

    await page.unroute(`**${API}`);
    await open(page, BASE);
    await expect(readStations(page)).toHaveCount(2);
    expect((await stored(context)).sort()).toEqual([idOf(0), idOf(1)].sort());
  });

  test("the lesson is not credited to the next student to sign in", async ({ page, context }) => {
    await signIn(context);
    await moveOnAtOnce(page, unavailable, unavailable);
    await page.waitForLoadState("networkidle");
    expect(await waitingInTab(page)).toContain(idOf(0));
    await page.goto(`${AUTH_ORIGIN}/`);
    await page.unroute(`**${API}`);

    await context.clearCookies();
    await signIn(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
    expect(await waitingInTab(page)).not.toContain(idOf(0));
  });

  test("the lesson is not credited to the next student, even with the computer's clock set back", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await moveOnAtOnce(page, unavailable, unavailable);
    const left = await page.evaluate(() => Date.now());
    await page.waitForLoadState("networkidle");
    await page.goto(`${AUTH_ORIGIN}/`);
    await page.unroute(`**${API}`);

    await context.clearCookies();
    await signIn(context);
    await page.waitForTimeout(500);
    await page.clock.setFixedTime(left + 1); // as if no time had gone by since the lesson was left
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("a lesson left just after signing in is stored, however slow the next answer", async ({ page, context }) => {
    await signIn(context);
    await moveOnAtOnce(page, unavailable, async (route) => {
      if (isRecord(route.request())) return route.continue();
      const response = await route.fetch();
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.fulfill({ response });
    });
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("leaving a lesson again does not lose the one already waiting, even after signing in again", async ({
    page,
    context,
  }) => {
    const email = uniqueEmail();
    await signIn(context, email);
    await open(page, lessons[0].url);
    await page.route(`**${API}`, unavailable);
    for (const again of [false, true]) {
      if (again) await page.goto(`${AUTH_ORIGIN}${lessons[0].url}`);
      await next(page).click();
      await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
      await page.waitForLoadState("networkidle");
    }
    await page.goto(`${AUTH_ORIGIN}/`);
    await context.clearCookies();
    await signIn(context, email);
    await page.unroute(`**${API}`);

    await open(page, BASE);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  // Playwright's browser keeps no page for Back, so the event that brings one back is sent by hand.
  test("a lesson the browser kept from before signing in is stored when left at once", async ({ page, context }) => {
    await open(page, lessons[0].url);
    await page.waitForLoadState("networkidle");
    await signIn(context);
    let records = 0;
    let reads = 0;
    await page.route(`**${API}`, (route) => {
      if (isRecord(route.request())) return ++records === 1 ? unavailable(route) : route.continue();
      return ++reads === 1 ? undefined : route.continue();
    });
    const asked = page.waitForRequest(isRead);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await asked;
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(0)]);
  });

  test("a signed-out visitor leaves nothing behind", async ({ page, context }) => {
    const answered = page.waitForResponse((r) => isRead(r.request()));
    await moveOnAtOnce(page, (route) => route.continue());
    expect((await answered).status()).toBe(401);
    await page.waitForLoadState("networkidle");
    expect(await waitingInTab(page)).not.toContain("block-chords");

    await signIn(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });
});

// On a slow connection the link is there well before the script that records the lesson.
test.describe("Moving on before the course's script has run", () => {
  // Holds the script back on the first page only, for good or until `release` is called.
  async function holdScript(page: Page) {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = 0;
    await page.route("**/course-progress.mjs", async (route) => {
      if (++asked === 1) await held;
      await route.continue().catch(() => {}); // the page may be gone
    });
    return release;
  }
  const openAtOnce = (page: Page, i: number) =>
    page.goto(`${AUTH_ORIGIN}${lessons[i].url}`, { waitUntil: "commit" });
  const inTab = (page: Page) => page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));

  for (const [how, leave] of [
    ["clicked", (page: Page) => next(page).click()],
    ["used from the keyboard", (page: Page) => next(page).press("Enter")],
  ] as [string, (page: Page) => Promise<void>][]) {
    test(`the lesson just left shows as read when the link is ${how}, even if its record fails`, async ({
      page,
      context,
    }) => {
      await signIn(context);
      await holdScript(page);
      let records = 0;
      await page.route(`**${API}`, (route) =>
        isRecord(route.request()) && ++records === 1 ? unavailable(route) : route.continue(),
      );
      await openAtOnce(page, 0);
      await leave(page);
      await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
      await expect(station(page, 0)).toHaveClass(/is-completed/);
      await expect(readStations(page)).toHaveCount(1);
      expect(await stored(context)).toEqual([idOf(0)]);
    });
  }

  for (const [how, options] of [
    ["the middle button", { button: "middle" }],
    ["Ctrl or Cmd", { modifiers: ["ControlOrMeta"] }],
  ] as [string, Parameters<ReturnType<typeof next>["click"]>[0]][]) {
    test(`a lesson opened in a new tab with ${how} is stored, and shows once the script runs`, async ({
      page,
      context,
    }) => {
      await signIn(context);
      const release = await holdScript(page);
      await openAtOnce(page, 0);
      const tab = context.waitForEvent("page");
      await next(page).click(options);
      await (await tab).close();
      await expect.poll(() => stored(context)).toEqual([idOf(0)]);
      release();
      await expect(station(page, 0)).toHaveClass(/is-completed/);
    });
  }

  test("the lesson is recorded where the browser blocks storage", async ({ page, context }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", {
        get() {
          throw new Error("blocked");
        },
      });
    });
    await signIn(context);
    await holdScript(page);
    await openAtOnce(page, 0);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect.poll(() => stored(context)).toEqual([idOf(0)]);
  });

  test("the last lesson, left at once, is stored from the next course page", async ({ page, context }) => {
    await signIn(context);
    await holdScript(page);
    await openAtOnce(page, last);
    await expect(page.locator(".lesson-nav")).toBeVisible();
    await page.goto(`${AUTH_ORIGIN}${BASE}`);
    await expect(station(page, last)).toHaveClass(/is-completed/);
    expect(await stored(context)).toEqual([idOf(last)]);
  });

  test("the lesson is not credited to the next student to sign in", async ({ page, context }) => {
    await signIn(context);
    await holdScript(page);
    await page.route(`**${API}`, unavailable);
    await openAtOnce(page, 0);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await page.waitForLoadState("networkidle");
    expect(await inTab(page)).toContain(idOf(0));
    await page.goto(`${AUTH_ORIGIN}/`);
    await page.unroute(`**${API}`);
    await context.clearCookies();
    await signIn(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  test("a signed-out visitor keeps nothing, on any lesson", async ({ page }) => {
    for (const i of [0, last]) {
      await page.unroute("**/course-progress.mjs");
      await holdScript(page);
      await openAtOnce(page, i);
      await expect(page.locator(".lesson-nav")).toBeVisible();
      if (i !== last) await next(page).click({ button: "middle" });
      expect(await inTab(page)).not.toContain("block-chords");
    }
  });

  test("once the script has run, one click is one record", async ({ page, context }) => {
    await signIn(context);
    let records = 0;
    page.on("request", (request) => isRecord(request) && records++);
    await open(page, lessons[0].url);
    await page.waitForLoadState("networkidle");
    const tab = context.waitForEvent("page");
    await next(page).click({ button: "middle" });
    await (await tab).close();
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    expect(records).toBe(1);
  });
});

// A lesson that needs a login is only its opening to anyone the Worker cannot confirm is signed in
// (#198), and still links on to the next one. Nobody has read the lesson from there.
test.describe("A lesson shown only as its teaser", () => {
  const gated = course.lessons.findIndex((lesson) => lesson.access === "login");
  const prompt = (page: Page) => page.locator(".login-prompt");
  // What the Worker answers someone who is signed out: asked for without the browser's cookies.
  const teaser = async () => (await fetch(`${AUTH_ORIGIN}${lessons[gated].url}`)).text();
  const holdScript = (page: Page) =>
    page.route("**/course-progress.mjs", (route) =>
      route.request().frame().url().endsWith(lessons[gated].url) ? undefined : route.continue(),
    );

  // Everything the browser sent or kept about a lesson from here on.
  function watchRecords(page: Page) {
    const sent: string[] = [];
    page.context().on("request", (request) => {
      if (isRecord(request)) sent.push(request.postDataJSON().lessonId);
    });
    return async (lesson: number) => {
      expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain(idOf(lesson));
      expect(sent).not.toContain(idOf(lesson));
    };
  }

  const newTab = (options: Parameters<ReturnType<typeof next>["click"]>[0]) => async (page: Page) => {
    const tab = page.context().waitForEvent("page");
    await next(page).click(options);
    const opened = await tab;
    await expect(opened).toHaveURL(`${AUTH_ORIGIN}${lessons[gated + 1].url}`);
    await opened.close();
  };
  const sameTab = (use: (page: Page) => Promise<void>) => async (page: Page) => {
    await use(page);
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[gated + 1].url}`);
  };
  const ways: [string, (page: Page) => Promise<void>][] = [
    ["a click", sameTab((page) => next(page).click())],
    ["the keyboard", sameTab((page) => next(page).press("Enter"))],
    ["the middle button", newTab({ button: "middle" })],
    ["Ctrl or Cmd", newTab({ modifiers: ["ControlOrMeta"] })],
  ];
  for (const early of [false, true])
    for (const [way, use] of ways)
      test(`in an outage, moving on with ${way}${early ? " before the script has run" : ""} leaves it unread`, async ({
        page,
        context,
      }) => {
        await signIn(context);
        await markRead(context, ...lessons.slice(0, gated).map((_, i) => i));
        const body = await teaser();
        await page.route(`**${lessons[gated].url}`, (route) =>
          route.fulfill({ status: 503, contentType: "text/html; charset=utf-8", body }),
        );
        if (early) await holdScript(page);
        const nothingRecorded = watchRecords(page);
        if (early) await page.goto(`${AUTH_ORIGIN}${lessons[gated].url}`, { waitUntil: "commit" });
        else await open(page, lessons[gated].url);
        await expect(prompt(page)).toBeVisible();
        await use(page);

        await nothingRecorded(gated);
        await page.goto(`${AUTH_ORIGIN}${BASE}`);
        await expect(cta(page)).toHaveText(CONTINUE);
        await expect(cta(page)).toHaveAttribute("href", lessons[gated].url);
        await page.waitForLoadState("networkidle");
        await nothingRecorded(gated);
        expect(await stored(context)).not.toContain(idOf(gated));
      });

  test("opened signed out, then signed in from another tab, it stays unread", async ({ page, context }) => {
    await open(page, lessons[gated].url);
    await expect(prompt(page)).toBeVisible();
    await signIn(context);
    const nothingRecorded = watchRecords(page);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[gated + 1].url}`);
    await page.waitForLoadState("networkidle");
    await nothingRecorded(gated);
    await expect(readStations(page)).toHaveCount(0);
    expect(await stored(context)).toEqual([]);
  });

  for (const early of [false, true])
    test(`the whole lesson is still marked when left${early ? " before the script has run" : ""}`, async ({
      page,
      context,
    }) => {
      await signIn(context);
      if (early) await holdScript(page);
      await page.goto(`${AUTH_ORIGIN}${lessons[gated].url}`, { waitUntil: early ? "commit" : "load" });
      await expect(page.locator("article section.drills")).toBeAttached();
      await expect(prompt(page)).toHaveCount(0);
      await next(page).click();
      await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[gated + 1].url}`);
      await expect(station(page, gated)).toHaveClass(/is-completed/);
      expect(await stored(context)).toEqual([idOf(gated)]);
    });

  test("without the course, moving on from a paid lesson leaves it unread", async ({ page, context }) => {
    await signIn(context, undefined, []);
    await markRead(context, 0, 1);
    const nothingRecorded = watchRecords(page);
    await open(page, lessons[2].url);
    await expect(page.locator(".buy-prompt")).toBeVisible();
    await expect(readStations(page)).toHaveCount(2);
    await next(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[3].url}`);
    await page.waitForLoadState("networkidle");
    await nothingRecorded(2);
    await open(page, BASE);
    await expect(cta(page)).toHaveAttribute("href", lessons[2].url);
    expect(await stored(context)).toEqual([idOf(0), idOf(1)]);
  });

  test("without the course, the last lesson is not read by opening it", async ({ page, context }) => {
    await signIn(context, undefined, []);
    const nothingRecorded = watchRecords(page);
    await open(page, lessons[last].url);
    await expect(page.locator(".buy-prompt")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await nothingRecorded(last);
    expect(await stored(context)).toEqual([]);
  });
});

test.describe("Continue where you left off", () => {
  test("opens the first lesson not yet read, even with later ones read", async ({ page, context }) => {
    await signIn(context);
    await markRead(context, 0, 1, 3);
    await open(page, BASE);
    await expect(cta(page)).toHaveText(CONTINUE);
    await cta(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[2].url}`);
    await expect(page.locator("article h1")).toHaveText(lessons[2].title);
  });

  test("follows the student back to the course page with the browser's Back button", async ({ page, context }) => {
    await signIn(context);
    await markRead(context, 0);
    await open(page, BASE);
    await cta(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
    await expect(station(page, 0)).toHaveClass(/is-completed/);
    await next(page).click();
    await expect(station(page, 1)).toHaveClass(/is-completed/);
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${BASE}`);
    await expect(cta(page)).toHaveAttribute("href", lessons[2].url);
  });

  // Playwright's browser keeps no page for Back, so the event that brings one back is sent by hand.
  test("is brought up to date when the browser restores the course page it kept", async ({ page, context }) => {
    await signIn(context);
    await markRead(context, 0);
    await open(page, BASE);
    await expect(cta(page)).toHaveAttribute("href", lessons[1].url);
    await markRead(context, 1);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(cta(page)).toHaveAttribute("href", lessons[2].url);
  });

  test("keeps the progress shown when it cannot be brought up to date, and clears it once signed out", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await markRead(context, 0);
    await open(page, BASE);
    await expect(cta(page)).toHaveText(CONTINUE);
    const restore = async () => {
      const answered = page.waitForResponse((r) => isRead(r.request()));
      await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
      await (await answered).finished();
      await page.waitForTimeout(200); // time for the page to act on it
    };

    await page.route(`**${API}`, unavailable);
    await restore();
    await expect(cta(page)).toHaveText(CONTINUE);
    await expect(cta(page)).toHaveAttribute("href", lessons[1].url);
    await expect(readStations(page)).toHaveCount(1);

    await page.unroute(`**${API}`);
    await context.clearCookies();
    await restore();
    await expect(cta(page)).toHaveText(START);
    await expect(readStations(page)).toHaveCount(0);
  });

  test("with no lesson read yet there is nothing to continue: the original button starts the course", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await open(page, BASE);
    await page.waitForLoadState("networkidle");
    await expect(cta(page)).toHaveText(START);
    await expect(cta(page)).toHaveAttribute("href", INTRO);
  });

  test("once the last lesson is opened with all the others read, the original button is back", async ({
    page,
    context,
  }) => {
    await signIn(context);
    await markRead(context, ...lessons.slice(0, last).map((_, i) => i));
    await open(page, BASE);
    await expect(cta(page)).toHaveText(CONTINUE);
    await cta(page).click();
    await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[last].url}`);
    await expect(station(page, last)).toHaveClass(/is-completed/);

    await open(page, BASE);
    await expect(readStations(page)).toHaveCount(lessons.length);
    await expect(cta(page)).toHaveText(START);
    await expect(cta(page)).toHaveAttribute("href", INTRO);
  });

  test("keeps the button inside a phone's width", async ({ page, context }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(context, "p@example.com"); // short: the header prints the address in full
    await markRead(context, 0);
    await open(page, BASE);
    await expect(cta(page)).toHaveText(CONTINUE);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test("a signed-out visitor sees the original button, and nothing they open is recorded", async ({ page, context }) => {
  await open(page, lessons[0].url);
  await next(page).click();
  await expect(page).toHaveURL(`${AUTH_ORIGIN}${lessons[1].url}`);
  // The last lesson, read when it opens, is only a teaser to them.
  await open(page, lessons[last].url);
  await open(page, BASE);
  await page.waitForLoadState("networkidle");
  await expect(cta(page)).toHaveText(START);
  await expect(cta(page)).toHaveAttribute("href", INTRO);
  await expect(readStations(page)).toHaveCount(0);

  // Nor does signing in afterwards bring any of it into the account.
  await signIn(context);
  await open(page, lessons[1].url);
  await page.waitForLoadState("networkidle");
  await expect(readStations(page)).toHaveCount(0);
  expect(await stored(context)).toEqual([]);
});
