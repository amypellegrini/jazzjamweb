// S8 (AC4): turned between opening and closing, both directions, four sizes, three box positions,
// with and without the browser's own full screen. Plus turned-and-back, height-only, double turn,
// turned during a run, and a long exercise.
import { launch, newPage, open, enter, leave, measure, wholeScreen, name, shot, save, chartLoaded, box, button, turn, placeBox, boxTop, settings, chartIs, LESSON1, waitFor } from "./lib.mjs";

const SCORES1 = "/assets/courses/block-chords/drills/c6-positions/";
const browser = await launch();
const rows = [];
const phones = [[375, 667], [390, 844], [320, 568], [820, 1180]];

/** What shows of the box once closed. */
const after = (page) =>
  box(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const b = el.querySelector(".drills-full-screen").getBoundingClientRect();
    const h = innerHeight;
    return {
      viewport: [innerWidth, h],
      top: Math.round(r.top * 10) / 10,
      showing: Math.round(Math.min(h, r.bottom) - Math.max(0, r.top)),
      boxHeight: Math.round(r.height),
      buttonInView: b.top >= 0 && b.bottom <= h,
      atPageEnd: scrollY + h >= document.documentElement.scrollHeight - 1,
      fullScreen: el.hasAttribute("data-full-screen"),
      native: !!document.fullscreenElement,
      inert: document.querySelectorAll("[inert]").length,
      locked: document.documentElement.classList.contains("drills-full-screen-open"),
    };
  });
const inView = (a) => a.buttonInView && a.showing >= Math.min(a.viewport[1] / 2, a.boxHeight) && !a.fullScreen && !a.native && a.inert === 0 && !a.locked;

for (const [w, h] of phones)
  for (const dir of ["portrait-to-landscape", "landscape-to-portrait"])
    for (const native of [true, false])
      for (const pos of ["low", "half-way", "top"]) {
        const upright = { width: w, height: h }, side = { width: h, height: w };
        const [from, to] = dir === "portrait-to-landscape" ? [upright, side] : [side, upright];
        const want = pos === "low" ? from.height - 90 : pos === "half-way" ? from.height / 2 : 0;
        const row = { case: "turn", from: name(from), to: name(to), native, pos };
        const page = await newPage(browser, { size: from, native });
        try {
          await open(page);
          await chartLoaded(page);
          await turn(page, from);
          row.openedAt = await placeBox(page, want);
          const tag = `148-S8-${name(from)}-to-${name(to)}-box-${pos}`;
          const shots = !native ? false : (w === 375 || w === 390);
          if (shots) await shot(page, `${tag}-1-before.png`);
          await enter(page, { native });
          row.pressedCentre = page.pressedAt.centre;
          row.openedAt = Math.round(page.pressedAt.top * 10) / 10;
          await box(page).locator('[data-key="Eb"]').click();
          await button(page, "Piano").click();
          await turn(page, to);
          const m = await measure(page);
          row.turnedViewport = m.viewport;
          row.wholeScreenAfterTurn = wholeScreen(m);
          if (shots) await shot(page, `${tag}-2-turned-open.png`);
          await leave(page);
          row.after = await after(page);
          const s = await settings(page);
          row.settingsKept = s.key === "Eb" && s.piano === "false" && s.backing === "true";
          row.chartKept = await chartIs(page, SCORES1, "Eb");
          if (shots) await shot(page, `${tag}-3-closed.png`);
          row.closedIn = row.after.viewport;
          row.ok = row.wholeScreenAfterTurn && row.after.viewport[0] === to.width && row.after.viewport[1] === to.height && inView(row.after) && row.settingsKept && row.chartKept && page.errors.length === 0;
          row.atTop = Math.abs(row.after.top) <= 1;
        } catch (e) {
          row.error = String(e.message);
          row.ok = false;
        }
        rows.push(row);
        console.log(`${row.ok ? "ok  " : "FAIL"} ${row.from}->${row.to} native=${native} ${pos}: opened ${row.openedAt}${row.pressedCentre ? "" : " (control part covered)"} closed top=${row.after?.top} showing=${row.after?.showing}/${row.after?.viewport?.[1]} ${row.error ?? ""}`);
        await page.context().close();
      }

