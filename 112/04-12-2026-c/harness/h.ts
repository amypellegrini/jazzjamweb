import { expect, type Page, type TestInfo } from "@playwright/test";
import { appendFileSync } from "node:fs";

export const S = "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/qa-112-c";
export const SITE = { a: "http://localhost:8390", e: "http://localhost:8391", v: "http://localhost:8395", m: "http://localhost:8396" } as const;
export const ENGINE = "http://localhost:8392";
export const LESSON = "/courses/block-chords/building-block-chords/";
export const SCORES = "/assets/courses/block-chords/drills/c6-positions/";
export type Cfg = keyof typeof SITE;

export const box = (page: Page) => page.locator("article section.drills");
export const btn = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
export const keyBtn = (page: Page, key: string) => box(page).locator(`.drills-keys button[data-key="${key}"]`);
export const state = (page: Page) => box(page).getAttribute("data-state");

export function note(info: TestInfo, id: string, data: unknown) {
  appendFileSync(
    `${S}/evidence/text/measurements.jsonl`,
    JSON.stringify({ id, project: info.project.name, title: info.title, data }) + "\n",
  );
}
export const shot = (page: Page, info: TestInfo, name: string, full = false) =>
  page.screenshot({ path: `${S}/evidence/shots/112-${name}${info.project.name === "webkit" ? "-webkit" : ""}.png`, fullPage: full });

/** Blocks everything that is not this run's own local servers, and instruments Web Audio. */
export async function prepare(page: Page) {
  const external: string[] = ((page as any).__external = []);
  await page.context().route(
    (url) => !/^(http:\/\/localhost:839[0-9]\/|blob:|data:)/.test(url.href),
    (route) => {
      external.push(route.request().url());
      return route.abort();
    },
  );
  await page.addInitScript(() => {
    const w = window as any;
    const AC = w.AudioContext || w.webkitAudioContext;
    const q = (w.__qa = { gains: [] as any[], sources: [] as any[], resumes: [] as any[], contexts: [] as any[], forceSuspended: false, created: [] as any[] });
    const seenCtx = (ctx: any) => {
      if (!q.contexts.includes(ctx)) {
        q.contexts.push(ctx);
        q.created.push({ inClick: w.event?.type === "click", t: performance.now() });
      }
    };
    const createGain = AC.prototype.createGain;
    AC.prototype.createGain = function () {
      seenCtx(this);
      const g = createGain.call(this);
      q.gains.push(g);
      return g;
    };
    const createBufferSource = AC.prototype.createBufferSource;
    AC.prototype.createBufferSource = function () {
      seenCtx(this);
      const ctx = this;
      const s = createBufferSource.call(this);
      const rec: any = { started: null, stopped: null, ended: false, duration: null, node: s };
      q.sources.push(rec);
      const start = s.start.bind(s), stop = s.stop.bind(s);
      s.start = (when?: number, ...rest: any[]) => { rec.started = when ?? ctx.currentTime; rec.duration = s.buffer?.duration ?? null; return start(when, ...rest); };
      s.stop = (...a: any[]) => { rec.stopped = ctx.currentTime; return stop(...a); };
      s.addEventListener("ended", () => (rec.ended = true));
      return s;
    };
    const resume = AC.prototype.resume;
    AC.prototype.resume = function () {
      seenCtx(this);
      q.resumes.push({ inClick: w.event?.type === "click", activation: (navigator as any).userActivation?.isActive ?? null, t: performance.now(), stateBefore: realState.call(this) });
      return resume.call(this);
    };
    const proto = Object.getPrototypeOf(AC.prototype);
    const desc = Object.getOwnPropertyDescriptor(proto, "state") || Object.getOwnPropertyDescriptor(AC.prototype, "state");
    const realState = desc!.get!;
    Object.defineProperty(AC.prototype, "state", { configurable: true, get() { return q.forceSuspended ? "suspended" : realState.call(this); } });
    q.realState = (ctx: any) => realState.call(ctx);
    // Belt and braces for a silent run (WebKit has no mute flag): everything bound for the speakers
    // goes through a zero gain, and media elements are muted. The app's own gains are untouched.
    const connect = AudioNode.prototype.connect;
    const sinks = new WeakMap();
    (AudioNode.prototype as any).connect = function (target: any, ...rest: any[]) {
      if (target && target === this.context.destination) {
        let sink = sinks.get(this.context);
        if (!sink) { sink = createGain.call(this.context); sink.gain.value = 0; connect.call(sink, this.context.destination); sinks.set(this.context, sink); }
        return connect.call(this, sink, ...rest);
      }
      return connect.call(this, target, ...rest);
    };
    const mediaPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { this.muted = true; return mediaPlay.call(this); };
    w.__clicks = [];
    document.addEventListener("click", () => w.__clicks.push(performance.now()), true);
  });
}

