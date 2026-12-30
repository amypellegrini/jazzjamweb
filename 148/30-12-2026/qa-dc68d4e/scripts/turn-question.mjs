// S25, more closely: the question showing in the lesson page (or in full screen) and the device turned, as a
// touch device, at phone and tablet sizes. Notes whether the box's own width changed.
import { launch, newPage, open, enter, name, save, chartLoaded, box, button, waitFor, placeBox, shot, SHOTS } from "./lib.mjs";
const browser = await launch(); const rows = [];
for (const [w, h] of [[375, 667], [390, 844], [768, 1024], [820, 1180], [834, 1194], [1024, 1366]]) for (const [from, to] of [[{ width: w, height: h }, { width: h, height: w }], [{ width: h, height: w }, { width: w, height: h }]]) for (const full of [false, true]) {
  const page = await newPage(browser, { size: from, native: !full ? true : false, touch: true, hurry: 40, signedIn: false });
  await open(page); await chartLoaded(page);
  if (full) { await placeBox(page, 20); await enter(page); }
  await button(page, "Play").evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
  const b = await button(page, "Play").boundingBox(); await page.touchscreen.tap(b.x + 30, b.y + 20);
  await waitFor(() => box(page).getAttribute("data-state").then((s) => s === "assess"), { timeout: 40000, what: "question" }); await page.waitForTimeout(150);
  const at = () => box(page).evaluate((el) => { const r = el.querySelector(".drills-assess").getBoundingClientRect(); return { box: el.offsetWidth, top: Math.round(r.top), bottom: Math.round(r.bottom), screen: innerHeight, width: innerWidth, whole: r.top >= -0.5 && r.bottom <= innerHeight + 0.5 }; });
  const before = await at();
  const tablet = !full && w === 820 && from.width === 820;
  if (tablet) await shot(page, "148-S25-tablet-lesson-820x1180-1-question.png");
  await page.setViewportSize(to); await page.waitForTimeout(500);
  const after = await at();
  if (tablet) await shot(page, "148-S25-tablet-lesson-820x1180-2-turned.png");
  const row = { from: name(from), to: name(to), full, before, after, ok: before.whole && after.whole }; rows.push(row);
  console.log(row.ok ? "ok  " : "FAIL", row.from, "->", row.to, full ? "full screen" : "lesson", JSON.stringify(before), JSON.stringify(after));
  await page.context().close();
}
save("turn-question.json", rows); await browser.close();
