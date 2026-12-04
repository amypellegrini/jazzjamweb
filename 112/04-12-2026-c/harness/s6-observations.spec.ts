import { test, expect, type Page } from "@playwright/test";
import { open, note, type Cfg } from "./h";

// Observations only (known, same on origin/main, not in the criteria): what sounds together when
// the Exercise box's player, or an earlier example, is started by hand while the narration plays.
const voicePlaying = (p: Page) => p.locator("body > audio[hidden]").evaluate((a: HTMLAudioElement) => !a.paused);
for (const cfg of ["a", "m"] as Cfg[])
  test(`OBS ${cfg} hand-started players during narration`, async ({ page }, info) => {
    await open(page, cfg, "/courses/block-chords/building-block-chords/").catch(() => {});
    const listen = page.locator("#listen");
    await expect(listen).toBeVisible({ timeout: 15000 });
    await listen.click();
    await expect.poll(() => voicePlaying(page), { timeout: 10000 }).toBe(true);
    const ex = page.locator("article details.exercise audio").first();
    const hasEx = (await ex.count()) > 0;
    let exercise = null;
    if (hasEx) {
      await ex.evaluate((a: HTMLAudioElement) => a.play());
      await page.waitForTimeout(400);
      exercise = { voice: await voicePlaying(page), exercise: await ex.evaluate((a: HTMLAudioElement) => !a.paused), label: await listen.textContent() };
      await ex.evaluate((a: HTMLAudioElement) => a.pause());
    }
    // jump read-along past the first example, then replay that example by hand
    const fig = page.locator("article figure:has(audio)").first();
    await page.evaluate(() => {
      const figs = [...document.querySelectorAll("article figure")].filter((f) => f.querySelector("audio"));
      const after = figs[0].nextElementSibling as HTMLElement | null;
      (after || figs[1]).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await page.waitForTimeout(500);
    await fig.locator("audio").evaluate((a: HTMLAudioElement) => a.play());
    await page.waitForTimeout(400);
    const earlier = {
      readingEl: await page.evaluate(() => document.querySelector(".reading")?.tagName ?? null),
      anyOtherPlaying: await page.evaluate((s) => [...document.querySelectorAll("audio")].filter((a) => !a.paused).length, null),
      label: await listen.textContent(),
    };
    note(info, "OBS", { cfg, exerciseBoxDuringNarration: exercise, earlierExampleDuringReadAlong: earlier });
  });
