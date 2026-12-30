// QA helpers for jazzjamweb#148 at dc68d4e. Drives Chromium against the Worker harness (8542),
// which proxies the Eleventy dev server (8541) of an exact copy of the commit. Nothing here touches the repo.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The checkout under test, with its dependencies installed (QA_WORKTREE=/path/to/worktree).
export const WORKTREE = process.env.QA_WORKTREE.replaceAll("\\", "/");
const require = createRequire(WORKTREE + "/package.json");
export const { chromium } = require("@playwright/test");
export const course = require(WORKTREE + "/src/courses/block-chords/block-chords.11tydata.json");

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SHOTS = path.join(HERE, "shots");
export const RESULTS = path.join(HERE, "results");
mkdirSync(SHOTS, { recursive: true });
mkdirSync(RESULTS, { recursive: true });

export const ORIGIN = "http://localhost:8542";
export const FAKE = `${ORIGIN}/__fake-supabase`;
export const LESSON1 = "/courses/block-chords/building-block-chords/";
export const INTRO = "/courses/block-chords/how-to-use-this-course/";
export const SIZES = [
  [320, 568], [568, 320], [375, 667], [667, 375], [390, 844], [844, 390], [820, 1180], [1180, 820], [1280, 800], [1920, 1080],
].map(([width, height]) => ({ width, height }));
export const name = (s) => `${s.width}x${s.height}`;

/** Desktop sizes get a browser whose scroll bars show and take up room; Playwright hides them otherwise. */
export const launch = async () => {
  const options = { args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--disable-audio-output"], ...(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {}) };
  const bars = await chromium.launch({ ...options, ignoreDefaultArgs: ["--hide-scrollbars"] });
  const plain = await chromium.launch(options);
  return { version: () => bars.version(), newContext: (o) => (o.viewport.width >= 1024 && !o.hasTouch ? bars : plain).newContext(o), close: () => Promise.all([bars.close(), plain.close()]) };
};

let counter = 0;
/** A fresh signed-in browser context with one page. opts: { size, native: true|false|"refuse", signedIn, audioTap } */
export async function newPage(browser, { size, native = true, signedIn = true, audioTap = false, touch = false, hurry = 0 } = {}) {
  const context = await browser.newContext({ viewport: size, baseURL: ORIGIN, ...(touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  if (signedIn) {
    const response = await context.request.post(`${FAKE}/__control/sessions`, {
      data: { email: `qa148-${Date.now()}-${++counter}@example.com` },
    });
    const session = await response.json();
    await context.addCookies([
      { name: "jj_at", value: session.access_token, url: ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
      { name: "jj_rt", value: session.refresh_token, url: ORIGIN, httpOnly: true, secure: true, sameSite: "Lax" },
    ]);
  }
  const page = await context.newPage();
  page.errors = [];
  page.touch = touch;
  page.on("pageerror", (e) => page.errors.push(e.message));
  // The audio's clock this many times as fast, for checks about what follows a run (never for the sound).
  if (hurry)
    await page.addInitScript((by) => {
      const clock = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime");
      Object.defineProperty(BaseAudioContext.prototype, "currentTime", { ...clock, get() { return clock.get.call(this) * by; } });
    }, hurry);
  if (native === false) await page.addInitScript(() => delete Element.prototype.requestFullscreen);
  if (native === "refuse")
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = () => Promise.reject(new TypeError("refused"));
    });
  if (audioTap)
    await page.addInitScript(() => {
      // An analyser beside every connection to the speakers, in the order they are made
      // (player.mjs connects piano first, then backing).
      window.__taps = [];
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to instanceof AudioDestinationNode) {
          const analyser = this.context.createAnalyser();
          analyser.fftSize = 2048;
          connect.call(this, analyser);
          // Through a silent gain to the speakers, so the analyser keeps being read after the sound stops.
          const silent = this.context.createGain();
          silent.gain.value = 0;
          connect.call(analyser, silent);
          connect.call(silent, to);
          window.__taps.push(analyser);
        }
        return connect.call(this, to, ...rest);
      };
      // Peak level per tap over a window of time.
      window.__levels = (ms) =>
        new Promise((done) => {
          const taps = window.__taps.slice(-2);
          const peak = taps.map(() => 0);
          const buf = new Float32Array(2048);
          const until = performance.now() + ms;
          const tick = () => {
            taps.forEach((tap, i) => {
              tap.getFloatTimeDomainData(buf);
              for (const v of buf) peak[i] = Math.max(peak[i], Math.abs(v));
            });
            if (performance.now() < until) setTimeout(tick, 15);
            else done(peak.map((p) => Math.round(p * 1000) / 1000));
          };
          tick();
        });
    });
  return page;
}

export const box = (page) => page.locator("article section.drills:not([data-demo])");
export const button = (page, label) => box(page).getByRole("button", { name: label, exact: true });

export async function waitFor(fn, { timeout = 15000, every = 50, what = "condition" } = {}) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, every));
  }
  throw new Error(`timed out waiting for ${what}`);
}

