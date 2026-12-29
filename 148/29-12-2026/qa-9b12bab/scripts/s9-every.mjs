// S9 (AC5, AC1, AC2, AC6) and S18 (keyboard chart): every course exercise and the introduction,
// at 375x667 and 1280x800. Also notes, per exercise, whether Play and the close control are in view.
import { launch, newPage, open, enter, leave, measure, marginsRight, controlsPlain, pool, wholeScreen, name, shot, save, chartLoaded, box, placeBox, boxTop, course, INTRO, ORIGIN } from "./lib.mjs";

const browser = await launch();
const rows = [];
const lessons = [
  { n: "intro", url: INTRO },
  ...course.exercises.map((e) => ({ n: e.number, url: course.lessons.find((l) => l.slug === e.lesson).url, score: e.id.replace("block-chords/", "") })),
];
await pool(lessons.flatMap((lesson) => [{ width: 375, height: 667 }, { width: 1280, height: 800 }].map((size) => async () => {
    const row = { exercise: lesson.n, size: name(size) };
    const page = await newPage(browser, { size, native: true });
    try {
      await open(page, lesson.url);
      row.boxes = await box(page).count();
      row.demoHasControl = await page.locator(".drills[data-demo] .drills-full-screen").count();
      await chartLoaded(page);
      const config = await box(page).locator(".drills-config").evaluate((s) => JSON.parse(s.textContent));
      row.scores = config.scores;
      row.home = config.home;
      const inPage = await measure(page);
      await placeBox(page, 60);
      row.control = await box(page).locator(".drills-full-screen").evaluate((b) => ({ label: b.getAttribute("aria-label"), w: b.offsetWidth, h: b.offsetHeight, visible: b.offsetParent !== null }));
      await enter(page, { native: true });
      const full = await measure(page);
      // The chart is this drill's own, in its home key.
      const text = await (await page.request.get(`${ORIGIN}${config.scores}${config.home}.keyboard.svg`)).text();
      const published = [...text.matchAll(/<rect [^>]*x="([^"]+)"/g)].map((m) => m[1]);
      const onPage = await box(page).locator(".keyboard svg rect[x]").evaluateAll((els) => els.map((el) => el.getAttribute("x")));
      row.chartOwn = published.length > 0 && JSON.stringify(published) === JSON.stringify(onPage);
      if (["intro", 6, 16, 28].includes(lesson.n)) await shot(page, `148-S9-ex${lesson.n}-${name(size)}-full-screen.png`);
      await box(page).locator(".keyboard svg").scrollIntoViewIfNeeded();
      row.chartReachable = await box(page).locator(".keyboard svg").evaluate((svg) => { const r = svg.getBoundingClientRect(); return r.top >= -0.5 && r.bottom <= innerHeight + 0.5; });
      await box(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
      const atEnd = await measure(page);
      await leave(page);
      const after = await measure(page);
      row.closedAt = await boxTop(page);
      Object.assign(row, {
        whole: wholeScreen(full) && wholeScreen(atEnd) && full.native,
        margins: { panel: full.panelSide, staff: full.scoreSide, keys: full.keysSide, controls: full.controlsSide },
        widths: [inPage.scoreWidth, full.scoreWidth],
        keyboard: full.keyboard,
        playInView: full.playInView,
        playTop: full.playTop,
        scrollHeight: full.boxScrollHeight,
        closeInViewAtEnd: atEnd.closeInView,
        closed: !after.fullScreen && after.inert === 0 && !after.htmlLocked && Math.abs(row.closedAt - page.pressedAt.top) <= 1,
        errors: page.errors,
      });
      row.S9 = row.boxes === 1 && row.control.label === "Full screen" && row.control.visible && row.control.h >= 44 && row.whole &&
        marginsRight(full) && marginsRight(atEnd) && controlsPlain(full) && row.widths[1] > row.widths[0] && row.closed && page.errors.length === 0 && row.demoHasControl === 0;
      row.S18 = !!full.keyboard && full.keyboard.belowScore && row.chartOwn && row.chartReachable && !full.spillsSideways && full.keyboard.left >= full.scoreSide[0] - 0.6 && full.keyboard.right >= full.scoreSide[1] - 0.6;
    } catch (e) {
      row.error = String(e.message);
      row.S9 = row.S18 = false;
    }
    rows.push(row);
    console.log(`${row.S9 ? "ok  " : "FAIL"} ${row.S18 ? "ok  " : "FAIL"} ex ${row.exercise} ${row.size} score ${row.widths?.join("->")} play@${row.playTop}${row.playInView ? "" : " (below the fold)"} kb ${row.keyboard?.width}x${row.keyboard?.height} ${row.error ?? ""}`);
    await page.context().close();
})), 5);
save("s9-every.json", rows);
await browser.close();
console.log(`S9 ${rows.filter((r) => r.S9).length}/${rows.length}  S18 ${rows.filter((r) => r.S18).length}/${rows.length}`);
