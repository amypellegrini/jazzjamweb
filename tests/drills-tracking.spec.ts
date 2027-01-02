import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, expect, type Page, type Request } from "@playwright/test";

// Drill usage tracking (amypellegrini/jazzjamweb#153). The Drills box posts anonymous events to
// the render service it gets its audio from: POST <endpoint>/drills/events, {"events":[…]} as
// text/plain (amypellegrini/musicpracticepro#867 stores them). These tests build the lesson as it
// is with DRILLS_RENDER_URL set and answer that endpoint here; no real service is called.
const LESSON = "/courses/block-chords/building-block-chords/";
const SCORES = "/assets/courses/block-chords/drills/c6-positions/";
const ENDPOINT = "https://render.test/v1";
const EVENTS = `${ENDPOINT}/drills/events`;

type Event = { type: string; at: string; score: string; [prop: string]: unknown };
type Answer = { status: number; afterMs?: number };

const box = (page: Page) => page.locator("article section.drills");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const cors = { "Access-Control-Allow-Origin": "*" };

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

/** A render of whatever was asked for: three blocks and three seconds of music. */
function renderFor(url: string) {
  const asked = new URL(url).searchParams;
  return {
    score: asked.get("score"),
    tempo: Number(asked.get("tempo")),
    repeats: Number(asked.get("repeats")),
    countInBeats: 8,
    durationSeconds: 3,
    stems: { piano: "/stems/piano.wav", backing: "/stems/backing.wav" },
    blocks: [0, 1, 2].map((index) => ({ repeat: 0, index, startSeconds: 0.6 + index * 0.7 })),
  };
}

/**
 * Opens the lesson against the endpoint, and records every events request that reaches it.
 * `events` blocks them instead when given "abort".
 */
async function open(page: Page, answer: Answer = { status: 200 }, events: "record" | "abort" = "record") {
  const posts: Request[] = [];
  await page.route(`**${LESSON}`, async (route) => {
    const response = await route.fetch();
    const html = (await response.text())
      .replace('"endpoint":""', `"endpoint":"${ENDPOINT}"`)
      .replace(/<div class="drills-standin">[^<]*<\/div>/, "");
    await route.fulfill({ response, body: html });
  });
  await page.context().route("https://render.test/**", async (route) => {
    const url = route.request().url();
    if (url === EVENTS) {
      if (events === "abort") return route.abort("blockedbyclient");
      posts.push(route.request());
      return route.fulfill({ status: 204, headers: cors });
    }
    if (url.includes("/drills/render")) {
      if (answer.afterMs) await new Promise((done) => setTimeout(done, answer.afterMs));
      if (answer.status !== 200)
        return route.fulfill({ status: answer.status, json: { error: "no such score" }, headers: cors });
      return route.fulfill({ status: 200, json: renderFor(url), headers: cors });
    }
    await route.fulfill({ body: silence(5), contentType: "audio/wav", headers: cors });
  });
  await page.goto(LESSON);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  return posts;
}

const sent = (posts: Request[]): Event[] => posts.flatMap((post) => JSON.parse(post.postData()!).events);
const types = (posts: Request[]) => sent(posts).map((event) => event.type);
const scoreOf = (key: string) => `${SCORES}${key}.musicxml`;

