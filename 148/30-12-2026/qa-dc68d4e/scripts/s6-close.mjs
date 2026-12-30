// S6, S7 (AC4), S10, S11 (negative), S12 (small phones).
import { launch, newPage, open, enter, leave, measure, wholeScreen, name, shot, save, chartLoaded, box, button, placeBox, boxTop, settings, chartIs, turn } from "./lib.mjs";
const SCORES1 = "/assets/courses/block-chords/drills/c6-positions/";
const browser = await launch();
const out = { S6: [], S7: [], S10: [], S11: [], S12: [] };
const PHONE = { width: 375, height: 667 }, DESK = { width: 1280, height: 800 };
const log = (id, row) => { out[id].push(row); console.log(id, row.ok ? "ok  " : "FAIL", JSON.stringify(row).slice(0, 420)); };

const back = async (page) => ({
  top: await boxTop(page),
  focusOnControl: await page.evaluate(() => document.activeElement?.classList.contains("drills-full-screen") ?? false),
  m: await measure(page),
  s: await settings(page),
  chartEb: await chartIs(page, SCORES1, "Eb"),
  scrolls: await page.evaluate(async () => {
    const y = scrollY;
    window.scrollTo({ top: 0, behavior: "instant" });
    const top = scrollY;
    const link = document.querySelector("article a[href], header a[href]");
    link.focus();
    const answers = document.activeElement === link;
    window.scrollTo({ top: y, behavior: "instant" });
    return { toTop: top === 0, backTo: scrollY === y, answers };
  }),
});

if (!process.env.ONLY) for (const size of [PHONE, DESK])
  for (const native of [true, false])
    for (const how of native ? ["button", "Escape", "browser"] : ["button", "Escape"])
      for (const pos of ["top", "half-way"]) {
        const row = { size: name(size), native, how, pos };
        const page = await newPage(browser, { size, native });
        try {
          await open(page); await chartLoaded(page);
          await placeBox(page, pos === "top" ? 0 : size.height / 2);
          const tag = `148-S6-${name(size)}-${how}-${native ? "native" : "page"}`;
          if (pos === "half-way") await shot(page, `${tag}-1-before.png`);
          await enter(page, { native });
          row.openedAt = Math.round(page.pressedAt.top * 10) / 10;
          await box(page).locator('[data-key="Eb"]').click();
          await button(page, "Faster").click();
          await button(page, "8×").click();
          await button(page, "Piano").click();
          const inFull = await settings(page);
          row.whole = wholeScreen(await measure(page));
          if (pos === "half-way" && how === "button") await shot(page, `${tag}-2-open.png`);
          await leave(page, how);
          const b = await back(page);
          if (pos === "half-way") await shot(page, `${tag}-3-after.png`);
          row.closedAt = b.top;
          row.settings = b.s;
          row.ok = row.whole && Math.abs(b.top - row.openedAt) <= 1 && !b.m.fullScreen && !b.m.native && b.m.inert === 0 && !b.m.htmlLocked &&
            b.s.key === "Eb" && b.s.chord === inFull.chord && b.s.tempo === inFull.tempo && b.s.tempo !== "60" && b.s.repeats === "8×" && b.s.piano === "false" && b.s.backing === "true" &&
            b.s.score.endsWith("Eb.svg") && b.chartEb && b.scrolls.toTop && b.scrolls.backTo && b.scrolls.answers && page.errors.length === 0;
          row.focusOnControl = b.focusOnControl;
          row.scrolls = b.scrolls;
        } catch (e) { row.error = String(e.message); row.ok = false; }
        log("S6", row);
        await page.context().close();
      }

if (!process.env.ONLY) for (const size of [PHONE, DESK])
  for (const native of [true, false]) {
    const row = { size: name(size), native, tops: [] };
    const page = await newPage(browser, { size, native });
    try {
      await open(page); await chartLoaded(page);
      await placeBox(page, size.height / 3);
      row.start = await boxTop(page);
      for (let i = 0; i < 3; i++) {
        await enter(page, { native });
        const whole = wholeScreen(await measure(page));
        await leave(page, ["button", "Escape", "button"][i]);
        const m = await measure(page);
        row.tops.push({ top: await boxTop(page), whole, inert: m.inert, locked: m.htmlLocked });
      }
      row.ok = row.tops.every((t) => Math.abs(t.top - row.start) <= 1 && t.whole && t.inert === 0 && !t.locked) && page.errors.length === 0;
    } catch (e) { row.error = String(e.message); row.ok = false; }
    log("S7", row);
    await page.context().close();
  }