export async function open(page: Page, cfg: Cfg, path = LESSON) {
  await prepare(page);
  await page.goto(SITE[cfg] + path);
  if (path === LESSON) await expect(box(page)).toHaveAttribute("data-state", "idle");
}

/** What is audible right now, as far as the page's own audio graph says. */
export const audio = (page: Page) =>
  page.evaluate(() => {
    const q = (window as any).__qa;
    const ctx = q.contexts[0];
    const live = q.sources.filter((s: any) => s.started !== null && s.stopped === null && !s.ended);
    return {
      contexts: q.contexts.length,
      state: ctx ? q.realState(ctx) : null,
      now: ctx ? ctx.currentTime : null,
      // gains of the sources that are sounding: the last two created belong to the current run
      gains: q.gains.slice(-2).map((g: any) => g.gain.value),
      allGains: q.gains.length,
      live: live.length,
      sources: q.sources.length,
      resumes: q.resumes,
      created: q.created,
      position: (document.querySelector("article section.drills") as any).drills.position(),
    };
  });

export async function setTempo(page: Page, bpm: number) {
  const value = box(page).locator(".drills-tempo-value");
  for (let i = 0; i < 60; i++) {
    const now = Number(await value.textContent());
    if (now === bpm) return;
    await btn(page, now < bpm ? "Faster" : "Slower").click();
  }
  await expect(value).toHaveText(String(bpm));
}

/** Records every change of state, block, repeat and cursor, with the audio clock's reading. */
export async function record(page: Page) {
  await box(page).evaluate((el: any) => {
    const seen: any[] = ((window as any).__seen = []);
    const cursor = el.querySelector(".drills-cursor");
    const status = el.querySelector(".drills-status-text");
    const push = () =>
      seen.push({
        state: el.dataset.state, block: el.dataset.block, repeat: el.dataset.repeat,
        at: el.drills.position(), left: cursor.style.left, shown: !cursor.hidden, status: status.textContent, t: performance.now(),
      });
    new MutationObserver(push).observe(el, { attributes: true, attributeFilter: ["data-state", "data-block", "data-repeat"] });
    new MutationObserver(push).observe(cursor, { attributes: true, attributeFilter: ["hidden", "style"] });
    new MutationObserver(push).observe(status, { childList: true, characterData: true, subtree: true });
  });
}
export const seen = (page: Page) => page.evaluate(() => (window as any).__seen as any[]);
export const render = (page: Page) => box(page).evaluate((el: any) => el.drills.render());
export const request = (page: Page) => box(page).evaluate((el: any) => el.drills.request());

/** Waits until the drill's own clock has passed a number of seconds. */
export const clockPast = (page: Page, seconds: number, timeout = 60_000) =>
  page.waitForFunction((s) => (document.querySelector("article section.drills") as any).drills.position() >= s, seconds, { timeout, polling: 20 });

/** Checks the cursor against the render: every block once, in order, at its x, inside its span. */
export async function checkCursor(page: Page, positions: { x: number }[]) {
  const r = await render(page);
  const all = await seen(page);
  const shown = all.filter((s) => s.shown && s.state === "playing" && s.block !== undefined);
  let worst = 0;
  const order: string[] = [];
  for (const s of shown) {
    const id = `${s.repeat}:${s.block}`;
    if (order.at(-1) !== id) order.push(id);
  }
  expect(order).toEqual(r.blocks.map((b: any) => `${b.repeat}:${b.index}`));
  r.blocks.forEach((b: any, i: number) => {
    const mine = shown.filter((s) => Number(s.repeat) === b.repeat && Number(s.block) === b.index);
    const end = r.blocks[i + 1]?.startSeconds ?? r.durationSeconds;
    for (const s of mine) {
      expect(s.left).toBe(`${positions[b.index].x}%`);
      expect(s.at).toBeGreaterThanOrEqual(b.startSeconds - 0.001);
      expect(s.at).toBeLessThan(end + 0.02);
    }
    worst = Math.max(worst, mine[0].at - b.startSeconds);
  });
  // nothing shown during the count-in
  expect(all.filter((s) => s.shown && s.at < r.blocks[0].startSeconds - 0.001)).toEqual([]);
  expect(worst).toBeLessThan(0.12);
  return { blocks: r.blocks.length, worstLagMs: Math.round(worst * 1000), duration: r.durationSeconds, first: r.blocks[0].startSeconds };
}