test.describe("Drill usage tracking", () => {
  test("reports a drill played to the end: its wait, its start and its finish", async ({ page }) => {
    const posts = await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await expect.poll(() => types(posts)).toEqual(["audio_ready", "drill_started", "drill_finished"]);

    const [ready, started, finished] = sent(posts);
    expect(ready).toEqual({ type: "audio_ready", at: expect.any(String), score: scoreOf("C"), waitMs: expect.any(Number) });
    expect(ready.waitMs).toBeGreaterThanOrEqual(0);
    const run = { score: scoreOf("C"), key: "C", tempo: 60, repeats: 4 };
    expect(started).toEqual({ type: "drill_started", at: expect.any(String), ...run });
    expect(finished).toEqual({ type: "drill_finished", at: expect.any(String), ...run });
    // The browser's own clock, in UTC.
    for (const event of sent(posts)) expect(event.at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  test("posts plain text with no cookie or anything else that says who is practising", async ({ page }) => {
    await page.context().addCookies([{ name: "session", value: "secret", url: "https://render.test/" }]);
    const posts = await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect.poll(() => posts.length).toBeGreaterThan(0);
    const post = posts[0];
    expect(post.method()).toBe("POST");
    const headers = await post.allHeaders();
    expect(headers["content-type"]).toBe("text/plain;charset=UTF-8");
    expect(headers.cookie).toBeUndefined();
    const allowed = ["type", "at", "score", "key", "tempo", "repeats", "playedMs", "setting", "value", "track", "muted", "waitMs", "code"];
    for (const event of sent(posts)) for (const field of Object.keys(event)) expect(allowed).toContain(field);
    await button(page, "Stop").click();
  });

  test("reports a drill stopped early, with how long it played", async ({ page }) => {
    const posts = await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect.poll(() => box(page).evaluate((el: any) => el.drills.position())).toBeGreaterThan(0.8);
    await button(page, "Stop").click();
    await expect.poll(() => types(posts)).toEqual(["audio_ready", "drill_started", "drill_stopped"]);
    const stopped = sent(posts)[2];
    expect(stopped).toMatchObject({ score: scoreOf("C"), key: "C", tempo: 60, repeats: 4 });
    expect(stopped.playedMs).toBeGreaterThanOrEqual(800);
    expect(stopped.playedMs).toBeLessThan(3000);
  });

  // Jumping (#220) is not playing: what was jumped over does not count.
  test("reports how long a drill played, not how far it had been moved", async ({ page }) => {
    const posts = await open(page);
    const slider = box(page).getByRole("slider");
    await slider.focus();
    for (let i = 0; i < 5; i++) await slider.press("PageUp"); // half way: 1.8 s into the render
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-block", "1");
    await slider.press("PageUp");
    await button(page, "Stop").click();
    await expect.poll(() => types(posts)).toEqual(["audio_ready", "drill_started", "drill_stopped"]);
    expect(sent(posts)[2].playedMs).toBeGreaterThanOrEqual(0);
    expect(sent(posts)[2].playedMs).toBeLessThan(1000);
  });

  // The stems last five seconds. Held that long, the handle keeps the run from ending.
  for (const then of ["let go earlier", "stopped"])
    test(`reports all of the time a drill played when its handle was held to the end of the audio, then ${then}`, async ({ page }) => {
      const posts = await open(page);
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "playing");
      const bar = box(page).locator(".drills-progress");
      await bar.scrollIntoViewIfNeeded();
      const { x, y, width, height } = (await bar.boundingBox())!;
      await page.mouse.move(x + width * 0.9, y + height / 2);
      await page.mouse.down();
      await expect.poll(() => box(page).evaluate((el: any) => el.drills.position())).toBeGreaterThan(4);
      await expect.poll(() => box(page).evaluate((el: any) => el.drills.position())).toBe(0); // they have run out
      await expect(box(page)).toHaveAttribute("data-state", "playing");
      if (then === "let go earlier") {
        await page.mouse.move(x + width * 0.1, y + height / 2);
        await page.mouse.up();
        await expect.poll(() => box(page).evaluate((el: any) => el.drills.position())).toBeGreaterThan(0.6);
      }
      await button(page, "Stop").press("Enter");
      await expect.poll(() => types(posts)).toEqual(["audio_ready", "drill_started", "drill_stopped"]);
      expect(sent(posts)[2].playedMs).toBeGreaterThan(4500);
      expect(sent(posts)[2].playedMs).toBeLessThan(8000);
      await page.mouse.up();
    });

  test("reports each change of key, tempo and repeats, and each mute of the piano or the backing", async ({ page }) => {
    const posts = await open(page);
    await box(page).locator('.drills-keys button[data-key="F"]').click();
    await box(page).locator('.drills-keys button[data-key="F"]').click(); // already F: no change
    await button(page, "Faster").click();
    await button(page, "1×").click();
    await button(page, "Piano").click();
    await button(page, "Backing").click();
    await button(page, "Piano").click();
    await expect
      .poll(() => sent(posts).map(({ at, ...rest }) => rest))
      .toEqual([
        { type: "setting_changed", score: scoreOf("F"), setting: "key", value: "F" },
        { type: "setting_changed", score: scoreOf("F"), setting: "tempo", value: 65 },
        { type: "setting_changed", score: scoreOf("F"), setting: "repeats", value: 1 },
        { type: "mute_changed", score: scoreOf("F"), track: "piano", muted: true },
        { type: "mute_changed", score: scoreOf("F"), track: "backing", muted: true },
        { type: "mute_changed", score: scoreOf("F"), track: "piano", muted: false },
      ]);
    // The drill then starts with what was chosen.
    await button(page, "Play").click();
    await expect.poll(() => types(posts)).toContain("drill_started");
    expect(sent(posts).find((event) => event.type === "drill_started")).toMatchObject({
      score: scoreOf("F"),
      key: "F",
      tempo: 65,
      repeats: 1,
    });
    await button(page, "Stop").click();
  });

  test("reports a held tempo button as one change, to the tempo it ended on (#149)", async ({ page }) => {
    const posts = await open(page);
    await button(page, "Faster").click({ delay: 1000 });
    const held = Number(await box(page).locator(".drills-tempo-value").textContent());
    expect(held).toBeGreaterThan(65);
    await expect
      .poll(() => sent(posts).map(({ at, ...rest }) => rest))
      .toEqual([{ type: "setting_changed", score: scoreOf("C"), setting: "tempo", value: held }]);
  });

  test("reports a visitor who gives up waiting for the audio, and how long they waited", async ({ page }) => {
    const posts = await open(page, { status: 200, afterMs: 3000 });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await page.waitForTimeout(600);
    await button(page, "Stop").click();
    await expect.poll(() => types(posts)).toEqual(["wait_abandoned"]);
    expect(sent(posts)[0]).toEqual({ type: "wait_abandoned", at: expect.any(String), score: scoreOf("C"), waitMs: expect.any(Number) });
    expect(sent(posts)[0].waitMs).toBeGreaterThanOrEqual(500);
    // The render that lands later starts nothing, and reports nothing.
    await page.waitForTimeout(3000);
    expect(types(posts)).toEqual(["wait_abandoned"]);
  });

  // Leaving the page is the browser's pagehide event. A report sent as the page goes is a
  // keepalive request the browser finishes on its own, out of the test's reach once the page is
  // gone, so these tests send the event to the page they can still watch.
  const leave = (page: Page) => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));

  test("reports a wait given up by leaving the page, at once", async ({ page }) => {
    const posts = await open(page, { status: 200, afterMs: 10_000 });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await page.waitForTimeout(300);
    await leave(page);
    // Sent right away, not after the usual gathering delay: the page may be gone a moment later.
    await expect.poll(() => types(posts), { timeout: 500 }).toEqual(["wait_abandoned"]);
    expect(sent(posts)[0].waitMs).toBeGreaterThanOrEqual(250);
  });

  test("reports a wait given up by navigating away as that alone, not as an error", async ({ page }) => {
    // Navigating away cancels the render request on its way. The visitor never sees an error for
    // that, so none is reported (QA S7). The report leaves with the page, out of the browser's
    // routing, so a real server on this machine stands in for the service and records it.
    //
    // That server serves the lesson too, from the site, so the page and the service share a
    // local origin. A routed lesson would not do: Chromium counts a routed page as public, and a
    // public page's report to this machine goes through a Local Network Access check that, under
    // load, sometimes drops the report as the page closes. The live site and the render service
    // are both public, so that check is no part of what the visitor gets.
    const received: Event[] = [];
    const site = test.info().project.use.baseURL!;
    const service = createServer((request, response) => {
      // The render never answers: the page is gone first.
      if (request.url?.startsWith("/v1/drills/render")) return;
      if (!request.url?.startsWith("/v1/")) {
        // Everything else is the site's, the lesson given this endpoint in place of the stand-in.
        void fetch(new URL(request.url ?? "/", site)).then(async (answer) => {
          let body = Buffer.from(await answer.arrayBuffer());
          if (request.url === LESSON)
            body = Buffer.from(
              body
                .toString()
                .replace('"endpoint":""', `"endpoint":"${endpoint}"`)
                .replace(/<div class="drills-standin">[^<]*<\/div>/, ""),
            );
          const type = answer.headers.get("content-type");
          response.writeHead(answer.status, type ? { "Content-Type": type } : {}).end(body);
        }, () => response.writeHead(502).end());
        return;
      }
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        if (request.method === "POST" && request.url === "/v1/drills/events") received.push(...JSON.parse(body).events);
        response.writeHead(204, cors).end();
      });
    });
    await new Promise<void>((done) => service.listen(0, done));
    const local = `http://localhost:${(service.address() as AddressInfo).port}`;
    const endpoint = `${local}/v1`;
    try {
      await page.goto(`${local}${LESSON}`);
      await button(page, "Play").click();
      await expect(box(page)).toHaveAttribute("data-state", "loading");
      await page.waitForTimeout(800);
      await page.goto("/");
      await expect.poll(() => received.map((event) => event.type)).toContain("wait_abandoned");
      await page.waitForTimeout(1500);
      expect(received.map((event) => event.type)).toEqual(["wait_abandoned"]);
    } finally {
      service.closeAllConnections();
      await new Promise((done) => service.close(done));
    }
  });

  test("a wait given up by leaving the page starts nothing if the page comes back", async ({ page }) => {
    // A page kept in the back/forward cache keeps its run going: the render request it was
    // waiting for fails or lands while it is away. Either way it must not report anything more.
    let failRender: () => void = () => {};
    const rendering = new Promise<void>((done) => (failRender = done));
    const posts = await open(page);
    await page.context().route("https://render.test/**/drills/render**", async (route) => {
      await rendering;
      await route.abort("connectionreset");
    });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await page.waitForTimeout(300);
    await leave(page);
    failRender();
    await page.waitForTimeout(1500);
    expect(types(posts)).toEqual(["wait_abandoned"]);
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(box(page).locator(".drills-error")).toBeHidden();
  });

  test("reports a drill stopped by leaving the page while it plays, and only once", async ({ page }) => {
    const posts = await open(page);
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await leave(page);
    await expect.poll(() => types(posts), { timeout: 500 }).toEqual(["audio_ready", "drill_started", "drill_stopped"]);
    // A page that comes back (the back button) and plays on to the end reports nothing more.
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await page.waitForTimeout(1500);
    expect(types(posts)).toEqual(["audio_ready", "drill_started", "drill_stopped"]);
  });

  test("reports the error a visitor is shown", async ({ page }) => {
    const posts = await open(page, { status: 404 });
    await button(page, "Play").click();
    await expect(box(page).getByRole("alert")).toBeVisible();
    await expect.poll(() => types(posts)).toEqual(["error_shown"]);
    expect(sent(posts)[0]).toEqual({ type: "error_shown", at: expect.any(String), score: scoreOf("C"), code: "render_refused" });
  });

  test("reports a render the service fails with as refused, and one that cannot be reached as unreachable", async ({
    page,
  }) => {
    const posts = await open(page, { status: 500 });
    await button(page, "Play").click();
    await expect(box(page).getByRole("alert")).toBeVisible();
    await expect.poll(() => sent(posts).map((event) => event.code)).toEqual(["render_refused"]);
    // The network fails while the visitor stays on the page: a real error, shown and reported.
    await page.context().route("https://render.test/**/drills/render**", (route) => route.abort("connectionreset"));
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(box(page).getByRole("alert")).toBeVisible();
    await expect.poll(() => sent(posts).map((event) => event.code)).toEqual(["render_refused", "render_unreachable"]);
    expect(types(posts)).toEqual(["error_shown", "error_shown"]);
  });

  test("never breaks a drill: with every report blocked, or the browser refusing to send one, it plays as before", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Both ways out refuse: fetch throws for the events, and so does sendBeacon.
    await page.addInitScript(() => {
      const real = window.fetch;
      window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
        if (String(input).includes("/drills/events")) throw new TypeError("blocked by an extension");
        return real.call(this, input, init);
      } as typeof fetch;
      navigator.sendBeacon = () => {
        throw new Error("blocked by an extension");
      };
    });
    await open(page, { status: 200 }, "abort");
    await button(page, "Piano").click();
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(box(page).locator(".drills-status")).toHaveText(/Repeat 1 of 4/, { timeout: 5000 });
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await expect(box(page).locator(".drills-error")).toBeHidden();
    await expect(button(page, "Play")).toBeEnabled();
    await page.waitForTimeout(1500); // past the moment the gathered events are sent
    expect(errors).toEqual([]);
  });

  test("never breaks a drill when the events request is blocked on the network", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await open(page, { status: 200 }, "abort");
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15_000 });
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await button(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(box(page).locator(".drills-error")).toBeHidden();
    await page.waitForTimeout(1500);
    expect(errors).toEqual([]);
  });
});

test.describe("Drill usage tracking with the stand-in", () => {
  test("sends nothing, and logs nothing, when the site is built without a render endpoint", async ({ page }) => {
    const requests: string[] = [];
    const logged: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/drills/events")) requests.push(request.url());
    });
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning") logged.push(message.text());
    });
    page.on("pageerror", (error) => logged.push(error.message));
    await page.goto(LESSON);
    await expect(box(page).locator(".drills-standin")).toBeVisible();
    await button(page, "Faster").click();
    await button(page, "Piano").click();
    await button(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 10_000 });
    await button(page, "Stop").click();
    await page.waitForTimeout(1500);
    await page.goto("/");
    expect(requests).toEqual([]);
    expect(logged.filter((text) => /drills|events|render/i.test(text))).toEqual([]);
  });
});