if (!process.env.ONLY) for (const size of [PHONE, DESK]) {
  const row = { size: name(size) };
  const page = await newPage(browser, { size, native: "refuse" });
  try {
    await open(page); await chartLoaded(page);
    await placeBox(page, 120);
    await enter(page);
    const m = await measure(page);
    await shot(page, `148-S10-${name(size)}-refused-open.png`);
    await leave(page);
    const after = await measure(page);
    row.closedAt = await boxTop(page);
    row.ok = wholeScreen(m) && !m.native && Math.abs(row.closedAt - page.pressedAt.top) <= 1 && after.inert === 0 && !after.htmlLocked && page.errors.length === 0;
    row.errors = page.errors;
  } catch (e) { row.error = String(e.message); row.ok = false; }
  log("S10", row);
  await page.context().close();
}

for (const size of [PHONE, DESK])
  for (const native of [true, false]) {
    const row = { size: name(size), native };
    const page = await newPage(browser, { size, native });
    try {
      await open(page); await chartLoaded(page);
      await placeBox(page, 100);
      await enter(page, { native });
      const y0 = await page.evaluate(() => scrollY);
      const where = [];
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press(i % 7 === 6 ? "Shift+Tab" : "Tab");
        where.push(await box(page).evaluate((el) => (el.contains(document.activeElement) ? "box" : document.activeElement === document.body ? "body" : "outside:" + document.activeElement.tagName)));
      }
      row.tabOutside = where.filter((w) => w.startsWith("outside")).length;
      row.tabInBox = where.filter((w) => w === "box").length;
      row.lessonFocus = await page.evaluate(() => {
        const tried = [...document.querySelectorAll("a[href], button, summary, input")].filter((el) => !el.closest("section.drills:not([data-demo])"));
        return { tried: tried.length, took: tried.filter((el) => (el.focus(), document.activeElement === el)).length };
      });
      row.clickBehind = await page.evaluate(() => {
        // every point of the screen answers to the box
        const el = document.querySelector("section.drills[data-full-screen]");
        let n = 0;
        for (let x = 2; x < innerWidth; x += 40) for (let y = 2; y < innerHeight; y += 40) if (!el.contains(document.elementFromPoint(x, y))) n++;
        return n;
      });
      await page.mouse.move(size.width / 2, size.height / 2);
      for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
      await page.waitForTimeout(300);
      row.pageMovedByWheel = (await page.evaluate(() => scrollY)) - y0;
      row.boxScrolledByWheel = await box(page).evaluate((el) => el.scrollTop);
      for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -400);
      // Scroll keys, with nothing focused that they would press.
      await page.evaluate(() => document.activeElement?.blur());
      for (const k of ["PageDown", "End", "ArrowDown", "ArrowDown"]) await page.keyboard.press(k);
      await page.waitForTimeout(300);
      row.pageMoved = (await page.evaluate(() => scrollY)) - y0;
      row.stillOpen = await box(page).evaluate((el) => el.hasAttribute("data-full-screen"));
      await leave(page, "Escape");
      row.ok = row.tabOutside === 0 && row.tabInBox > 0 && row.lessonFocus.took === 0 && row.lessonFocus.tried > 0 && row.pageMoved === 0 && row.pageMovedByWheel === 0 && row.stillOpen && row.clickBehind === 0 && page.errors.length === 0;
    } catch (e) { row.error = String(e.message); row.ok = false; }
    log("S11", row);
    await page.context().close();
  }

for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }])
  for (const native of [true, false]) {
    const row = { size: name(size), native };
    const page = await newPage(browser, { size, native });
    try {
      await open(page); await chartLoaded(page);
      await placeBox(page, 60);
      await enter(page, { native });
      const controls = await box(page).locator("button:visible").all();
      row.controls = controls.length;
      row.unreachable = [];
      for (const c of [...controls, box(page).locator(".keyboard svg")]) {
        await c.scrollIntoViewIfNeeded();
        const r = await c.evaluate((el) => {
          const b = el.getBoundingClientRect();
          const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          return { label: el.getAttribute("aria-label") || el.textContent.trim().slice(0, 20) || el.tagName, inView: b.top >= -0.5 && b.left >= -0.5 && b.bottom <= innerHeight + 0.5 && b.right <= innerWidth + 0.5, hit: !!at && (el.contains(at) || at.contains(el)), h: Math.round(b.height), tag: el.tagName };
        });
        if (!r.inView || !r.hit || (r.tag === "BUTTON" && r.h < 44)) row.unreachable.push(r);
      }
      await box(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
      if (native) await shot(page, `148-S12-${name(size)}-scrolled-to-end.png`);
      const m = await measure(page);
      row.spills = m.spillsSideways || m.pageSpillsSideways;
      row.ok = row.controls >= 20 && row.unreachable.length === 0 && !row.spills && wholeScreen(m);
    } catch (e) { row.error = String(e.message); row.ok = false; }
    log("S12", row);
    await page.context().close();
  }
save(process.env.ONLY ? "s11-s12.json" : "s6-close.json", out);
await browser.close();
for (const [id, rows] of Object.entries(out)) console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
