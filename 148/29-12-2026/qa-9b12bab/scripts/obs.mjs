// Observations for the owner: not criteria.
import { launch, newPage, open, enter, leave, measure, name, shot, save, chartLoaded, box, button, placeBox, waitFor } from "./lib.mjs";
const browser = await launch();
const out = {};

// 1. The close control on a phone, as the box is scrolled.
out.close = [];
for (const size of [{ width: 375, height: 667 }, { width: 667, height: 375 }, { width: 320, height: 568 }]) {
  const page = await newPage(browser, { size, native: true });
  await open(page, "/courses/block-chords/dominant-seventh-chromatic-passing-tones/"); await chartLoaded(page);
  await placeBox(page, 60);
  await enter(page, { native: true });
  const row = { size: name(size) };
  const seen = async () => { const m = await measure(page); return { close: m.closeInView, play: m.playInView }; };
  row.atTop = await seen();
  await box(page).locator(".drills-score").scrollIntoViewIfNeeded();
  await box(page).locator(".drills-score").evaluate((el) => el.scrollIntoView({ block: "start" }));
  row.atScore = await seen();
  await box(page).locator(".drills-play").evaluate((el) => el.scrollIntoView({ block: "center" }));
  row.atPlay = await seen();
  await shot(page, `148-OBS-close-button-${name(size)}-at-play.png`);
  await box(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
  row.atEnd = await seen();
  out.close.push(row);
  console.log("close", JSON.stringify(row));
  await page.context().close();
}

// 2. The lesson's floating Listen button over the Full screen control, with the box low on the screen.
out.listen = [];
for (const size of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  const page = await newPage(browser, { size, native: true });
  await open(page); await chartLoaded(page);
  await placeBox(page, size.height - 90);
  const row = await page.evaluate(() => {
    const b = document.querySelector("article section.drills:not([data-demo]) .drills-full-screen").getBoundingClientRect();
    const l = document.querySelector("#listen").getBoundingClientRect();
    const x = Math.max(0, Math.min(b.right, l.right) - Math.max(b.left, l.left)), y = Math.max(0, Math.min(b.bottom, l.bottom) - Math.max(b.top, l.top));
    const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { control: [b.left, b.top, b.right, b.bottom].map(Math.round), listen: [l.left, l.top, l.right, l.bottom].map(Math.round), coveredShare: Math.round((100 * x * y) / (b.width * b.height)), centreIs: at?.id || at?.className };
  });
  row.size = name(size);
  if (row.coveredShare) await shot(page, `148-OBS-listen-over-control-${name(size)}.png`);
  out.listen.push(row);
  console.log("listen", JSON.stringify(row));
  await page.context().close();
}

// 3. Read-along narration under full screen.
out.narration = [];
for (const size of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
  const page = await newPage(browser, { size, native: true });
  const row = { size: name(size) };
  try {
    await open(page); await chartLoaded(page);
    await page.locator("#listen").click();
    const playing = () => page.evaluate(() => [...document.querySelectorAll("audio")].some((a) => !a.paused));
    await waitFor(playing, { timeout: 10000, what: "narration playing" });
    row.listenLabel = await page.locator("#listen").textContent();
    await placeBox(page, 60);
    await enter(page, { native: true });
    await page.waitForTimeout(600);
    row.narrationGoesOn = await playing();
    row.pauseButtonCovered = await page.evaluate(() => {
      const l = document.querySelector("#listen");
      const r = l.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(at && l.contains(at));
    });
    await shot(page, `148-OBS-narration-${name(size)}.png`);
    await button(page, "Play").click();
    await page.waitForTimeout(1500);
    row.narrationAfterPlay = await playing();
    await button(page, "Stop").click().catch(() => {});
    await leave(page);
  } catch (e) { row.error = String(e.message); }
  out.narration.push(row);
  console.log("narration", JSON.stringify(row));
  await page.context().close();
}
save("obs.json", out);
await browser.close();
