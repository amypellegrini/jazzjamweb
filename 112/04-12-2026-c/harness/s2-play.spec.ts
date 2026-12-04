import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { S, SITE, ENGINE, LESSON, SCORES, box, btn, keyBtn, open, note, shot, setTempo, request, render, state, audio, record, seen, clockPast, checkCursor, type Cfg } from "./h";

const WT = `${S}/qa-a`;
const positionsOf = (key: string) => JSON.parse(readFileSync(`${WT}/src${SCORES}${key}.cursor.json`, "utf8")) as { x: number }[];
const gate = () => { let release!: () => void; const p = new Promise<void>((r) => (release = r)); return { p, release }; };
const CONTROLS = ".drills-keys button, .drills-step, .drills-repeats button";
const disabledCount = (page: Page) => box(page).locator(CONTROLS).evaluateAll((els) => els.filter((e) => (e as HTMLButtonElement).disabled).length);
const idle = (page: Page, timeout = 90_000) => expect(box(page)).toHaveAttribute("data-state", "idle", { timeout });
const playing = (page: Page, timeout = 60_000) => expect(box(page)).toHaveAttribute("data-state", "playing", { timeout });
const cfgs = (process.env.QA_CFG ? [process.env.QA_CFG] : ["a", "e"]) as Cfg[];
const both = (ids: string, fn: (cfg: Cfg) => void) => { for (const cfg of cfgs) fn(cfg); };

test.describe.configure({ mode: "default" });

test("S06 a rapid key switch settles on the last key", async ({ page }, info) => {
  await open(page, "a");
  await keyBtn(page, "Bb").click(); await keyBtn(page, "G").click(); await keyBtn(page, "D").click();
  await setTempo(page, 240); await btn(page, "1×").click();
  await record(page);
  await btn(page, "Play").click();
  await playing(page);
  expect(await request(page)).toEqual({ score: `${SCORES}D.musicxml`, tempo: 240, repeats: 1 });
  await expect(box(page).locator(".drills-chord")).toHaveText("D6");
  await expect(box(page).locator(".drills-score img")).toHaveAttribute("src", `${SCORES}D.svg`);
  await idle(page);
  const r = await checkCursor(page, positionsOf("D"));
  note(info, "S06", r);
});

test("S08 A: 240 bpm 1x, cursor against the clock", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240); await btn(page, "1×").click();
  await record(page);
  await btn(page, "Play").click();
  await playing(page);
  expect((await request(page)).tempo).toBe(240);
  await clockPast(page, 2.6);
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, "a-s08-playing-cursor");
  const a = await audio(page);
  expect(a.state).toBe("running"); expect(a.live).toBe(2); expect(a.gains).toEqual([1, 1]);
  await idle(page);
  const r = await checkCursor(page, positionsOf("C"));
  note(info, "S08", { ...r, audio: { state: a.state, live: a.live, gains: a.gains } });
});

