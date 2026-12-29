// S1 (AC1), S2 (AC2), S3 (AC6), S14 (keyboard chart layout): Exercise 1 at 8 sizes, with and
// without the browser's own full screen.
import { launch, newPage, open, enter, leave, measure, marginsRight, controlsPlain, wholeScreen, SIZES, name, shot, save, chartLoaded, box, pool, placeBox } from "./lib.mjs";

const browser = await launch();
const rows = [];
await pool(SIZES.flatMap((size) => [true, false].map((native) => async () => {
    const page = await newPage(browser, { size, native });
    const row = { size: name(size), native };
    try {
      await open(page);
      await chartLoaded(page);
      const inPage = await measure(page);
      if (native) await shot(page, `148-S1-${name(size)}-1-lesson.png`);
      await placeBox(page, 20);
      await enter(page, { native });
      const full = await measure(page);
      if (native) await shot(page, `148-S1-${name(size)}-2-full-screen.png`);
      // The chart: scroll it into view inside the box and check that it is what shows there.
      await box(page).locator(".keyboard svg").scrollIntoViewIfNeeded();
      const chartSeen = await box(page).evaluate((el) => {
        const svg = el.querySelector(".keyboard svg");
        const r = svg.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
        return { inViewport: r.top >= -0.5 && r.bottom <= innerHeight + 0.5, hit: !!at && svg.contains(at), tallerThanScreen: r.height > innerHeight };
      });
      if (native) await shot(page, `148-S14-${name(size)}-chart-in-full-screen.png`);
      const fullAtChart = await measure(page);
      await leave(page);
      const after = await measure(page);
      Object.assign(row, {
        S1: wholeScreen(full) && wholeScreen(fullAtChart) && full.native === native,
        S2: full.margin.every((m) => m === "0px") && full.border === "0px" && marginsRight(full) && marginsRight(fullAtChart) &&
          inPage.margin[0] !== "0px" && inPage.scoreSide[0] > 0,
        S3: full.scoreWidth > inPage.scoreWidth,
        S19: controlsPlain(full) && inPage.transportCard.border === "1px" && inPage.transportCard.padding !== "0px",
        S14: !!full.keyboard && full.keyboard.belowScore && (chartSeen.inViewport || chartSeen.tallerThanScreen) && chartSeen.hit &&
          !full.spillsSideways && full.keyboard.left >= full.scoreSide[0] - 0.6 && full.keyboard.right >= full.scoreSide[1] - 0.6 && !!after.keyboard,
        restored: !after.fullScreen && after.scoreWidth === inPage.scoreWidth && after.inert === 0 && !after.htmlLocked &&
          JSON.stringify(after.keyboard) === JSON.stringify(inPage.keyboard),
        inPage: { margin: inPage.margin, border: inPage.border, scoreSide: inPage.scoreSide, scoreWidth: inPage.scoreWidth, keyboard: inPage.keyboard },
        full: { edges: full.edges, outside: full.outsidePoints, margin: full.margin, border: full.border, panelSide: full.panelSide, keysSide: full.keysSide, controlsSide: full.controlsSide, progressSide: full.progressSide, transportCard: full.transportCard, scoreSide: full.scoreSide, scoreWidth: full.scoreWidth, scoreHeight: full.scoreHeight, keyboard: full.keyboard, playTop: full.playTop, playInView: full.playInView, native: full.native, boxScrollHeight: full.boxScrollHeight },
        chartSeen,
        errors: page.errors,
      });
    } catch (e) {
      row.error = String(e.message);
    }
    rows.push(row);
    console.log(JSON.stringify(row));
    await page.context().close();
})), 4);
save("s1-layout.json", rows);
await browser.close();
const bad = rows.filter((r) => r.error || !(r.S1 && r.S2 && r.S3 && r.S14 && r.S19 && r.restored) || r.errors.length);
console.log(`\n${rows.length - bad.length}/${rows.length} ok`);