// Not turned in the end: the exact place comes back.
for (const native of [true, false])
  for (const kind of ["turned-and-back", "height-only", "double-turn-ends-turned"]) {
    const row = { case: kind, native };
    const from = { width: 390, height: 844 };
    const page = await newPage(browser, { size: from, native });
    try {
      await open(page);
      await chartLoaded(page);
      await turn(page, from);
      row.openedAt = await placeBox(page, 422);
      await enter(page, { native });
      if (kind === "turned-and-back") {
        await turn(page, { width: 844, height: 390 });
        await turn(page, from);
      } else if (kind === "height-only") {
        await turn(page, { width: 390, height: 788 });
      } else {
        await turn(page, { width: 844, height: 390 });
        await turn(page, from);
        await turn(page, { width: 844, height: 390 });
      }
      row.wholeScreen = wholeScreen(await measure(page));
      await leave(page);
      row.after = await after(page);
      row.ok = row.wholeScreen && inView(row.after) &&
        true;
      const a = row.after;
      row.ok = row.wholeScreen && a.buttonInView && !a.fullScreen && !a.native && a.inert === 0 && !a.locked &&
        (kind === "double-turn-ends-turned" ? Math.abs(a.top) <= 1 : Math.abs(a.top - row.openedAt) <= 1);
    } catch (e) {
      row.error = String(e.message);
      row.ok = false;
    }
    rows.push(row);
    console.log(`${row.ok ? "ok  " : "FAIL"} ${kind} native=${native}: opened ${row.openedAt} closed top=${row.after?.top} ${row.error ?? ""}`);
    await page.context().close();
  }

// Turned during a run: the run goes on, the box comes back in view.
for (const native of [true, false]) {
  const row = { case: "turned-during-run", native };
  const from = { width: 375, height: 667 };
  const page = await newPage(browser, { size: from, native });
  try {
    await open(page);
    await turn(page, from);
    row.openedAt = await placeBox(page, 577);
    await button(page, "Play").click();
    await waitFor(() => box(page).getAttribute("data-state").then((s) => s === "playing"), { what: "playing" });
    await enter(page, { native });
    await turn(page, { width: 667, height: 375 });
    row.stateOpen = await box(page).getAttribute("data-state");
    await leave(page);
    row.stateClosed = await box(page).getAttribute("data-state");
    row.after = await after(page);
    await button(page, "Stop").click();
    row.ok = row.stateOpen === "playing" && row.stateClosed === "playing" && inView(row.after);
  } catch (e) {
    row.error = String(e.message);
    row.ok = false;
  }
  rows.push(row);
  console.log(`${row.ok ? "ok  " : "FAIL"} turned-during-run native=${native}: ${row.stateOpen}/${row.stateClosed} top=${row.after?.top} ${row.error ?? ""}`);
  await page.context().close();
}

// A long exercise (16) and the last lesson (28), both directions.
for (const url of ["/courses/block-chords/dominant-seventh-chromatic-passing-tones/", "/courses/block-chords/two-five-one-passing-tones-on-the-one-chord-descending/"])
  for (const [from, to] of [[{ width: 390, height: 844 }, { width: 844, height: 390 }], [{ width: 844, height: 390 }, { width: 390, height: 844 }]]) {
    const row = { case: "other-lesson", url, from: name(from), to: name(to) };
    const page = await newPage(browser, { size: from, native: true });
    try {
      await open(page, url);
      await turn(page, from);
      row.openedAt = await placeBox(page, from.height - 90);
      await enter(page, { native: true });
      await turn(page, to);
      await leave(page);
      row.after = await after(page);
      row.ok = inView(row.after);
    } catch (e) {
      row.error = String(e.message);
      row.ok = false;
    }
    rows.push(row);
    console.log(`${row.ok ? "ok  " : "FAIL"} ${url.split("/")[3]} ${row.from}->${row.to}: opened ${row.openedAt} top=${row.after?.top} showing=${row.after?.showing} atEnd=${row.after?.atPageEnd} ${row.error ?? ""}`);
    await page.context().close();
  }

save("s8-rotate.json", rows);
await browser.close();
console.log(`\n${rows.filter((r) => r.ok).length}/${rows.length} ok`);