both("S11", (cfg) => test(`S11 ${cfg} render failures are contained`, async ({ page }, info) => {
  await open(page, cfg);
  await setTempo(page, 240); await btn(page, "1×").click();
  const out: any[] = [];
  const cases: [string, string, (r: any) => Promise<void>][] = cfg === "a"
    ? [["score unreachable", `**${SCORES}C.musicxml`, (r) => r.abort()], ["score 500", `**${SCORES}F.musicxml`, (r) => r.fulfill({ status: 500, body: "boom" })], ["score 404", `**${SCORES}G.musicxml`, (r) => r.fulfill({ status: 404, body: "" })]]
    : [["engine unreachable", `${ENGINE}/drills/render*`, (r) => r.abort()], ["engine 500", `${ENGINE}/drills/render*`, (r) => r.fulfill({ status: 500, body: "boom" })], ["stem 404", `${ENGINE}/drills/stems/*`, (r) => r.fulfill({ status: 404, body: "" })], ["render answers 200 with rubbish", `${ENGINE}/drills/render*`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" })]];
  for (const [name, pattern, handler] of cases) {
    const key = pattern.match(/([A-G]b?)\.musicxml$/)?.[1];
    if (key) await keyBtn(page, key).click();
    await page.route(pattern, handler);
    await btn(page, "Play").click();
    await expect(box(page).locator(".drills-error")).toBeVisible({ timeout: 30000 });
    await expect(box(page).locator(".drills-error")).toHaveText("The drill's audio could not be loaded. Please try again.");
    await idle(page);
    expect(await disabledCount(page)).toBe(1); // only "Faster", at 240
    await expect(btn(page, "Play")).toBeVisible();
    const spinner = await box(page).locator(".drills-spinner").evaluate((e) => getComputedStyle(e).visibility + "/" + getComputedStyle(e).display + "/" + getComputedStyle(e).opacity);
    const a = await audio(page);
    expect(a.live).toBe(0);
    out.push({ name, spinner, live: a.live });
    if (name.includes("unreachable")) { await box(page).scrollIntoViewIfNeeded(); await shot(page, info, `${cfg}-s11-error`); }
    await page.unroute(pattern);
    // recovery
    await btn(page, "Play").click();
    await playing(page);
    await expect(box(page).locator(".drills-error")).toBeHidden();
    await btn(page, "Stop").click();
    await idle(page);
  }
  note(info, "S11", { cfg, out });
}));

both("S12", (cfg) => test(`S12 ${cfg} cursor arrives mid-run; failed positions are asked for again`, async ({ page }, info) => {
  // (1) positions held until 4 s into the run
  const g = gate(); let calls = 0;
  await page.route(`**${SCORES}C.cursor.json`, async (route) => { calls++; if (calls === 1) await g.p; await route.continue(); });
  await open(page, cfg);
  await setTempo(page, 240); // 4x default: 2 s count-in + 4 x 3 s
  await record(page);
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 4);
  const before = (await seen(page)).filter((s) => s.shown).length;
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s12-before-positions`);
  g.release();
  await expect(box(page).locator(".drills-cursor")).toBeVisible({ timeout: 3000 });
  const appearedAt = (await audio(page)).position;
  await shot(page, info, `${cfg}-s12-cursor-appeared-mid-run`);
  await idle(page);
  const all = await seen(page);
  const r = await render(page);
  const pos = positionsOf("C");
  const shown = all.filter((s) => s.shown && s.state === "playing");
  const firstShown = shown[0];
  // from its first appearance on, every block is shown at its own x inside its own span
  const after = r.blocks.filter((b: any) => b.startSeconds > firstShown.at);
  for (const b of after) {
    const mine = shown.filter((s) => Number(s.repeat) === b.repeat && Number(s.block) === b.index && s.at >= firstShown.at);
    expect(mine.length, `block ${b.repeat}:${b.index} shown`).toBeGreaterThan(0);
    for (const s of mine) expect(s.left).toBe(`${pos[b.index].x}%`);
    expect(mine[0].at - b.startSeconds).toBeLessThan(0.12);
  }
  expect(before).toBe(0);
  expect(after.length).toBeGreaterThan(20);
  await page.unroute(`**${SCORES}C.cursor.json`);

  // (2) first fetch of the positions fails; the next Play asks again, no key reselect
  const page2 = await page.context().newPage();
  let calls2 = 0;
  await page2.route(`**${SCORES}C.cursor.json`, async (route) => { calls2++; if (calls2 === 1) return route.abort(); await route.continue(); });
  await open(page2, cfg);
  await page2.waitForTimeout(500);
  expect(calls2).toBe(1);
  await setTempo(page2, 240); await btn(page2, "1×").click();
  await record(page2);
  await btn(page2, "Play").click();
  await playing(page2);
  await idle(page2);
  expect(calls2).toBe(2);
  const c = await checkCursor(page2, pos);
  note(info, "S12", { cfg, held: { shownBeforeRelease: before, cursorFirstShownAtSeconds: firstShown.at, releaseSeenAt: appearedAt, blocksFollowedAfter: after.length }, failedOnce: { fetches: calls2, firstRunAfterFailure: c } });
  await page2.close();
}));

test("S13 A: 240 bpm 4x counts its repeats and stops", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240);
  await record(page);
  await btn(page, "Play").click();
  await playing(page);
  await idle(page);
  const all = await seen(page);
  const statuses = all.map((s) => s.status).filter((s, i, a) => s && s !== a[i - 1]);
  expect(statuses.filter((s) => /^(Count-in|Repeat)/.test(s))).toEqual(["Count-in", "Repeat 1 of 4", "Repeat 2 of 4", "Repeat 3 of 4", "Repeat 4 of 4"]);
  const r = await render(page);
  const end = all.find((s) => s.state === "idle" && s.at > 1)!;
  expect(Math.abs(end.at - r.durationSeconds)).toBeLessThan(0.1);
  const c = await checkCursor(page, positionsOf("C"));
  expect(c.blocks).toBe(36);
  // no loop: still idle two seconds later, nothing restarted
  const srcBefore = (await audio(page)).sources;
  await page.waitForTimeout(2500);
  expect(await state(page)).toBe("idle");
  expect((await audio(page)).sources).toBe(srcBefore);
  await expect(btn(page, "Play")).toBeVisible();
  note(info, "S13", { statuses, endedAt: end.at, durationSeconds: r.durationSeconds, ...c });
});

both("S15", (cfg) => test(`S15 ${cfg} piano off before Play and mid-run`, async ({ page }, info) => {
  await open(page, cfg);
  await setTempo(page, 240); await btn(page, "1×").click();
  // before Play
  await btn(page, "Piano").click();
  await expect(btn(page, "Piano")).toHaveAttribute("aria-pressed", "false");
  await expect(box(page).locator(".drills-note")).toHaveAttribute("data-muted", "piano");
  await expect(box(page).locator('.drills-note [data-when="piano"]')).toBeVisible();
  await record(page);
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 2.5);
  const a1 = await audio(page);
  expect(a1.gains).toEqual([0, 1]); expect(a1.live).toBe(2);
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s15-piano-muted`);
  await idle(page);
  const c1 = await checkCursor(page, positionsOf("C"));
  // mid-run
  await btn(page, "Piano").click();
  await expect(btn(page, "Piano")).toHaveAttribute("aria-pressed", "true");
  await btn(page, "4×").click();
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 3);
  expect((await audio(page)).gains).toEqual([1, 1]);
  const p0 = (await audio(page)).position;
  await btn(page, "Piano").click();
  const a2 = await audio(page);
  expect(a2.gains).toEqual([0, 1]);
  await page.waitForTimeout(1000);
  const a3 = await audio(page);
  expect(a3.position - p0).toBeGreaterThan(0.9); expect(a3.live).toBe(2); expect(a3.gains).toEqual([0, 1]);
  await expect(box(page).locator(".drills-cursor")).toBeVisible();
  await btn(page, "Piano").click();
  expect((await audio(page)).gains).toEqual([1, 1]);
  await btn(page, "Stop").click();
  note(info, "S15", { cfg, beforePlay: a1.gains, cursor: c1, midRun: a2.gains, clockAdvancedSeconds: a3.position - p0 });
}));

