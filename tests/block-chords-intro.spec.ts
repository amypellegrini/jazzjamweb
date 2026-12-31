import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { deliberately } from "./support/deliberately";

// The course's introduction (amypellegrini/jazzjamweb#178): what each element of a lesson is and
// how to use it, with a score and keyboard to try. It opens the course without being one of its
// lessons, so the lessons keep their numbers, examples and exercises.
const BASE = "/courses/block-chords/";
const INTRO = `${BASE}how-to-use-this-course/`;
const TITLE = "How to use this course";
const LESSON_1 = `${BASE}building-block-chords/`;
// The real Worker in front of a fake Supabase (tests/support/auth-harness.mjs).
const AUTH_ORIGIN = `http://localhost:${process.env.PLAYWRIGHT_AUTH_PORT ?? 8788}`;
const FAKE = `${AUTH_ORIGIN}/__fake-supabase`;

const outline = (page: Page) => page.locator("nav.course-index ol.course-parts > li");
const exercise = (page: Page) => page.locator("article details.exercise");
// The page has two Drills boxes: the exercise's own, and after it a demo of the self-assessment.
const drills = (page: Page) => page.locator("article section.drills:not([data-demo])");
const demo = (page: Page) => page.locator("article section.drills[data-demo]");
const drillButton = (page: Page, name: string) => drills(page).getByRole("button", { name, exact: true });
const prompt = (page: Page, target: string) => page.locator(`.try-it button[data-try^="${target}"]`);

