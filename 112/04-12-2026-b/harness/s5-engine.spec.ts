import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { S, ENGINE, SCORES, box, btn, keyBtn, open, note, shot, setTempo, request, render, audio, record, seen, clockPast, checkCursor } from "./h";

const positionsOf = (key: string) => JSON.parse(readFileSync(`${S}/qa-jazzjamweb-112/src${SCORES}${key}.cursor.json`, "utf8"));

async function run(page: any, info: any, id: string, key: string, tempo: number, repeats: string, blocks: number, shotName?: string) {
  const engine: string[] = [];
  page.on("request", (r: any) => r.url().startsWith(ENGINE) && engine.push(r.url().replace(ENGINE, "")));
  await open(page, "e");
  if (key !== "C") await keyBtn(page, key).click();
  await setTempo(page, tempo); await btn(page, repeats).click();
  await record(page);
  const t0 = Date.now();
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "loading");
  const spinner = await box(page).locator(".drills-spinner").evaluate((e: Element) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return [s.display, s.visibility, r.width, s.animationName]; });
  const locked = await box(page).locator(".drills-keys button, .drills-step, .drills-repeats button").evaluateAll((els: any[]) => els.filter((e) => e.disabled).length);
  expect(locked).toBe(17);
  expect(spinner[0]).not.toBe("none"); expect(spinner[2]).toBeGreaterThan(8);
  if (shotName) { await box(page).scrollIntoViewIfNeeded(); await shot(page, info, `e-${id.toLowerCase()}-preparing-spinner`); }
  await expect(box(page)).toHaveAttribute("data-state", "playing", { timeout: 90000 });
  const waited = (Date.now() - t0) / 1000;
  expect(await request(page)).toEqual({ score: `${SCORES}${key}.musicxml`, tempo, repeats: Number(repeats[0]) });
  const r = await render(page);
  expect(r.blocks.length).toBe(blocks);
  expect(r.stems.piano.startsWith(`${ENGINE}/drills/stems/`)).toBe(true);
  await clockPast(page, r.blocks[1].startSeconds + 0.05, 60000);
  const a = await audio(page);
  expect(a.state).toBe("running"); expect(a.live).toBe(2); expect(a.gains).toEqual([1, 1]);
  if (shotName) await shot(page, info, `e-${id.toLowerCase()}-${shotName}`);
  await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 120000 });
  const all = await seen(page);
  const end = all.find((s: any) => s.state === "idle" && s.at > 1);
  expect(Math.abs(end.at - r.durationSeconds)).toBeLessThan(0.1);
  const c = await checkCursor(page, positionsOf(key));
  const statuses = all.map((s: any) => s.status).filter((s: string, i: number, arr: string[]) => s && s !== arr[i - 1] && /^(Count|Repeat|Still)/.test(s));
  await page.waitForTimeout(1500);
  expect(await box(page).getAttribute("data-state")).toBe("idle"); // no loop
  note(info, id, { key, tempo, repeats, secondsUntilPlaying: waited, spinner, locked, ...c, endedAt: end.at, statuses: [...new Set(statuses)], engineRequests: engine.map((u) => u.slice(0, 60)) });
  return c;
}

test("S09 E: B♭ 120 bpm 4x, first render", async ({ page }, info) => {
  test.setTimeout(240_000);
  const c = await run(page, info, "S09", "Bb", 120, "4×", 36, "playing-cursor");
  expect(c.first).toBe(4);
});
test("S10 E: G♭ 200 bpm 1x", async ({ page }, info) => { test.setTimeout(240_000); await run(page, info, "S10", "Gb", 200, "1×", 9); });
test("S10 E: E 40 bpm 1x", async ({ page }, info) => { test.setTimeout(240_000); const c = await run(page, info, "S10", "E", 40, "1×", 9); expect(c.first).toBe(12); });
test("S14 E: C 240 bpm 8x", async ({ page }, info) => { test.setTimeout(240_000); await run(page, info, "S14", "C", 240, "8×", 72); });
test("S14 E: C 240 bpm 1x", async ({ page }, info) => { test.setTimeout(240_000); await run(page, info, "S14", "C", 240, "1×", 9); });