both("S16", (cfg) => test(`S16 ${cfg} backing off mid-run and before Play`, async ({ page }, info) => {
  await open(page, cfg);
  await setTempo(page, 240);
  // mid-run, after the count-in
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 3);
  await btn(page, "Backing").click();
  const mid = await audio(page);
  expect(mid.gains).toEqual([1, 0]);
  await expect(box(page).locator(".drills-note")).toHaveAttribute("data-muted", "backing");
  await expect(box(page).locator('.drills-note [data-when="backing"]')).toHaveText("Drums muted");
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s16-drums-muted`);
  await page.waitForTimeout(700);
  const mid2 = await audio(page);
  expect(mid2.live).toBe(2); expect(mid2.position).toBeGreaterThan(mid.position + 0.6);
  await btn(page, "Stop").click();
  // before Play: the count-in still sounds, then silence from the first block
  await expect(btn(page, "Backing")).toHaveAttribute("aria-pressed", "false");
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 0.6);
  const during = await audio(page);
  expect(during.position).toBeLessThan(1.9);
  expect(during.gains).toEqual([1, 1]);
  await clockPast(page, 2.06);
  const after = await audio(page);
  expect(after.gains).toEqual([1, 0]);
  // muted during the count-in: held to its end, then silent
  await btn(page, "Stop").click();
  await btn(page, "Backing").click();
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 0.5);
  await btn(page, "Backing").click();
  const held = await audio(page);
  expect(held.position).toBeLessThan(1.9); expect(held.gains).toEqual([1, 1]);
  await clockPast(page, 2.06);
  const released = await audio(page);
  expect(released.gains).toEqual([1, 0]);
  await btn(page, "Stop").click();
  note(info, "S16", { cfg, midRun: { at: mid.position, gains: mid.gains }, fromStart: { duringCountIn: [during.position, during.gains], afterCountIn: [after.position, after.gains] }, mutedDuringCountIn: { held: [held.position, held.gains], after: [released.position, released.gains] } });
}));

test("S17 A: both off, then back on mid-run", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240);
  await btn(page, "Play").click();
  await playing(page);
  await clockPast(page, 2.5);
  await btn(page, "Piano").click(); await btn(page, "Backing").click();
  const off = await audio(page);
  expect(off.gains).toEqual([0, 0]);
  await expect(box(page).locator(".drills-note")).toHaveAttribute("data-muted", "both");
  await expect(box(page).locator('.drills-note [data-when="both"]')).toBeVisible();
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, "a-s17-both-muted");
  await page.waitForTimeout(800);
  const still = await audio(page);
  expect(still.position).toBeGreaterThan(off.position + 0.7); expect(still.live).toBe(2);
  await expect(box(page).locator(".drills-cursor")).toBeVisible();
  await btn(page, "Piano").click(); await btn(page, "Backing").click();
  const on = await audio(page);
  expect(on.gains).toEqual([1, 1]);
  await expect(box(page).locator(".drills-note")).toHaveAttribute("data-muted", "");
  await btn(page, "Stop").click();
  note(info, "S17", { off: off.gains, clockAdvanced: still.position - off.position, on: on.gains });
});

both("S18", (cfg) => test(`S18 ${cfg} key, tempo and repeats locked while loading and playing`, async ({ page }, info) => {
  const g = gate();
  const pattern = cfg === "a" ? `**${SCORES}C.musicxml` : `${ENGINE}/drills/render*`;
  await page.route(pattern, async (route) => { await g.p; await route.continue(); });
  await open(page, cfg);
  await setTempo(page, 240);
  const snapshot = () => box(page).evaluate((el: any) => ({ key: el.querySelector(".drills-keys [aria-pressed=true]").dataset.key, tempo: el.querySelector(".drills-tempo-value").textContent, repeats: el.querySelector(".drills-repeats [aria-pressed=true]").dataset.repeats, chord: el.querySelector(".drills-chord").textContent, src: el.querySelector(".drills-score img").getAttribute("src") }));
  const before = await snapshot();
  const poke = async () => {
    for (const sel of ['.drills-keys button[data-key="F"]', '.drills-step[data-step="-1"]', '.drills-step[data-step="1"]', '.drills-repeats button[data-repeats="8"]']) {
      await box(page).locator(sel).click({ force: true });
      await box(page).locator(sel).dispatchEvent("click");
      await box(page).locator(sel).evaluate((b: HTMLElement) => { b.focus(); b.click(); });
    }
    await page.keyboard.press("Enter"); await page.keyboard.press("Space"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowRight");
  };
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "loading");
  const spinner = await box(page).locator(".drills-spinner").evaluate((e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return { display: s.display, visibility: s.visibility, opacity: s.opacity, w: r.width, h: r.height, animation: s.animationName }; });
  expect(await disabledCount(page)).toBe(17);
  await expect(btn(page, "Stop")).toBeEnabled();
  await expect(btn(page, "Piano")).toBeEnabled(); await expect(btn(page, "Backing")).toBeEnabled();
  await expect(box(page).locator(".drills-status-text")).toHaveText("Preparing the audio…");
  await poke();
  expect(await snapshot()).toEqual(before);
  expect(await state(page)).toBe("loading");
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s18-preparing-locked`);
  g.release();
  await playing(page);
  expect(await disabledCount(page)).toBe(17);
  await poke();
  expect(await snapshot()).toEqual(before);
  expect(await state(page)).toBe("playing");
  // sound toggles live while playing
  await btn(page, "Piano").click(); expect((await audio(page)).gains[0]).toBe(0); await btn(page, "Piano").click();
  await shot(page, info, `${cfg}-s18-playing-locked`);
  expect(await request(page)).toEqual({ score: `${SCORES}C.musicxml`, tempo: 240, repeats: 4 });
  await btn(page, "Stop").click();
  await idle(page);
  expect(await disabledCount(page)).toBe(1); // "Faster" at 240
  expect(await snapshot()).toEqual(before);
  await keyBtn(page, "F").click();
  expect((await snapshot()).key).toBe("F");
  note(info, "S18", { cfg, spinnerWhileLoading: spinner, lockedLoading: 17, lockedPlaying: 17, unchanged: before });
}));

