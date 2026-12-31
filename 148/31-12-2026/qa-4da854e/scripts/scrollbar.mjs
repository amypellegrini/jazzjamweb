// Desktop with a scrollbar that takes room (Playwright hides them otherwise): AC1, AC2, P2 and the count-in line.
import { chromium, newPage, open, enter, measure, marginsRight, controlsPlain, chartLoaded, box, placeBox, shot, save } from "./lib.mjs";
const browser = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"], args: ["--disable-audio-output", "--host-resolver-rules=MAP plausible.io ~NOTFOUND"] });
const rows = [];
for (const [width, height] of [[1280, 800], [1920, 1080]]) {
  const page = await newPage(browser, { size: { width, height }, native: true });
  await open(page, "/courses/block-chords/dominant-seventh-chromatic-passing-tones/"); await chartLoaded(page); await placeBox(page, 20); await enter(page, { native: true });
  const m = await measure(page);
  await shot(page, `148-S2-scrollbar-${width}x${height}.png`);
  const row = { size: `${width}x${height}`, scrollbar: width - m.boxClientWidth, panel: m.panelSide, staff: m.scoreSide, controls: m.controlsSide, spills: m.spillsSideways, edges: m.edges, ok: marginsRight(m) && controlsPlain(m) && !m.spillsSideways && m.edges.every((e) => Math.abs(e) < 0.6) };
  rows.push(row); console.log(JSON.stringify(row)); await page.context().close();
}
save("scrollbar.json", rows); await browser.close();
