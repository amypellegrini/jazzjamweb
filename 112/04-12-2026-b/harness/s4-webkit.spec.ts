import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { S, SITE, ENGINE, LESSON, SCORES, box, btn, keyBtn, open, note, shot, setTempo, request, render, state, audio, record, seen, clockPast, checkCursor, type Cfg } from "./h";

const positionsOf = (key: string) => JSON.parse(readFileSync(`${S}/qa-jazzjamweb-112/src${SCORES}${key}.cursor.json`, "utf8"));
const gate = () => { let release!: () => void; const p = new Promise<void>((r) => (release = r)); return { p, release }; };

test("S31 the clock is woken inside the Play click, before the render answers @webkit", async ({ page }, info) => {
  const g = gate(); let landedAt = 0;
  await page.route(`**${SCORES}C.musicxml`, async (route) => { await g.p; landedAt = Date.now(); await route.continue(); });
  await open(page, "a");
  await setTempo(page, 240); await btn(page, "1×").click();
  // first Play ever: the context is made in the click
  await page.evaluate(() => ((window as any).__qa.forceSuspended = true));
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "loading");
  await page.waitForTimeout(2000);
  const during = await page.evaluate(() => { const q = (window as any).__qa, w = window as any; return { created: q.created, resumes: q.resumes, lastClick: w.__clicks.at(-1), realState: q.contexts[0] ? q.realState(q.contexts[0]) : null, now: q.contexts[0]?.currentTime }; });
  expect(during.created.length).toBe(1);
  expect(during.created[0].inClick).toBe(true);
  expect(during.resumes.length).toBeGreaterThanOrEqual(1);
  expect(during.resumes[0].inClick).toBe(true);
  expect(await state(page)).toBe("loading"); // the render has not answered yet: the wake did not wait for it
  g.release(); // only now does the render answer, two seconds after the click
  await expect(box(page)).toHaveAttribute("data-state", "playing");
  await page.evaluate(() => ((window as any).__qa.forceSuspended = false));
  await clockPast(page, 1);
  const a = await audio(page);
  expect(a.state).toBe("running");
  await btn(page, "Stop").click();
  // a later Play on a context that has gone to sleep (suspended for real): woken in that click too
  await page.evaluate(async () => { const q = (window as any).__qa; await q.contexts[0].suspend(); q.resumes.length = 0; });
  expect(await page.evaluate(() => (window as any).__qa.realState((window as any).__qa.contexts[0]))).toBe("suspended");
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "playing");
  const second = await page.evaluate(() => { const q = (window as any).__qa, w = window as any; return { resumes: q.resumes, lastClick: w.__clicks.at(-1) }; });
  expect(second.resumes[0].inClick).toBe(true);
  expect(second.resumes[0].stateBefore).toBe("suspended");
  await clockPast(page, 1);
  const b = await audio(page);
  expect(b.state).toBe("running"); expect(b.live).toBe(2);
  await btn(page, "Stop").click();
  note(info, "S31", { firstPlay: { contextCreatedInClick: during.created[0].inClick, resumeInClick: during.resumes[0].inClick, msAfterClick: Math.round(during.resumes[0].t - during.lastClick), activation: during.resumes[0].activation, realStateWhileHeld: during.realState, clockWhileHeld: during.now }, afterRealSuspend: { resumeInClick: second.resumes[0].inClick, stateBefore: second.resumes[0].stateBefore, thenState: b.state, clockAdvancing: b.position } });
});

for (const cfg of ["a", "e"] as Cfg[])
  test(`S45 ${cfg} core flow in WebKit @webkit`, async ({ page, browserName }, info) => {
    test.skip(browserName !== "webkit", "WebKit only; Chromium runs these as S08–S18");
    test.setTimeout(180_000);
    await open(page, cfg);
    await setTempo(page, 240); await btn(page, "1×").click();
    await record(page);
    await btn(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 60000 });
    expect(await request(page)).toEqual({ score: `${SCORES}C.musicxml`, tempo: 240, repeats: 1 });
    await clockPast(page, 2.6);
    const a = await audio(page);
    expect(a.state).toBe("running"); expect(a.live).toBe(2); expect(a.gains).toEqual([1, 1]);
    await box(page).scrollIntoViewIfNeeded();
    await shot(page, info, `${cfg}-s45-playing`);
    await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 30000 });
    const c = await checkCursor(page, positionsOf("C"));
    // mutes and Stop on a 4x run
    await btn(page, "4×").click();
    await btn(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 60000 });
    const locked = await box(page).locator(".drills-keys button, .drills-step, .drills-repeats button").evaluateAll((els) => els.filter((e) => (e as HTMLButtonElement).disabled).length);
    expect(locked).toBe(17);
    await clockPast(page, 2.5);
    await btn(page, "Piano").click();
    const p = await audio(page); expect(p.gains).toEqual([0, 1]);
    await btn(page, "Backing").click();
    const pb = await audio(page); expect(pb.gains).toEqual([0, 0]);
    await btn(page, "Piano").click();
    const bOnly = await audio(page); expect(bOnly.gains).toEqual([1, 0]);
    await page.waitForTimeout(700);
    const adv = await audio(page); expect(adv.position).toBeGreaterThan(bOnly.position + 0.6); expect(adv.live).toBe(2);
    await expect(box(page).locator(".drills-cursor")).toBeVisible();
    await btn(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    const stopped = await audio(page); expect(stopped.live).toBe(0);
    // backing off from the start: count-in held, then silent
    await btn(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 60000 });
    await clockPast(page, 0.5);
    const held = await audio(page); expect(held.gains).toEqual([1, 1]);
    await clockPast(page, 2.08);
    const rel = await audio(page); expect(rel.gains).toEqual([1, 0]);
    await btn(page, "Stop").click();
    note(info, "S45", { cfg, state: a.state, cursor: c, locked, gains: { pianoOff: p.gains, bothOff: pb.gains, backingOff: bOnly.gains }, countInHeld: [held.position, held.gains], afterCountIn: [rel.position, rel.gains] });
  });