test("S20/S21 Exercise box audio and the drill stop each other", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240);
  const ex = page.locator("article details.exercise");
  await ex.locator("summary").click();
  const exAudio = ex.locator("audio");
  await expect(exAudio).toHaveCount(1);
  const st = () => exAudio.evaluate((a: HTMLAudioElement) => ({ paused: a.paused, t: a.currentTime }));
  await exAudio.evaluate((a: HTMLAudioElement) => a.play());
  await expect.poll(async () => (await st()).t).toBeGreaterThan(0.3);
  expect((await st()).paused).toBe(false);
  await ex.scrollIntoViewIfNeeded();
  await shot(page, info, "a-s20-exercise-audio-playing");
  await btn(page, "Play").click();
  await playing(page);
  const s20 = await st();
  expect(s20.paused).toBe(true);
  await page.waitForTimeout(500);
  expect((await st()).t).toBe(s20.t);
  await shot(page, info, "a-s20-drill-started-exercise-paused");
  // S21
  await clockPast(page, 2.5);
  expect((await audio(page)).live).toBe(2);
  await exAudio.evaluate((a: HTMLAudioElement) => a.play());
  await idle(page, 3000);
  const a21 = await audio(page);
  expect(a21.live).toBe(0);
  await expect.poll(async () => (await st()).paused).toBe(false);
  await expect(btn(page, "Play")).toBeVisible();
  await expect(box(page).locator(".drills-cursor")).toBeHidden();
  await shot(page, info, "a-s21-exercise-audio-stopped-drill");
  // the other notated examples on the page stop a drill too, and are stopped by it
  const other = page.locator("article figure audio").first();
  await exAudio.evaluate((a: HTMLAudioElement) => a.pause());
  await btn(page, "Play").click(); await playing(page);
  await other.evaluate((a: HTMLAudioElement) => a.play());
  await idle(page, 3000);
  await btn(page, "Play").click(); await playing(page);
  expect(await other.evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  await btn(page, "Stop").click();
  note(info, "S20", { exercisePausedAt: s20.t }); note(info, "S21", { liveSourcesAfter: a21.live });
});