/** Waits until the page has stopped scrolling. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    for (let last = NaN, still = 0; still < 10; last = scrollY) {
      await new Promise(requestAnimationFrame);
      still = scrollY === last ? still + 1 : 0;
    }
  });

test.describe("Block chords course introduction", () => {
  test("is published, open to anyone, under its own heading", async ({ page }) => {
    const response = await page.goto(INTRO);
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(INTRO);
    await expect(page).toHaveTitle(`${TITLE} - Piano Block Chords - Jazz Jam Studio`);
    await expect(page.locator("article h1")).toHaveText(TITLE);
    await expect(page.locator(".course-eyebrow")).toHaveText("Piano Block Chords · Intro");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://jazzjam.app${INTRO}`,
    );
  });

  for (const [name, path, open] of [
    ["the landing page", BASE, true],
    ["the introduction", INTRO, true],
    ["a lesson", LESSON_1, false],
  ] as const) {
    test(`sits in an Intro container of its own, before Part 1, on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      const [intro, part1] = [outline(page).nth(0), outline(page).nth(1)];
      await expect(intro.locator(".course-part-title")).toHaveText("Intro");
      await expect(part1.locator(".course-part-number")).toHaveText("Part 1");
      const link = intro.locator("a");
      await expect(link).toHaveText(TITLE);
      await expect(link).toHaveAttribute("href", INTRO);
      // Not a lesson: nothing to mark as completed.
      await expect(intro.locator("button")).toHaveCount(0);
      // Its heading folds and unfolds it, as a part's does.
      await expect(link).toBeVisible({ visible: open });
      await intro.locator("summary").click();
      await expect(link).toBeVisible({ visible: !open });
      await intro.locator("summary").click();
      await expect(link).toBeVisible({ visible: open });
    });
  }

  test("draws the Intro container as it draws a part", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(INTRO);
    const look = (i: number) =>
      outline(page).nth(i).locator(".course-part-title").evaluate((el) => {
        const text = getComputedStyle(el);
        const station = getComputedStyle(el, "::before");
        return {
          x: el.getBoundingClientRect().x,
          font: text.font,
          color: text.color,
          transform: text.textTransform,
          station: [station.width, station.height, station.borderTopColor, station.backgroundImage],
        };
      });
    expect(await look(0)).toEqual(await look(1));
    // Its fold's chevron lines up with the parts'.
    const chevron = (i: number) =>
      outline(page).nth(i).locator("summary").evaluate((el) => {
        const box = el.getBoundingClientRect();
        const after = getComputedStyle(el, "::after");
        const free = after.position === "absolute" ? parseFloat(after.right) : (box.width - parseFloat(after.width) - parseFloat(after.borderRightWidth)) / 2;
        return Math.round(box.right - free);
      });
    expect(await chevron(0)).toBe(await chevron(1));
  });

  test("is in the folded outline on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(INTRO);
    const link = outline(page).first().locator("a");
    await expect(link).toBeHidden();
    await page.locator("nav.course-index > details > summary").click();
    await expect(outline(page).first().locator(".course-part-title")).toBeVisible();
    await expect(link).toBeVisible();
  });

  test("is marked as the current page in the outline, with only its container open", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(INTRO);
    const index = page.locator("nav.course-index");
    await expect(index.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(index.locator('[aria-current="page"]')).toHaveText(TITLE);
    await expect(index.locator(".course-part > details[open] .course-part-title")).toHaveText(["Intro"]);
    await page.goto(LESSON_1);
    await expect(index.locator('[aria-current="page"]')).toHaveText("Building block chords");
  });

  // Part 1 opens on its cover, as every part does (tests/block-chords-covers.spec.ts).
  test("steps on to Part 1's cover, which starts lesson 1", async ({ page }) => {
    await page.goto(INTRO);
    const nav = page.locator("nav.lesson-nav");
    await expect(nav.locator('a[rel="prev"]')).toHaveCount(0);
    const next = nav.locator('a[rel="next"]');
    await expect(next.locator(".lesson-nav-step")).toHaveText("Part 1 →");
    await expect(next.locator(".lesson-nav-title")).toHaveText("Harmonisation techniques");
    await next.click();
    await expect(page).toHaveURL(new RegExp(`${BASE}part-1/$`));
    await page.locator("main.part-cover").getByRole("link", { name: "Start", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${LESSON_1}$`));
  });

  test("states that exercises are played with swing feel unless otherwise stated", async ({ page }) => {
    await page.goto(INTRO);
    await expect(page.locator("article")).toContainText(
      "Unless otherwise stated, all exercises are played with swing feel.",
      { ignoreCase: true },
    );
  });

  test("explains the score and keyboard, swing, exercises, drills and the read-along", async ({ page }) => {
    await page.goto(INTRO);
    const headings = page.locator("article > h2");
    for (const element of [/score.*keyboard/i, /swing/i, /exercise/i, /drill/i, /listen/i]) {
      const heading = headings.filter({ hasText: element }).first();
      expect(await heading.evaluate((h) => h.nextElementSibling?.tagName), String(element)).toBe("P");
    }
  });

  test("leaves the completion circles to the outline", async ({ page }) => {
    await page.goto(INTRO);
    await expect(page.locator("article h2", { hasText: "Keeping track" })).toHaveCount(0);
    await expect(page.locator("nav.course-index .track-stop").first()).toBeAttached();
  });

  test("has lesson 1's exercise to try, in the lessons' own box", async ({ page }) => {
    await page.goto(INTRO);
    await expect(exercise(page)).toHaveCount(1);
    await expect(exercise(page)).not.toHaveAttribute("open");
    await expect(exercise(page)).toHaveCSS("background-color", "rgb(253, 246, 231)");
    // A copy to try things on: it takes no number from the course's count.
    await expect(exercise(page).locator(".exercise-label")).toHaveText("Exercise");
    await exercise(page).locator("summary").click();
    await expect(exercise(page).locator(".score svg path.Note").first()).toBeVisible();
    await exercise(page).locator("audio").evaluate((a: HTMLAudioElement) => a.play());
    await expect(exercise(page).locator(".score path.Note.sounding").first()).toBeAttached();
    await expect(exercise(page).locator(".keyboard rect.sounding").first()).toBeAttached();
  });

  test("has that exercise's Drills box, with the settings it has in lesson 1", async ({ page }) => {
    const config = async () => JSON.parse((await drills(page).locator(".drills-config").textContent())!);
    await page.goto(INTRO);
    await expect(drills(page)).toHaveCount(1);
    await expect(drills(page)).toHaveAttribute("data-state", "idle");
    const here = await config();
    const audio = await exercise(page).locator("audio").getAttribute("src");
    expect(audio).toContain(`/${here.exerciseId.split("/").pop()}.mp3`);
    await page.goto(LESSON_1);
    expect(here).toEqual(await config());
  });

  test("uses every id on the page once", async ({ page }) => {
    await page.goto(INTRO);
    const ids = await page.locator("[id]").evaluateAll((els) => els.map((el) => el.id));
    expect(ids.length).toBe(new Set(ids).size);
  });

  // Each prompt leads to a control that is on the page, in view and ready to use.
  test("prompts the student to open and play the exercise", async ({ page }) => {
    await page.goto(INTRO);
    await prompt(page, ".exercise summary").click();
    await expect(exercise(page)).toHaveAttribute("open", "");
    await expect(exercise(page).locator("summary")).toBeFocused();
    await expect(exercise(page).locator("summary")).toBeInViewport();
    // The player's prompt opens the box when it is closed, and leaves it open otherwise.
    await exercise(page).locator("summary").click();
    for (let i = 0; i < 2; i++) {
      await prompt(page, ".exercise audio").click();
      await expect(exercise(page)).toHaveAttribute("open", "");
      await expect(exercise(page).locator("audio")).toBeInViewport();
      await expect(exercise(page).locator("audio")).toHaveClass(/is-pointed/);
    }
  });

  test("prompts the student to each control of the drill, without touching it", async ({ page }) => {
    await page.goto(INTRO);
    await expect(drills(page)).toHaveAttribute("data-state", "idle");
    for (const target of [
      ".drills-keys",
      ".drills-tempo",
      ".drills-repeats",
      ".drills-play",
      ".drills [data-stem=piano]",
      ".drills [data-stem=backing]",
    ]) {
      // The exercise's own box, never the demo after it.
      const control = page.locator(target).first();
      expect(await control.evaluate((el) => !!el.closest("[data-demo]")), target).toBe(false);
      await prompt(page, target).click();
      await expect(control, target).toHaveClass(/is-pointed/);
      await expect(control, target).toBeInViewport();
      expect(await control.evaluate((el) => el.contains(document.activeElement)), target).toBe(true);
      await expect(page.locator(".is-pointed")).toHaveCount(1);
      // The next click scrolls back to its prompt: during this smooth scroll, the browser may drop
      // the one that follows.
      await settled(page);
    }
    await expect(drills(page)).toHaveAttribute("data-state", "idle");
    await expect(drills(page).locator(".drills-tempo-value")).toHaveText("60");
    await expect(drillButton(page, "Piano")).toHaveAttribute("aria-pressed", "true");
  });

  test("shows the self-assessment on a second Drills box, told apart from the first", async ({ page }) => {
    await page.goto(INTRO);
    await expect(demo(page)).toHaveCount(1);
    await expect(demo(page)).toHaveAttribute("data-state", "assess");
    const question = demo(page).locator(".drills-assess");
    await expect(question).toBeVisible();
    // About the key and tempo the box shows: the exercise's own key, at the starting tempo.
    await expect(question.locator(".drills-assess-question")).toContainText("at 60 bpm");
    await expect(demo(page).locator('.drills-keys [aria-pressed="true"]')).toHaveAttribute("data-key", "C");
    await expect(drills(page).locator(".drills-assess")).toBeHidden();
    // As in the exercise's own box, it stands in place of the controls.
    await expect(drills(page).locator(".drills-controls")).toBeVisible();
    for (const part of [".drills-controls", ".drills-progress"]) await expect(demo(page).locator(part)).toBeHidden();
    const names = await page.getByRole("region").evaluateAll((all) =>
      all.filter((el) => el.matches(".drills")).map((el) =>
        el.getAttribute("aria-label") ?? document.getElementById(el.getAttribute("aria-labelledby")!)!.textContent,
      ),
    );
    expect(names).toEqual(["Block chords scale in all keys", "Self-assessment example: Block chords scale in all keys"]);
    // Its prompt sits between the two boxes and leads to the question.
    await prompt(page, "#drill-c6-positions-demo").click();
    await expect(question).toHaveClass(/is-pointed/);
    await expect(question).toBeInViewport();
    await expect(question.locator("button").first()).toBeFocused();
    await expect(page.locator("article .signin-alert")).toHaveCount(1);
  });

  // A dashboard link names the exercise's drill (amypellegrini/jazzjamweb#117): the demo is no drill
  // to link to, here or in lesson 1.
  test("leaves links to a drill's key to the exercise's own box", async ({ page }) => {
    await page.goto(`${INTRO}?key=F#drill-c6-positions`);
    await expect(drills(page).locator('.drills-keys [aria-pressed="true"]')).toHaveAttribute("data-key", "F");
    await expect(demo(page).locator('.drills-keys [aria-pressed="true"]')).toHaveAttribute("data-key", "C");
    await page.goto(`${LESSON_1}?key=F#drill-c6-positions`);
    await expect(page.locator("article section.drills")).toHaveCount(1);
    await expect(drills(page).locator('.drills-keys [aria-pressed="true"]')).toHaveAttribute("data-key", "F");
  });

  test("reads along past the prompts and boxes, as a lesson does", async ({ page }) => {
    await page.goto(INTRO);
    await expect(page.locator("#listen")).toBeVisible();
    await expect(page.locator(".try-it").first()).toBeVisible();
    await expect(page.locator(".try-it .w, .exercise .w, .drills .w")).toHaveCount(0);
  });

  test("has a score and keyboard to try, which play and light what is sounding", async ({ page }) => {
    await page.goto(INTRO);
    const fig = page.locator("article > figure");
    await expect(fig).toHaveCount(1);
    await expect(fig.locator("audio")).toHaveCount(1);
    await expect(fig.locator(".score svg path.Note").first()).toBeVisible();
    await expect(fig.locator(".keyboard svg rect").first()).toBeVisible();
    await expect(fig.locator("figcaption")).not.toBeEmpty();
    const note = fig.locator(".score path.Note.sounding");
    const key = fig.locator(".keyboard rect.sounding");
    await expect(note).toHaveCount(0);
    await fig.locator("audio").evaluate((a: HTMLAudioElement) => a.play());
    await expect(note.first()).toBeAttached();
    await expect(key.first()).toBeAttached();
    // The colours the page's text names: orange notes, blue keys.
    expect(await note.first().evaluate((el) => getComputedStyle(el).fill)).toBe("rgb(232, 89, 12)");
    expect(await key.first().evaluate((el) => getComputedStyle(el).fill)).toBe("rgb(160, 198, 232)");
    // It moves on with the music, then clears.
    const lit = () =>
      fig.evaluate((el) =>
        [...el.querySelectorAll(".keyboard rect")]
          .flatMap((r, i) => (r.classList.contains("sounding") ? [i] : []))
          .join(),
      );
    const before = await lit();
    await expect.poll(async () => ((await lit()) || before) !== before).toBe(true);
    await fig.locator("audio").evaluate((a: HTMLAudioElement) => a.pause());
    await expect(note).toHaveCount(0);
    await expect(key).toHaveCount(0);
  });

  // The example it asks the student to listen to for swing has eighth notes, sounding long and short
  // as the page says: two thirds of the beat, then one (amypellegrini/jazzjamweb#177).
  test("plays its example with the swing feel it describes", async ({ page, request }) => {
    await page.goto(INTRO);
    const src = (await page.locator("article > figure audio").getAttribute("src"))!;
    const steps: { t: number; end: number }[] = await (
      await request.get(src.replace(/\.mp3$/, ".cursor.json"))
    ).json();
    const eighths = steps.slice(0, -1).map(({ t, end }) => end - t);
    expect(eighths.length).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < eighths.length; i += 2) expect(eighths[i] / eighths[i + 1]).toBeCloseTo(2, 1);
  });

  test("leaves the course's example and exercise numbers to the lessons", async ({ page }) => {
    await page.goto(INTRO);
    await expect(page.locator("article > figure .score svg")).toBeVisible();
    await expect(page.locator(".example-title")).toHaveCount(0);
    await page.goto(LESSON_1);
    await expect(page.locator(".exercise-label")).toHaveText("Exercise 1");
    await expect(page.locator(".example-title").first()).toHaveText("Example 1");
  });

  // Recorded like a lesson, so the Listen button it describes is on the page itself. As in the
  // lessons, a block reads along only with a recording of its own text.
  test("reads along where the recording matches the text", async ({ page, request }) => {
    await page.goto(INTRO);
    await expect(page.locator("#listen")).toBeVisible();
    const manifest: { hash: string }[] = await (
      await request.get("/assets/courses/block-chords/narration/how-to-use-this-course/narration.json")
    ).json();
    const blocks = await page.locator("article > :is(h1, h2, h3, p, aside)").evaluateAll((els) =>
      els.map((el) => ({
        text: el.textContent!.trim().split(/\s+/).join(" "),
        wrapped: !!el.querySelector(".w"),
      })),
    );
    expect(manifest.length).toBe(blocks.length);
    for (const [i, { text, wrapped }] of blocks.entries())
      expect(wrapped, text.slice(0, 40)).toBe(
        createHash("sha1").update(text).digest("hex").slice(0, 12) === manifest[i].hash,
      );
  });

  // The course's wording rules: "melody", and direction only as "ascending" and "descending".
  // "Pick up where you left off" is the owner's wording (27-12-2026) and no direction.
  test("keeps to the course's wording", async ({ page }) => {
    await page.goto(INTRO);
    await exercise(page).locator("summary").click();
    await expect(page.locator("article .score svg")).toHaveCount(2);
    const text = await page.locator("article").innerText();
    const alts = await page.locator("article .score svg").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")));
    expect(`${text} ${alts.join(" ")}`.replace("pick up where you left off", "").match(/\b(?:tunes?|up|down|upwards?|downwards?)\b/gi) ?? []).toEqual([]);
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(INTRO);
      await expect(page.locator("article > figure .keyboard svg")).toBeVisible();
      await exercise(page).locator("summary").click();
      await expect(exercise(page).locator(".keyboard svg")).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `at ${width}px`).toBe(false);
      const fig = (await page.locator("article > figure").boundingBox())!;
      expect(fig.x + fig.width).toBeLessThanOrEqual(width);
    }
  });
});

// The introduction's drill is lesson 1's own, so its answers are kept as that exercise's.
test.describe("Block chords course introduction drill", () => {
  test.describe.configure({ timeout: 60_000 });
  test.use({ baseURL: AUTH_ORIGIN });

  async function signIn(context: BrowserContext) {
    const email = `intro-${Date.now()}@example.com`;
    const session = await (await context.request.post(`${FAKE}/__control/sessions`, { data: { email } })).json();
    await context.addCookies(
      [["jj_at", session.access_token], ["jj_rt", session.refresh_token]].map(([name, value]) => ({
        name, value, url: AUTH_ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" as const,
      })),
    );
  }

  /** Plays a whole run in F at the fastest tempo, and answers it. */
  async function run(page: Page) {
    await page.goto(INTRO);
    await expect(drills(page)).toHaveAttribute("data-state", "idle");
    await drills(page).locator('[data-key="F"]').click();
    while (await drillButton(page, "Faster").isEnabled()) await drillButton(page, "Faster").click();
    await drillButton(page, "Play").click();
    await expect(drills(page)).toHaveAttribute("data-state", "playing", { timeout: 15_000 });
    await drillButton(page, "Piano").click();
    await expect(drillButton(page, "Piano")).toHaveAttribute("aria-pressed", "false");
    await expect(drills(page)).toHaveAttribute("data-state", "assess", { timeout: 30_000 });
    await deliberately(page);
    await drills(page).locator('[data-assessment="progress"]').click();
    await expect(drills(page).locator('[data-key="F"]')).toHaveAttribute("data-status", "progress");
  }

  test("saves a signed-in student's answer once, and lesson 1 shows it", async ({ page, context }) => {
    await signIn(context);
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/practice-sessions") && r.request().method() === "POST");
    await run(page);
    expect((await saved).status()).toBe(201);
    await expect(page.locator(".signin-alert")).toBeHidden();
    const { sessions } = await (await context.request.get(`${AUTH_ORIGIN}/api/practice-sessions`)).json();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ exercise_id: "block-chords/c6-positions", key: "F", tempo_bpm: 240 });
    await page.goto(LESSON_1);
    await expect(drills(page).locator('[data-key="F"]')).toHaveAttribute("data-status", "progress");
  });

  test("plays for a signed-out student, inviting them to log in and come back", async ({ page }) => {
    const posts: string[] = [];
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/practice-sessions") && posts.push(r.url()));
    await run(page);
    const alert = page.locator("article .signin-alert");
    await expect(alert).toBeVisible();
    expect(await alert.evaluate((el) => el.nextElementSibling!.matches("section.drills"))).toBe(true);
    await expect(alert.locator("a")).toHaveAttribute("href", `/account/sign-in/?next=${encodeURIComponent(INTRO)}`);
    // Nothing is stored: the answer goes with the page.
    expect(posts).toEqual([]);
    await page.reload();
    await expect(drills(page).locator('[data-key="F"]')).not.toHaveAttribute("data-status");
  });

  // The demo is for trying the answers: none of them is kept (owner, 27-12-2026).
  for (const signedIn of [true, false])
    test(`keeps nothing of the demo's answers, signed ${signedIn ? "in" : "out"}`, async ({ page, context }) => {
      // As on the live site, with a render service: that is where usage events would go.
      const SERVICE = "https://render.example";
      const usage: string[] = [];
      await page.route(`${SERVICE}/**`, (route) => {
        usage.push(route.request().url());
        return route.fulfill({ status: 204, body: "" });
      });
      await page.route(`**${INTRO}`, async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(/"endpoint":(?:null|"[^"]*")/g, `"endpoint":"${SERVICE}"`);
        await route.fulfill({ response, body });
      });
      const stored = async () => (await context.request.get(`${AUTH_ORIGIN}/api/practice-sessions`)).json();
      if (signedIn) {
        await signIn(context);
        const saved = await context.request.post(`${AUTH_ORIGIN}/api/practice-sessions`, {
          data: { exerciseId: "block-chords/c6-positions", key: "C", tempoBpm: 90, repeats: 4, assessment: "done" },
        });
        expect(saved.status()).toBe(201);
      }
      const before = await stored();
      await page.goto(INTRO);
      const own = drills(page).locator('[data-key="C"]');
      const key = demo(page).locator('[data-key="C"]');
      if (signedIn) await expect(own).toHaveAttribute("data-status", "done");
      else await expect(page.locator(".signin-alert")).toBeVisible();
      // The demo starts with no status, whatever the student has stored.
      await expect(key).not.toHaveAttribute("data-status");
      await page.waitForLoadState("networkidle");
      expect(await drills(page).locator(".drills-config").textContent()).toContain(SERVICE);

      const sent: string[] = [];
      page.on("request", (request) => sent.push(`${request.method()} ${request.url()}`));
      const ownBefore = await drills(page).innerHTML();
      // Every answer can be tried, in any order: the question stays.
      for (const [answer, words] of [
        ["attempted", "attempted"],
        ["progress", "in progress"],
        ["done", "done"],
        ["attempted", "attempted"],
      ]) {
        await demo(page).locator(`[data-assessment="${answer}"]`).click();
        await expect(key).toHaveAttribute("data-status", answer);
        await expect(key).toHaveAccessibleName(`C6, ${words} at 60 bpm`);
        await expect(demo(page).locator(".drills-assess")).toBeVisible();
      }
      // The rest of the box is as it is while any question is open: nothing else can be pressed.
      await expect(demo(page).locator(".drills-controls")).toBeHidden();
      await expect(demo(page).locator("button:enabled:visible:not([data-assessment])")).toHaveCount(0);
      // Usage events are sent when the page is left or hidden, if not before.
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await page.waitForTimeout(500);
      expect(sent).toEqual([]);
      expect(usage).toEqual([]);
      expect(await drills(page).innerHTML()).toBe(ownBefore);
      expect(await stored()).toEqual(before);
      // Nor is there anything for the next page: not lesson 1's drill, the dashboard or the outline.
      if (!signedIn) return;
      await page.goto(LESSON_1);
      await expect(drills(page).locator('[data-key="C"]')).toHaveAccessibleName("C6, done at 90 bpm");
      await expect(page.locator("nav.course-index .is-completed")).toHaveCount(0);
      await page.goto("/dashboard/");
      await expect(page.locator('.dashboard-started [data-key="C"]:visible')).toHaveAccessibleName("C6, done at 90 bpm");
    });
});
