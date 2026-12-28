import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire("C:/Users/amyvp/jazzjam-workbench/.scratch/pqa-1228/qa-jazzjamweb-147/package.json");
export const { chromium } = require("@playwright/test");
export const course = require("./src/courses/block-chords/block-chords.11tydata.json");
export const SITE = "http://localhost:8147", AUTH = "http://localhost:8247";
export const L1 = "/courses/block-chords/building-block-chords/";
export const EV = "C:/Users/amyvp/jazzjam-workbench/.scratch/pqa-1228/work-147/ev/";
export const launch = () => chromium.launch({ args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--disable-audio-output"] });
export async function newPage(b, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  await page.route("https://plausible.io/**", (r) => r.fulfill({ body: "" }));
  await page.addInitScript(() => {
    window.qa = { starts: [], log: [] };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when) {
      qa.starts.push({ when, buffer: this.buffer, ctx: this.context }); return start.apply(this, arguments);
    };
    qa.watch = () => {
      const el = document.querySelector("article section.drills"), cue = el.querySelector(".drills-count-in");
      const rec = () => {
        const s = qa.starts.at(-1);
        qa.log.push({ state: el.dataset.state, block: el.dataset.block, wall: performance.now(),
          t: s ? s.ctx.currentTime - s.when : null, n: cue.querySelector(".drills-count-in-number").textContent,
          p: cue.querySelectorAll(".drills-count-in-stop[data-passed]").length,
          bar: parseFloat(cue.querySelector(".drills-count-in-fill").style.width || "0") });
      };
      new MutationObserver(rec).observe(cue, { subtree: true, childList: true, attributes: true, characterData: true });
    };
    // Onsets: 2 ms RMS windows; an onset rises over the threshold after 80 ms without one.
    qa.onsets = (buffer, until) => {
      const d = buffer.getChannelData(0), r = buffer.sampleRate, w = Math.round(r * 0.002), out = [];
      const env = []; for (let i = 0; i + w < Math.min(d.length, until * r); i += w) { let s = 0; for (let j = 0; j < w; j++) s += d[i + j] ** 2; env.push(Math.sqrt(s / w)); }
      const th = Math.max(...env) * 0.15; let last = -1;
      env.forEach((e, i) => { const t = (i * w) / r; if (e > th) { if (last < 0 || t - last > 0.08) out.push(+t.toFixed(3)); last = t; } });
      return out;
    };
  });
  return page;
}
export const box = (p) => p.locator("article section.drills");
export const btn = (p, name) => box(p).getByRole("button", { name, exact: true });
export async function open(p, url = SITE + L1) {
  await p.goto(url); await box(p).waitFor(); await p.waitForFunction(() => document.querySelector("article section.drills").drills);
  await p.evaluate(() => qa.watch());
}
export async function tempo(p, to) {
  for (;;) { const now = +(await box(p).locator(".drills-tempo-value").textContent()); if (now === to) return; await btn(p, now < to ? "Faster" : "Slower").click(); }
}
export async function run(p, { stop = true } = {}) {
  await p.evaluate(() => { qa.log.length = 0; });
  await btn(p, "Play").click();
  await p.waitForFunction(() => +document.querySelector("article section.drills").dataset.block >= 0, null, { timeout: 60000 });
  const r = await p.evaluate(() => {
    const [piano, backing] = qa.starts.slice(-2), re = document.querySelector("article section.drills").drills.render(), first = re.blocks[0].startSeconds;
    return { log: qa.log.slice(), first, clicks: qa.onsets(backing.buffer, first - 0.05), piano: qa.onsets(piano.buffer, first + 1)[0], sameStart: piano.when === backing.when };
  });
  if (stop) await btn(p, "Stop").click();
  return r;
}
export function analyse(r) {
  const l = r.log.filter((x) => x.state === "playing" && x.p > 0);
  const steps = l.filter((x, i) => !i || x.p !== l[i - 1].p);
  const late = steps.map((s, i) => Math.round((s.t - r.clicks[i]) * 1000));
  const full = l.find((x) => x.bar >= 100), before = l.filter((x) => x.bar < 100).at(-1);
  const barErr = Math.max(...l.filter((x) => x.bar < 100).map((x) => Math.abs(x.bar / 100 - x.t / r.first)));
  return { first: r.first, clicks: r.clicks, passed: steps.map((s) => s.p).join(), numbers: steps.map((s) => s.n || "-").join(" "), cueMinusClickMs: late,
    fullAfterBeatOneMs: Math.round((full.t - r.first) * 1000), pianoOnset: r.piano, lastBeforeFull: before && +before.bar.toFixed(1), numberAtFull: full.n, maxBarError: +barErr.toFixed(4), frames: l.length, maxFrameGapMs: Math.round(Math.max(...l.slice(1).map((x, i) => x.wall - l[i].wall))) };
}