both("S22", (cfg) => test(`S22 ${cfg} read-along narration and a drill, both orders`, async ({ page }, info) => {
  await open(page, cfg);
  await setTempo(page, 240);
  const listen = page.locator("#listen");
  await expect(listen).toBeVisible({ timeout: 15000 });
  const voice = page.locator("body > audio[hidden]");
  const vs = () => voice.evaluate((a: HTMLAudioElement) => ({ paused: a.paused, t: a.currentTime, src: a.currentSrc.split("/").pop() }));
  // narration first, then the drill
  await listen.click();
  await expect(listen).toHaveText("❚❚ Pause");
  await expect.poll(async () => (await vs()).t, { timeout: 15000 }).toBeGreaterThan(0.3);
  await btn(page, "Play").click();
  await playing(page);
  const v1 = await vs();
  expect(v1.paused).toBe(true);
  await expect(listen).toHaveText("▶ Listen");
  await page.waitForTimeout(600);
  expect((await vs()).t).toBe(v1.t);
  expect((await audio(page)).live).toBe(2);
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s22-drill-paused-narration`);
  // drill playing, then the narration (resume)
  await clockPast(page, 2.3);
  await listen.click();
  await idle(page, 3000);
  await expect(listen).toHaveText("❚❚ Pause");
  await expect.poll(async () => (await vs()).paused).toBe(false);
  const t0 = (await vs()).t;
  await expect.poll(async () => (await vs()).t).toBeGreaterThan(t0 + 0.2);
  expect((await audio(page)).live).toBe(0);
  await shot(page, info, `${cfg}-s22-narration-stopped-drill`);
  // one click pauses the narration again
  await listen.click();
  await expect(listen).toHaveText("▶ Listen");
  expect((await vs()).paused).toBe(true);
  // fresh page: drill first, narration started from scratch
  const p2 = await page.context().newPage();
  await open(p2, cfg);
  await setTempo(p2, 240);
  await expect(p2.locator("#listen")).toBeVisible({ timeout: 15000 });
  await btn(p2, "Play").click(); await playing(p2);
  await p2.locator("#listen").click();
  await idle(p2, 3000);
  await expect.poll(() => p2.locator("body > audio[hidden]").evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 0.2), { timeout: 15000 }).toBe(true);
  expect((await audio(p2)).live).toBe(0);
  // and the drill takes over again
  await btn(p2, "Play").click(); await playing(p2);
  expect(await p2.locator("body > audio[hidden]").evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);
  await expect(p2.locator("#listen")).toHaveText("▶ Listen");
  await btn(p2, "Stop").click();
  await p2.close();
  note(info, "S22", { cfg, narration: v1.src, pausedAt: v1.t, bothOrders: "one player at a time" });
}));

both("S27", (cfg) => test(`S27 ${cfg} eight-beat count-in at 60, 120, 240`, async ({ page }, info) => {
  test.setTimeout(240_000);
  await open(page, cfg);
  await btn(page, "1×").click();
  const out: any[] = [];
  for (const tempo of [240, 120, 60]) {
    await setTempo(page, tempo);
    await record(page);
    await btn(page, "Play").click();
    await playing(page);
    const r = await render(page);
    expect(r.countInBeats).toBe(8);
    expect(r.blocks[0].startSeconds).toBeCloseTo((8 * 60) / tempo, 6);
    await clockPast(page, 0.3);
    await expect(box(page).locator(".drills-status-text")).toHaveText("Count-in");
    await expect(box(page).locator(".drills-cursor")).toBeHidden();
    if (tempo === 60) { await box(page).scrollIntoViewIfNeeded(); await shot(page, info, `${cfg}-s27-count-in-60`); }
    await clockPast(page, r.blocks[0].startSeconds + 0.3, 30000);
    await expect(box(page).locator(".drills-cursor")).toBeVisible();
    const all = await seen(page);
    const firstShown = all.filter((s) => s.shown)[0];
    expect(firstShown.at).toBeGreaterThanOrEqual(r.blocks[0].startSeconds - 0.001);
    expect(firstShown.at - r.blocks[0].startSeconds).toBeLessThan(0.12);
    expect(firstShown.block).toBe("0");
    expect(all.filter((s) => s.shown && s.at < r.blocks[0].startSeconds - 0.001)).toEqual([]);
    const countInStatus = all.filter((s) => s.status === "Count-in" && s.state === "playing");
    expect(countInStatus.length).toBeGreaterThan(0);
    out.push({ tempo, countInBeats: r.countInBeats, firstBlock: r.blocks[0].startSeconds, cursorFirstShownAt: firstShown.at });
    await btn(page, "Stop").click();
    await idle(page);
  }
  note(info, "S27", { cfg, out });
}));

both("S30", (cfg) => test(`S30 ${cfg} a stopped run's late render cannot touch the new run`, async ({ page }, info) => {
  test.setTimeout(180_000);
  const g = gate(); let held = 0;
  if (cfg === "a") await page.route(`**${SCORES}C.musicxml`, async (route) => { if (++held === 1) await g.p; await route.continue(); });
  else await page.route(`${ENGINE}/drills/render*tempo=60*`, async (route) => { held++; const response = await route.fetch({ timeout: 60000 }); await g.p; await route.fulfill({ response }); });
  await open(page, cfg);
  // 4x (default), 60 bpm (default): Play, Stop at once
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "loading");
  await btn(page, "Stop").click();
  await idle(page);
  await setTempo(page, 240);
  if (cfg === "e") await page.waitForTimeout(8000); // let the 60 bpm render finish on the engine, held at the door
  await btn(page, "Play").click();
  await playing(page);
  if (cfg === "e") expect(held).toBe(1);
  await clockPast(page, 0.4);
  g.release(); // the stale 60 bpm render lands now, with the 240 bpm run in its count-in
  await page.waitForTimeout(600);
  await clockPast(page, 2.3);
  const before = await audio(page);
  await btn(page, "Backing").click();
  const after = await audio(page);
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s30-backing-off-after-count-in`);
  expect(before.gains).toEqual([1, 1]);
  expect(after.position).toBeLessThan(4);
  expect(after.gains).toEqual([1, 0]);
  expect(after.live).toBe(2);
  const r = await render(page);
  expect(r.blocks[0].startSeconds).toBe(2);
  expect((await request(page)).tempo).toBe(240);
  await page.waitForTimeout(1500);
  const later = await audio(page);
  expect(later.gains).toEqual([1, 0]); expect(later.live).toBe(2);
  await expect(box(page).locator(".drills-status-text")).toHaveText(/Repeat \d of 4/);
  await btn(page, "Stop").click();
  // and with Backing already off before the second Play: held through 2 s, not 8 s
  await btn(page, "Play").click(); await playing(page);
  await clockPast(page, 2.08);
  const again = await audio(page);
  expect(again.gains).toEqual([1, 0]);
  await btn(page, "Stop").click();
  note(info, "S30", { cfg, mutedAt: after.position, gainsBefore: before.gains, gainsAfter: after.gains, liveSources: after.live, sourcesEverCreated: after.sources, secondRunAt: [again.position, again.gains] });
}));

test("S30b E: a stopped run's late *stems* cannot touch the new run", async ({ page }, info) => {
  test.setTimeout(180_000);
  const g = gate(); let held = 0;
  await page.route(`${ENGINE}/drills/stems/*60bpm*`, async (route) => { held++; await g.p; await route.continue(); });
  await open(page, "e");
  const stemAsked = page.waitForRequest(`${ENGINE}/drills/stems/*60bpm*`, { timeout: 60000 });
  await btn(page, "Play").click();
  await stemAsked; // the 60 bpm render has answered and its stems are in flight
  expect(await state(page)).toBe("loading");
  await btn(page, "Stop").click();
  await idle(page);
  await setTempo(page, 240);
  await btn(page, "Play").click(); await playing(page);
  await clockPast(page, 0.4);
  g.release();
  await page.waitForTimeout(800);
  await clockPast(page, 2.3);
  await btn(page, "Backing").click();
  const after = await audio(page);
  expect(after.position).toBeLessThan(4);
  expect(after.gains).toEqual([1, 0]); expect(after.live).toBe(2); expect(after.sources).toBe(2);
  expect((await render(page)).blocks[0].startSeconds).toBe(2);
  await btn(page, "Stop").click();
  note(info, "S30b", { heldStemRequests: held, mutedAt: after.position, gains: after.gains, live: after.live, sourcesEverCreated: after.sources });
});

both("S39", (cfg) => test(`S39 ${cfg} Stop while the audio is being prepared`, async ({ page }, info) => {
  test.setTimeout(180_000);
  const g = gate(); const stems: string[] = [];
  if (cfg === "a") await page.route(`**${SCORES}Ab.musicxml`, async (route) => { await g.p; await route.continue(); });
  page.on("request", (r) => { if (r.url().includes("/drills/stems/")) stems.push(r.url().split("/").pop()!); });
  await open(page, cfg);
  await keyBtn(page, "Ab").click();
  await setTempo(page, 95); await btn(page, "8×").click(); // a render nobody has asked for yet
  const landed = cfg === "e" ? page.waitForResponse((r) => r.url().includes("/drills/render") && r.url().includes("tempo=95"), { timeout: 90000 }) : null;
  const t0 = Date.now();
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "loading");
  await page.waitForTimeout(1000);
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, `${cfg}-s39-preparing`);
  await btn(page, "Stop").click();
  expect(await state(page)).toBe("idle");
  await expect(btn(page, "Play")).toBeVisible();
  expect(await disabledCount(page)).toBe(0);
  await expect(box(page).locator(".drills-status-text")).toHaveText("");
  const spinner = await box(page).locator(".drills-spinner").evaluate((e) => { const s = getComputedStyle(e); return s.display + "/" + s.visibility + "/" + s.opacity; });
  let renderSeconds: number | null = null;
  if (landed) { await landed; renderSeconds = (Date.now() - t0) / 1000; } else g.release();
  await page.waitForTimeout(1500);
  const a = await audio(page);
  expect(await state(page)).toBe("idle");
  expect(a.sources).toBe(0); expect(a.live).toBe(0);
  await expect(box(page).locator(".drills-error")).toBeHidden();
  await shot(page, info, `${cfg}-s39-stopped-idle`);
  // new settings, new run
  await keyBtn(page, "C").click(); await setTempo(page, 240); await btn(page, "1×").click();
  await record(page);
  await btn(page, "Play").click(); await playing(page);
  expect(await request(page)).toEqual({ score: `${SCORES}C.musicxml`, tempo: 240, repeats: 1 });
  expect((await audio(page)).live).toBe(2);
  await idle(page);
  const c = await checkCursor(page, positionsOf("C"));
  note(info, "S39", { cfg, spinnerAfterStop: spinner, lateRenderLandedAfterSeconds: renderSeconds, sourcesStartedByStoppedRun: a.sources, stemsFetchedForStoppedRun: stems.filter((s) => s.includes("95bpm")), nextRun: c });
}));

// ---- S40 and the fix's neighbours (a4ac4bc). "Own player" = the example's <audio> element: play()/pause()
// on it fire the same media events as its native controls; S47 also presses the native play button by mouse.
const readAlongOnExample = async (page: Page) => {
  const listen = page.locator("#listen");
  await expect(listen).toBeVisible({ timeout: 15000 });
  await listen.click();
  await expect(listen).toHaveText("❚❚ Pause");
  const fig = page.locator("article figure:has(audio)").first();
  const figAudio = fig.locator("audio");
  await fig.locator("figcaption").click({ position: { x: 5, y: 5 } });
  await expect.poll(() => figAudio.evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 0.2), { timeout: 10000 }).toBe(true);
  await expect(fig).toHaveClass(/reading/);
  return { listen, fig, figAudio };
};
const paused = (l: any) => l.evaluate((a: HTMLAudioElement) => a.paused);
const readalongOn = (page: Page) => page.evaluate(() => document.body.classList.contains("readalong"));

test("S40 read-along on an example, paused by a drill, resumed with the example's own controls", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240);
  const { listen, fig, figAudio } = await readAlongOnExample(page);
  await btn(page, "Play").click(); await playing(page);
  expect(await paused(figAudio)).toBe(true);
  await expect(listen).toHaveText("▶ Listen");
  // the student presses play on the example's own controls
  await figAudio.evaluate((a: HTMLAudioElement) => a.play());
  await idle(page, 3000);
  expect((await audio(page)).live).toBe(0);
  await expect.poll(() => figAudio.evaluate((a: HTMLAudioElement) => !a.paused)).toBe(true);
  await page.waitForTimeout(300);
  const label = await listen.textContent();
  const readalong = await readalongOn(page);
  await shot(page, info, "a-s40-listen-label-while-readalong-plays");
  await listen.click();
  const afterOne = { label: await listen.textContent(), paused: await paused(figAudio) };
  await shot(page, info, "a-s40-after-one-click");
  await listen.click();
  await page.waitForTimeout(200);
  const afterTwo = { label: await listen.textContent(), paused: await paused(figAudio), reading: await fig.evaluate((f) => f.classList.contains("reading")) };
  note(info, "S40", { labelWhileExamplePlaysInReadAlong: label, readalong, afterOneClick: afterOne, afterTwoClicks: afterTwo });
  expect(label).toBe("❚❚ Pause");
  expect(readalong).toBe(true);
  expect(afterOne).toEqual({ label: "▶ Listen", paused: true });
  expect(afterTwo).toEqual({ label: "❚❚ Pause", paused: false, reading: true });
});

test("S47 no drill: pause then resume an example with its own player during read-along", async ({ page }, info) => {
  const run = async (cfg: "a" | "m", mouse: boolean) => {
    const p = await page.context().newPage();
    await open(p, cfg, LESSON).catch(() => {});
    const { listen, figAudio } = await readAlongOnExample(p);
    const playingLabel = await listen.textContent();
    await figAudio.evaluate((a: HTMLAudioElement) => a.pause());
    await p.waitForTimeout(200);
    const pausedLabel = await listen.textContent();
    if (mouse) {
      // the native play button sits at the left of Chromium's control bar
      await figAudio.scrollIntoViewIfNeeded();
      const b = (await figAudio.boundingBox())!;
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
    } else await figAudio.evaluate((a: HTMLAudioElement) => a.play());
    await expect.poll(() => paused(figAudio), { timeout: 3000 }).toBe(false).catch(() => {});
    await p.waitForTimeout(300);
    const resumed = { label: await listen.textContent(), paused: await paused(figAudio), readalong: await readalongOn(p) };
    if (cfg === "a") await shot(p, info, `a-s47-resumed-${mouse ? "mouse" : "play"}`);
    await listen.click();
    const afterOne = { label: await listen.textContent(), paused: await paused(figAudio) };
    await p.close();
    return { playingLabel, pausedLabel, resumed, afterOne };
  };
  const head = await run("a", false);
  const headMouse = await run("a", true);
  const main = await run("m", false);
  note(info, "S47", { head, headMouse, mainForComparison: main });
  for (const r of [head, headMouse]) {
    expect(r.playingLabel).toBe("❚❚ Pause");
    expect(r.pausedLabel).toBe("▶ Listen");
    expect(r.resumed).toEqual({ label: "❚❚ Pause", paused: false, readalong: true });
    expect(r.afterOne).toEqual({ label: "▶ Listen", paused: true });
  }
});

test("S48 an example played alone, read-along never started", async ({ page }, info) => {
  await open(page, "a");
  const listen = page.locator("#listen");
  await expect(listen).toBeVisible({ timeout: 15000 });
  const fig = page.locator("article figure:has(audio)").first(), figAudio = fig.locator("audio");
  await figAudio.evaluate((a: HTMLAudioElement) => a.play());
  await expect.poll(() => figAudio.evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 0.2), { timeout: 10000 }).toBe(true);
  const whilePlaying = { label: await listen.textContent(), readalong: await readalongOn(page), reading: await page.locator(".reading").count() };
  await shot(page, info, "a-s48-example-alone-label");
  await figAudio.evaluate((a: HTMLAudioElement) => a.pause());
  await figAudio.evaluate((a: HTMLAudioElement) => a.play());
  await page.waitForTimeout(300);
  const afterPauseResume = { label: await listen.textContent(), readalong: await readalongOn(page) };
  // the drill and the example still keep one player at a time; the label is untouched
  await setTempo(page, 240);
  await btn(page, "Play").click(); await playing(page);
  const withDrill = { label: await listen.textContent(), examplePaused: await paused(figAudio) };
  await btn(page, "Stop").click(); await idle(page, 3000);
  // a first click on Listen starts read-along from the top
  await listen.click();
  await page.waitForTimeout(500);
  const firstClick = { label: await listen.textContent(), readalong: await readalongOn(page), exampleStopped: await paused(figAudio), voicePlaying: await page.locator("body > audio[hidden]").evaluate((a: HTMLAudioElement) => !a.paused) };
  note(info, "S48", { whilePlaying, afterPauseResume, withDrill, firstClick });
  expect(whilePlaying).toEqual({ label: "▶ Listen", readalong: false, reading: 0 });
  expect(afterPauseResume).toEqual({ label: "▶ Listen", readalong: false });
  expect(withDrill).toEqual({ label: "▶ Listen", examplePaused: true });
  expect(firstClick).toEqual({ label: "❚❚ Pause", readalong: true, exampleStopped: true, voicePlaying: true });
});

test("S49 an example played after read-along has run to the end", async ({ page }, info) => {
  test.setTimeout(180_000);
  await open(page, "a");
  const listen = page.locator("#listen");
  await expect(listen).toBeVisible({ timeout: 15000 });
  await listen.click();
  await expect(listen).toHaveText("❚❚ Pause");
  // jump to the last item read-along visits, then skip each playing item to its last moments until it finishes
  const lastTag = await page.evaluate(() => {
    const art = document.querySelector("article")!;
    const items = [...art.querySelectorAll(":scope > :is(h1, h2, h3, p, aside, figure)")].flatMap((el) => (el.tagName === "ASIDE" ? [el, ...el.querySelectorAll("figure")] : [el]));
    const last = items.at(-1)! as HTMLElement;
    (last.querySelector("figcaption") || last).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return last.tagName;
  });
  const items: string[] = [];
  for (let i = 0; i < 120 && (await readalongOn(page)); i++) {
    const r = await page.evaluate(() => {
      const el = [...document.querySelectorAll("audio")].find((a) => !a.paused && a.duration > 0) as HTMLAudioElement | undefined;
      if (el && el.currentTime < el.duration - 0.5) el.currentTime = el.duration - 0.3;
      return document.querySelector(".reading")?.tagName ?? null;
    });
    if (r && items.at(-1) !== r) items.push(r);
    await page.waitForTimeout(250);
  }
  const atEnd = { label: await listen.textContent(), readalong: await readalongOn(page), reading: await page.locator(".reading").count() };
  expect(atEnd).toEqual({ label: "▶ Listen", readalong: false, reading: 0 });
  // now an example is played by hand
  const fig = page.locator("article figure:has(audio)").first(), figAudio = fig.locator("audio");
  await figAudio.evaluate((a: HTMLAudioElement) => { a.currentTime = 0; return a.play(); });
  await expect.poll(() => figAudio.evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 0.2), { timeout: 10000 }).toBe(true);
  const whilePlaying = { label: await listen.textContent(), readalong: await readalongOn(page), reading: await page.locator(".reading").count() };
  await shot(page, info, "a-s49-example-after-readalong-ended");
  await figAudio.evaluate((a: HTMLAudioElement) => a.pause());
  await figAudio.evaluate((a: HTMLAudioElement) => a.play());
  await page.waitForTimeout(300);
  const afterPauseResume = await listen.textContent();
  await listen.click();
  await page.waitForTimeout(500);
  const restart = { label: await listen.textContent(), readalong: await readalongOn(page), exampleStopped: await paused(figAudio), firstReading: await page.evaluate(() => { const r = document.querySelector(".reading"); const art = document.querySelector("article")!; return r === art.querySelector(":scope > :is(h1, h2, h3, p, aside, figure)"); }) };
  note(info, "S49", { lastItem: lastTag, skippedThrough: items, atEnd, whilePlaying, afterPauseResume, restart });
  expect(whilePlaying).toEqual({ label: "▶ Listen", readalong: false, reading: 0 });
  expect(afterPauseResume).toBe("▶ Listen");
  expect(restart).toEqual({ label: "❚❚ Pause", readalong: true, exampleStopped: true, firstReading: true });
});

test("S50 read-along paused with the button, then resumed with the example's own player", async ({ page }, info) => {
  await open(page, "a");
  const { listen, fig, figAudio } = await readAlongOnExample(page);
  await listen.click();
  const afterButton = { label: await listen.textContent(), paused: await paused(figAudio) };
  await figAudio.evaluate((a: HTMLAudioElement) => a.play());
  await page.waitForTimeout(300);
  const resumed = { label: await listen.textContent(), paused: await paused(figAudio), readalong: await readalongOn(page) };
  await shot(page, info, "a-s50-button-pause-then-own-player");
  await listen.click();
  const afterOne = { label: await listen.textContent(), paused: await paused(figAudio) };
  // resumed once more by its own player, read-along carries on to the next item when the example ends
  await figAudio.evaluate((a: HTMLAudioElement) => a.play());
  await page.waitForTimeout(200);
  const idx = await page.evaluate(() => [...document.querySelectorAll("article *")].indexOf(document.querySelector(".reading")!));
  await figAudio.evaluate((a: HTMLAudioElement) => (a.currentTime = a.duration - 0.2));
  await expect.poll(() => fig.evaluate((f) => f.classList.contains("reading")), { timeout: 5000 }).toBe(false);
  await page.waitForTimeout(300);
  const next = { label: await listen.textContent(), readalong: await readalongOn(page), movedOn: await page.evaluate((i) => [...document.querySelectorAll("article *")].indexOf(document.querySelector(".reading")!) > i, idx) };
  note(info, "S50", { afterButton, resumed, afterOne, next });
  expect(afterButton).toEqual({ label: "▶ Listen", paused: true });
  expect(resumed).toEqual({ label: "❚❚ Pause", paused: false, readalong: true });
  expect(afterOne).toEqual({ label: "▶ Listen", paused: true });
  expect(next).toEqual({ label: "❚❚ Pause", readalong: true, movedOn: true });
});

test("S41 a run that ended and is ringing out is stopped by the next player", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240); await btn(page, "1×").click();
  await btn(page, "Play").click(); await playing(page); await idle(page);
  const ringing = await audio(page);
  // exercise audio during the ring-out
  const exAudio = page.locator("article details.exercise audio");
  await page.locator("article details.exercise summary").click();
  await exAudio.evaluate((a: HTMLAudioElement) => a.play());
  await page.waitForTimeout(200);
  const afterEx = await audio(page);
  expect(afterEx.live).toBe(0);
  await exAudio.evaluate((a: HTMLAudioElement) => a.pause());
  // Play again during the ring-out: never more than one pair sounding
  await btn(page, "Play").click(); await playing(page); await idle(page);
  const ringing2 = await audio(page);
  await page.evaluate(() => { const w = window as any; w.__maxLive = 0; w.__poll = setInterval(() => { const n = w.__qa.sources.filter((s: any) => s.started !== null && s.stopped === null && !s.ended).length; w.__maxLive = Math.max(w.__maxLive, n); }, 5); });
  await btn(page, "Play").click(); await playing(page);
  await clockPast(page, 1);
  const maxLive = await page.evaluate(() => (window as any).__maxLive);
  expect(maxLive).toBeLessThanOrEqual(2);
  expect((await audio(page)).live).toBe(2);
  await btn(page, "Stop").click();
  expect((await audio(page)).live).toBe(0);
  note(info, "S41", { liveWhileRingingOut: ringing.live, afterExerciseAudio: afterEx.live, liveWhileRingingOut2: ringing2.live, maxLiveAcrossReplay: maxLive });
});

test("S42 rapid Play/Stop never doubles a run", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240);
  await page.evaluate(() => { const w = window as any; w.__maxLive = 0; setInterval(() => { const n = w.__qa.sources.filter((s: any) => s.started !== null && s.stopped === null && !s.ended).length; w.__maxLive = Math.max(w.__maxLive, n); }, 5); });
  const play = box(page).locator(".drills-play");
  await play.dblclick();
  await page.waitForTimeout(1200);
  const dbl = { state: await state(page), label: await play.textContent(), live: (await audio(page)).live };
  expect(dbl).toEqual({ state: "idle", label: "Play", live: 0 });
  // Play, Stop, Play inside one task
  await play.evaluate((b: HTMLElement) => { b.click(); b.click(); b.click(); });
  await playing(page);
  await clockPast(page, 0.5);
  const psp = { state: await state(page), label: await play.textContent(), live: (await audio(page)).live };
  expect(psp).toEqual({ state: "playing", label: "Stop", live: 2 });
  await play.click();
  // ten fast presses
  for (let i = 0; i < 10; i++) await play.click({ delay: 0 });
  await page.waitForTimeout(1500);
  const ten = { state: await state(page), label: await play.textContent(), live: (await audio(page)).live };
  expect(ten).toEqual({ state: "idle", label: "Play", live: 0 });
  // eleven: ends playing
  for (let i = 0; i < 11; i++) await play.click({ delay: 0 });
  await playing(page);
  await clockPast(page, 0.5);
  const eleven = { state: await state(page), label: await play.textContent(), live: (await audio(page)).live };
  expect(eleven).toEqual({ state: "playing", label: "Stop", live: 2 });
  const maxLive = await page.evaluate(() => (window as any).__maxLive);
  expect(maxLive).toBeLessThanOrEqual(2);
  await play.click();
  note(info, "S42", { dbl, psp, ten, eleven, maxLive });
});

test("S43 the next run carries the settings shown", async ({ page }, info) => {
  await open(page, "a");
  await setTempo(page, 240); await btn(page, "1×").click();
  await btn(page, "Play").click(); await playing(page);
  await btn(page, "Stop").click();
  await keyBtn(page, "Eb").click(); await setTempo(page, 100); await btn(page, "8×").click();
  await btn(page, "Play").click(); await playing(page);
  const r1 = await request(page);
  expect(r1).toEqual({ score: `${SCORES}Eb.musicxml`, tempo: 100, repeats: 8 });
  expect((await render(page)).blocks.length).toBe(72);
  expect((await render(page)).blocks[0].startSeconds).toBeCloseTo(4.8, 6);
  await btn(page, "Stop").click();
  // after a natural end
  await keyBtn(page, "A").click(); await setTempo(page, 240); await btn(page, "1×").click();
  await btn(page, "Play").click(); await playing(page); await idle(page);
  await keyBtn(page, "Gb").click(); await setTempo(page, 200); await btn(page, "4×").click();
  await record(page);
  await btn(page, "Play").click(); await playing(page);
  const r2 = await request(page);
  expect(r2).toEqual({ score: `${SCORES}Gb.musicxml`, tempo: 200, repeats: 4 });
  await idle(page);
  const c = await checkCursor(page, positionsOf("Gb"));
  note(info, "S43", { afterStop: r1, afterNaturalEnd: r2, cursor: c });
});

test("S44 positions of an earlier key arriving late are not used", async ({ page }, info) => {
  const g = gate();
  await page.route(`**${SCORES}F.cursor.json`, async (route) => { await g.p; await route.continue(); });
  await open(page, "a");
  await keyBtn(page, "F").click();
  await keyBtn(page, "G").click();
  await setTempo(page, 240); await btn(page, "1×").click();
  g.release();
  await page.waitForTimeout(500);
  await record(page);
  await btn(page, "Play").click(); await playing(page); await idle(page);
  const f = positionsOf("F"), gpos = positionsOf("G");
  expect(JSON.stringify(f)).not.toBe(JSON.stringify(gpos));
  const c = await checkCursor(page, gpos);
  // and the held key itself, once selected again, uses its own
  await keyBtn(page, "F").click();
  await record(page);
  await btn(page, "Play").click(); await playing(page); await idle(page);
  const c2 = await checkCursor(page, f);
  note(info, "S44", { G: c, F: c2 });
});
