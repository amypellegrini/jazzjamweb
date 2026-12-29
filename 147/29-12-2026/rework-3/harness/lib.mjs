// QA harness for jazzjamweb#147 third rework (tested SHA c3d1cf7). Throwaway; lives outside the worktree.
import { createRequire } from "node:module";
const ROOT = "/tmp/claude-1000/s/835289599482/scratchpad/qa147/";
const require = createRequire(ROOT + "site/package.json");
export const { chromium } = require("@playwright/test");
export const course = require("./src/courses/block-chords/block-chords.11tydata.json");
export const SITE = "http://localhost:8081";
export const L1 = "/courses/block-chords/building-block-chords/";
export const L251 = "/courses/block-chords/two-five-one-block-chords/";
export const EV = ROOT + "ev/";
export const REAL = ROOT + "real/";
export const SEL = "article section.drills:not([data-demo])";
export const launch = () => chromium.launch({ args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--disable-audio-output"] });
export async function newPage(b, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  await page.route("https://plausible.io/**", (r) => r.fulfill({ body: "" }));
  await page.addInitScript((SEL) => {
    window.qa = { starts: [], log: [], SEL };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when) {
      qa.starts.push({ when, buffer: this.buffer, ctx: this.context }); return start.apply(this, arguments);
    };
    qa.watch = () => {
      const el = document.querySelector(SEL), bar = el.querySelector(".drills-count-in"), num = el.querySelector(".drills-count-in-number");
      const fill = bar.querySelector(".drills-count-in-fill");
      const rec = () => {
        const s = qa.starts.at(-1);
        qa.log.push({ state: el.dataset.state, block: el.dataset.block, wall: performance.now(),
          t: s ? s.ctx.currentTime - s.when : null, n: num.textContent,
          p: bar.querySelectorAll(".drills-count-in-stop[data-passed]").length,
          bar: parseFloat(fill.style.width || "0"),
          px: fill.getBoundingClientRect().width / bar.getBoundingClientRect().width });
      };
      const o = new MutationObserver(rec);
      o.observe(bar, { subtree: true, childList: true, attributes: true, characterData: true });
      o.observe(num, { subtree: true, childList: true, characterData: true });
    };
    // Onsets: 2 ms RMS windows; an onset rises over the threshold after 80 ms without one.
    qa.onsets = (buffer, until) => {
      const d = buffer.getChannelData(0), r = buffer.sampleRate, w = Math.round(r * 0.002), out = [];
      const env = []; for (let i = 0; i + w < Math.min(d.length, until * r); i += w) { let s = 0; for (let j = 0; j < w; j++) s += d[i + j] ** 2; env.push(Math.sqrt(s / w)); }
      const th = Math.max(...env) * 0.15; let last = -1;
      env.forEach((e, i) => { const t = (i * w) / r; if (e > th) { if (last < 0 || t - last > 0.08) out.push(+t.toFixed(3)); last = t; } });
      return out;
    };
    // Layout of the box, relative to the box's own top-left corner.
    qa.layout = () => {
      const el = document.querySelector(SEL), from = el.getBoundingClientRect(), px = (n) => Math.round(n * 10) / 10;
      const rect = (t) => { if (!t) return null; const r = t.getBoundingClientRect(); return { left: px(r.left - from.left), right: px(r.right - from.left), top: px(r.top - from.top), bottom: px(r.bottom - from.top), width: px(r.width), height: px(r.height) }; };
      const of = (s) => rect(el.querySelector(s));
      const note = el.querySelector(".drills-note"), vis = [...note.children].find((c) => getComputedStyle(c).visibility === "visible");
      const lines = (t) => { if (!t) return 0; const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT), tops = new Set(); while (w.nextNode()) { const r = document.createRange(); r.selectNodeContents(w.currentNode); for (const x of r.getClientRects()) if (x.width > 0) tops.add(Math.round(x.top)); } return tops.size; };
      const words = (t) => { if (!t) return null; const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let o = null; while (w.nextNode()) { const r = document.createRange(); r.selectNodeContents(w.currentNode); for (const x of r.getClientRects()) if (x.width > 0) o = o ? { left: Math.min(o.left, x.left), right: Math.max(o.right, x.right), top: Math.min(o.top, x.top), bottom: Math.max(o.bottom, x.bottom) } : { left: x.left, right: x.right, top: x.top, bottom: x.bottom }; } return o && { left: px(o.left - from.left), right: px(o.right - from.left), top: px(o.top - from.top), bottom: px(o.bottom - from.top), width: px(o.right - o.left), height: px(o.bottom - o.top) }; };
      return {
        box: { width: px(from.width), height: px(from.height) },
        panel: of(".drills-panel"), bar: of(".drills-count-in"), fill: of(".drills-count-in-fill"),
        stops: [...el.querySelectorAll(".drills-count-in-stop")].map(rect),
        head: of(".drills-panel-head"), chord: of(".drills-chord"), number: of(".drills-count-in-number"), note: of(".drills-note"),
        noteShown: vis ? { text: vis.textContent.trim(), rect: words(vis), boxRect: rect(vis), lines: lines(vis) } : null,
        chordText: words(el.querySelector(".drills-chord")),
        chordLines: lines(el.querySelector(".drills-chord")),
        score: of(".drills-score"), scoreImg: of(".drills-score img"), keyboard: of(".keyboard"), keyboardSvg: of(".keyboard svg"),
        transport: of(".drills-transport"), controls: of(".drills-controls"), progress: of(".drills-progress"),
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    };
    qa.cue = () => {
      const el = document.querySelector(SEL), bar = el.querySelector(".drills-count-in"), cur = el.querySelector(".drills-cursor");
      return { state: el.dataset.state, block: el.dataset.block ?? null, n: el.querySelector(".drills-count-in-number").textContent,
        passed: bar.querySelectorAll("[data-passed]").length, stops: bar.querySelectorAll(".drills-count-in-stop").length,
        bar: bar.querySelector(".drills-count-in-fill").style.width, status: el.querySelector(".drills-status-text").textContent,
        cursorHidden: cur.hidden, lit: el.querySelectorAll(".keyboard .sounding").length,
        error: el.querySelector(".drills-error").hidden ? null : el.querySelector(".drills-error").textContent };
    };
  }, SEL);
  return page;
}
export const box = (p) => p.locator(SEL);
export const play = (p) => box(p).locator(".drills-play");
export const stem = (p, s) => box(p).locator(`.drills-sound button[data-stem="${s}"]`);
export const repeats = (p, n) => box(p).locator(`.drills-repeats button[data-repeats="${n}"]`);
export const keyBtn = (p, k) => box(p).locator(`.drills-keys button[data-key="${k}"]`);
export const layout = (p) => p.evaluate(() => qa.layout());
export const cue = (p) => p.evaluate(() => qa.cue());
export async function open(p, url = SITE + L1) {
  await p.goto(url); await box(p).waitFor();
  await p.waitForFunction((s) => document.querySelector(s).drills, SEL);
  // the score and the keyboard chart have loaded, so the box has its final height
  await p.waitForFunction((s) => { const el = document.querySelector(s), i = el.querySelector(".drills-score img"); return i.complete && i.naturalWidth > 0 && el.querySelector(".keyboard svg"); }, SEL);
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(() => qa.watch());
}
export async function tempo(p, to) {
  for (;;) { const now = +(await box(p).locator(".drills-tempo-value").textContent()); if (now === to) return;
    await box(p).locator(`.drills-step[data-step="${now < to ? 1 : -1}"]`).click(); }
}
export const waitPassed = (p, n) => p.waitForFunction(([s, n]) => document.querySelectorAll(`${s} .drills-count-in-stop[data-passed]`).length === n, [SEL, n], { timeout: 60000 });
export const waitBlock = (p) => p.waitForFunction((s) => +document.querySelector(s).dataset.block >= 0, SEL, { timeout: 60000 });
export const waitState = (p, st, timeout = 60000) => p.waitForFunction(([s, st]) => document.querySelector(s).dataset.state === st, [SEL, st], { timeout });
export async function run(p, { stop = true } = {}) {
  await p.evaluate(() => { qa.log.length = 0; });
  await play(p).click();
  await waitBlock(p);
  const r = await p.evaluate(() => {
    const [piano, backing] = qa.starts.slice(-2), re = document.querySelector(qa.SEL).drills.render(), first = re.blocks[0].startSeconds;
    return { log: qa.log.slice(), first, clicks: qa.onsets(backing.buffer, first - 0.05), piano: qa.onsets(piano.buffer, first + 1)[0], sameStart: piano.when === backing.when };
  });
  if (stop) await play(p).click();
  return r;
}
export function analyse(r) {
  const all = r.log.filter((x) => x.state === "playing");
  const l = all.filter((x) => x.p > 0);
  const steps = l.filter((x, i) => !i || x.p !== l[i - 1].p);
  const late = steps.map((s, i) => Math.round((s.t - r.clicks[i]) * 1000));
  const full = l.find((x) => x.bar >= 100), before = l.filter((x) => x.bar < 100).at(-1);
  const barErr = Math.max(...l.filter((x) => x.bar < 100).map((x) => Math.abs(x.bar / 100 - x.t / r.first)));
  // was anything shown before the first click? (frames logged with no stop passed but a number or a non-empty bar)
  const early = all.filter((x) => x.p === 0 && (x.n || x.bar > 0.5)).length;
  return { first: r.first, clicks: r.clicks.length, clickTimes: r.clicks, passed: steps.map((s) => s.p).join(), numbers: steps.map((s) => s.n || "-").join(" "),
    cueMinusClickMs: late, fullAfterBeatOneMs: Math.round((full.t - r.first) * 1000), pianoOnset: r.piano, lastBeforeFull: before && +before.bar.toFixed(3),
    numberAtFull: full.n, maxBarError: +barErr.toFixed(4), shownBeforeFirstClick: early, sameStart: r.sameStart, frames: l.length,
    maxFrameGapMs: Math.round(Math.max(...l.slice(1).map((x, i) => x.wall - l[i].wall))) };
}
export const ok = (a) => a.numbers === "1 2 1 2 3 4" && a.passed === "1,2,3,4,5,6" && a.clicks === 6 && a.fullAfterBeatOneMs >= 0 && a.numberAtFull === "" && a.lastBeforeFull < 100;

// Centre of the number's room minus the centre of the white box, px.
export const offCentre = (l) => (l.number.left + l.number.right) / 2 - (l.panel.left + l.panel.right) / 2;