export async function open(page, url = LESSON1) {
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.goto(url);
  await waitFor(() => box(page).getAttribute("data-state").then((s) => s === "idle"), { what: "idle box" });
  await waitFor(
    () => box(page).locator(".drills-score img").evaluate((img) => img.complete && img.naturalWidth > 0),
    { what: "score image" },
  );
}

/** Waits for the keyboard chart to be on the page. */
export const chartLoaded = (page) =>
  waitFor(() => box(page).locator(".keyboard svg").count().then((n) => n === 1), { what: "keyboard chart" });

export const isOpen = (page) => box(page).evaluate((el) => el.hasAttribute("data-full-screen"));
export const nativeEl = (page) => page.evaluate(() => document.fullscreenElement?.className ?? null);

export async function enter(page, { native } = {}) {
  // A real pointer press on a part of the button nothing else covers, without Playwright's own
  // scrolling (which would move the box before the press). The lesson's floating Listen button
  // can sit over the control when the box is low on the screen.
  const at = await box(page).evaluate((el) => {
    const b = el.querySelector(".drills-full-screen");
    const r = b.getBoundingClientRect();
    for (const [fx, fy] of [[0.5, 0.5], [0.15, 0.15], [0.15, 0.5], [0.5, 0.15], [0.85, 0.15], [0.15, 0.85]]) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && b.contains(hit)) return { x, y, centre: fx === 0.5 && fy === 0.5, top: el.getBoundingClientRect().top };
    }
    return null;
  });
  if (!at) throw new Error("the Full screen control cannot be pressed where it is (covered or off screen)");
  page.pressedAt = at;
  await (page.touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  await waitFor(() => isOpen(page), { what: "full screen open" });
  if (native === true) await waitFor(() => nativeEl(page).then((c) => c === "drills"), { what: "native full screen" });
  await page.waitForTimeout(150);
}

export async function leave(page, how = "button") {
  if (how === "button") await button(page, "Close full screen")[page.touch ? "tap" : "click"]();
  else if (how === "Escape") await page.keyboard.press("Escape");
  else if (how === "browser") await page.evaluate(() => document.exitFullscreen());
  await waitFor(() => isOpen(page).then((o) => !o), { what: "full screen closed" });
  await page.waitForTimeout(150);
}

/** Turns the device (CDP: setViewportSize cannot resize a window in the browser's full screen). */
export async function turn(page, size) {
  const cdp = (page.__cdp ??= await page.context().newCDPSession(page));
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: page.touch ? 2 : 1, mobile: !!page.touch });
  await waitFor(() => page.evaluate(([w, h]) => innerWidth === w && innerHeight === h, [size.width, size.height]), {
    what: `viewport ${name(size)}`,
  });
  await page.waitForTimeout(150);
}

/** Scrolls the lesson until the box starts `top` px down the screen. Returns where it ended up. */
export async function placeBox(page, top) {
  await box(page).evaluate(
    (el, y) => window.scrollBy({ top: el.getBoundingClientRect().top - y, behavior: "instant" }),
    top,
  );
  return boxTop(page);
}
export const boxTop = (page) => box(page).evaluate((el) => Math.round(el.getBoundingClientRect().top * 10) / 10);

/** Everything measured about the box on the screen. */
export const measure = (page) =>
  box(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const { innerWidth: w, innerHeight: h } = window;
    let outside = 0;
    const N = 12;
    for (let i = 0; i <= N; i++)
      for (let j = 0; j <= N; j++) {
        const at = document.elementFromPoint(Math.min(w - 1, (w * i) / N), Math.min(h - 1, (h * j) / N));
        if (!at || !el.contains(at)) outside++;
      }
    const img = el.querySelector(".drills-score img").getBoundingClientRect();
    const side = (sel) => { const q = el.querySelector(sel); if (!q) return null; const b = q.getBoundingClientRect(); return [Math.round((b.left - r.left) * 10) / 10, Math.round((el.clientWidth - (b.right - r.left)) * 10) / 10]; };
    const transport = getComputedStyle(el.querySelector(".drills-transport"));
    const kb = el.querySelector(".keyboard svg")?.getBoundingClientRect();
    const play = el.querySelector(".drills-play").getBoundingClientRect();
    const close = el.querySelector(".drills-full-screen").getBoundingClientRect();
    const round = (n) => Math.round(n * 10) / 10;
    return {
      viewport: [w, h],
      fullScreen: el.hasAttribute("data-full-screen"),
      native: document.fullscreenElement === el,
      edges: [r.left, r.top, w - r.right, h - r.bottom].map(round),
      outsidePoints: outside,
      margin: [style.marginTop, style.marginRight, style.marginBottom, style.marginLeft],
      border: style.borderTopWidth,
      radius: style.borderTopLeftRadius,
      spillsSideways: el.scrollWidth > el.clientWidth,
      pageSpillsSideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      boxClientWidth: el.clientWidth,
      scoreWidth: round(img.width),
      scoreHeight: round(img.height),
      scoreSide: [round(img.left - r.left), round(el.clientWidth - (img.right - r.left))],
      column: el.hasAttribute("data-full-screen") && style.display === "grid",
      panelSide: side(".drills-panel"),
      keysSide: side(".drills-keys"),
      controlsSide: side(".drills-controls"),
      progressSide: side(".drills-progress"),
      transportSide: side(".drills-transport"),
      transportCard: { border: transport.borderTopWidth, padding: transport.paddingLeft, background: transport.backgroundColor },
      keyboard: kb ? { width: round(kb.width), height: round(kb.height), left: round(kb.left - r.left), right: round(el.clientWidth - (kb.right - r.left)), belowScore: kb.top >= img.bottom - 0.5 } : null,
      playTop: round(play.top),
      playInView: play.top >= 0 && play.bottom <= h,
      closeInView: close.top >= 0 && close.bottom <= h,
      boxScrollHeight: el.scrollHeight,
      inert: document.querySelectorAll("[inert]").length,
      htmlLocked: document.documentElement.classList.contains("drills-full-screen-open"),
    };
  });

