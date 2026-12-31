import { launch, newPage, open, chartLoaded, box, enter, placeBox, save } from "./lib.mjs";
const b = await launch(), rows = [];
const T = "/courses/block-chords/two-five-one-block-chords-descending/", F = "/courses/block-chords/building-block-chords/";
for (const w of [960, 1024, 1093, 1280, 1366]) { const p = await newPage(b, { size: { width: w, height: 600 }, native: true }); await open(p, F); await chartLoaded(p); rows.push({ w, lesson: await box(p).locator(".drills-score img").evaluate((i) => i.getBoundingClientRect().width) }); await p.context().close(); }
for (const [what, url, k] of [["shortest", F, "C"], ["tallest", T, "F"]]) { const p = await newPage(b, { size: { width: 1280, height: 800 }, native: true }); await open(p, url); await chartLoaded(p); await placeBox(p, 20); await box(p).locator(`[data-key="${k}"]`).evaluate((x) => x.click()); await p.waitForTimeout(500); await enter(p, { native: true });
  const cdp = await p.context().newCDPSession(p); let larger = null, scroll = null;
  for (let h = 760; h >= 480; h -= 1) { await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: h, deviceScaleFactor: 1, mobile: false }); await p.waitForTimeout(45);
    const v = await box(p).evaluate((el) => ({ h: innerHeight, s: el.scrollHeight - el.clientHeight, w: el.querySelector(".drills-score img").getBoundingClientRect().width })); if (v.h !== h) continue; if (v.w > 642.8125) larger = h; if (v.s <= 0 && scroll === null) scroll = null; if (v.s > 0) { scroll = h + 1; break; } }
  rows.push({ what, lowestLarger: larger, lowestWithoutScroll: scroll }); }
save("limits.json", rows); console.log(JSON.stringify(rows)); await b.close();