export const wholeScreen = (m) =>
  m.fullScreen && m.edges.every((e) => Math.abs(e) < 0.6) && m.outsidePoints === 0 && !m.spillsSideways &&
  m.margin.every((x) => x === "0px") && m.border === "0px" && m.radius === "0px";

export const settings = (page) =>
  box(page).evaluate((el) => ({
    key: el.querySelector('.drills-keys [aria-pressed="true"]')?.dataset.key,
    chord: el.querySelector(".drills-chord").textContent.trim(),
    tempo: el.querySelector(".drills-tempo-value").textContent.trim(),
    repeats: el.querySelector('.drills-repeats [aria-pressed="true"]')?.textContent.trim(),
    piano: el.querySelector('[data-stem="piano"]').getAttribute("aria-pressed"),
    backing: el.querySelector('[data-stem="backing"]').getAttribute("aria-pressed"),
    score: el.querySelector(".drills-score img").getAttribute("src"),
    state: el.dataset.state,
  }));

export const shot = async (page, file) => {
  // Once the device is turned over CDP, Playwright's own screenshot would put its viewport back.
  if (page.__cdp) {
    const { data } = await page.__cdp.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(SHOTS, file), Buffer.from(data, "base64"));
  } else await page.screenshot({ path: path.join(SHOTS, file) });
  return file;
};

export function save(file, data) {
  writeFileSync(path.join(RESULTS, file), JSON.stringify(data, null, 1));
}

export async function fastest(page) {
  while (await button(page, "Faster").isEnabled()) await button(page, "Faster").click();
}

/** The chart on the page is the published chart of this key (rect x positions, as the repo's spec compares). */
export async function chartIs(page, scores, key) {
  const text = await (await page.request.get(`${ORIGIN}${scores}${key}.keyboard.svg`)).text();
  const published = [...text.matchAll(/<rect [^>]*x="([^"]+)"/g)].map((m) => m[1]);
  const onPage = await box(page).locator(".keyboard svg rect[x]").evaluateAll((els) => els.map((el) => el.getAttribute("x")));
  const count = await box(page).locator(".keyboard svg").count();
  return published.length > 0 && count === 1 && JSON.stringify(published) === JSON.stringify(onPage);
}

/** AC2 as the owner corrected it: the white panel at both screen edges, the staff with one equal margin inside it. */
export const marginsRight = (m) =>
  (m.column ? m.panelSide[0] >= 0 && Math.abs(m.panelSide[0] - m.panelSide[1]) < 1.1 && m.keysSide[0] - m.panelSide[0] < 18 : m.panelSide.every((x) => Math.abs(x) < 0.6)) && m.scoreSide.every((x) => x >= 8) && Math.abs(m.scoreSide[0] - m.scoreSide[1]) < 1.1 &&
  (m.column ? m.scoreSide[0] >= m.keysSide[0] - 0.6 : Math.abs(m.scoreSide[0] - m.keysSide[0]) < 0.6);
/** P2: no card of their own, and the same sides as the keys and the staff. */
export const controlsPlain = (m) =>
  m.transportCard.border === "0px" && m.transportCard.padding === "0px" && m.transportCard.background === "rgba(0, 0, 0, 0)" &&
  [m.controlsSide, m.progressSide, m.transportSide].every((s) => s.every((x, i) => Math.abs(x - m.keysSide[i]) < 0.6));

/** Runs jobs a few at a time. */
export async function pool(jobs, n = 4) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await queue.shift()(); }));
}
