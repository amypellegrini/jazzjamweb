// S4, S5, S13 (AC3/AC4), S15, S16, S17 (keyboard chart): everything that plays.
import { launch, newPage, open, enter, leave, measure, wholeScreen, name, shot, save, chartLoaded, box, button, placeBox, boxTop, settings, chartIs, fastest, waitFor, ORIGIN } from "./lib.mjs";
const SCORES1 = "/assets/courses/block-chords/drills/c6-positions/";
const browser = await launch();
const out = { S4: [], S5: [], S13: [], S15: [], S16: [], S17: [] };
const PHONE = { width: 375, height: 667 }, DESK = { width: 1280, height: 800 };
const only = (process.env.ONLY ?? "S4,S5,S13,S15,S17").split(",");
const log = (id, row) => { out[id].push(row); console.log(id, row.ok ? "ok  " : "FAIL", JSON.stringify(row).slice(0, 900)); };
const state = (page) => box(page).getAttribute("data-state");
const until = (page, s, timeout = 30000) => waitFor(() => state(page).then((x) => x === s), { timeout, what: `state ${s}` });
const block = (page) => box(page).getAttribute("data-block").then(Number);
const inMusic = (page) => waitFor(() => block(page).then((b) => b >= 0), { timeout: 30000, what: "first block" });
const lit = (page) => box(page).locator(".keyboard rect.sounding").count();
// After a short wait, so the last 2048 samples the analyser holds are from after the press.
const levels = async (page, ms = 1300) => (await page.waitForTimeout(250), page.evaluate((ms) => window.__levels(ms), ms));
const record = (page) =>
  box(page).evaluate((el) => {
    const seen = (window.chartSeen = []);
    new MutationObserver(() =>
      seen.push({ block: el.dataset.block, lit: [...el.querySelectorAll(".keyboard rect")].flatMap((r, i) => (r.classList.contains("sounding") ? [i] : [])) }),
    ).observe(el, { attributes: true, attributeFilter: ["data-block"] });
  });
const cursorXs = async (page, n = 12, gap = 280) => {
  const xs = [];
  for (let i = 0; i < n; i++) {
    xs.push(await box(page).locator(".drills-cursor").evaluate((c) => (c.hidden ? null : Math.round(c.getBoundingClientRect().left))));
    await page.waitForTimeout(gap);
  }
  return xs;
};

// S4: mode is "native", "page" (covers without the browser's own full screen) or "lesson" (not full screen: the baseline).
if (only.includes("S4"))
  for (const size of [PHONE, DESK])
    for (const mode of ["lesson", "native", "page"]) {
      const row = { size: name(size), mode };
      const full = mode !== "lesson";
      const page = await newPage(browser, { size, native: mode !== "page", audioTap: true });
      const tag = `148-S4-${name(size)}`;
      const snap = (f) => (mode === "native" ? shot(page, `${tag}-${f}.png`) : null);
      try {
        await open(page); await chartLoaded(page);
        await placeBox(page, 80);
        if (full) await enter(page, { native: mode === "native" });
        // key and tempo
        await box(page).locator('[data-key="F"]').click();
        await waitFor(() => chartIs(page, SCORES1, "F"), { what: "F chart" });
        await button(page, "Faster").click(); await button(page, "Faster").click(); await button(page, "Slower").click();
        await button(page, "8×").click();
        row.set = await settings(page);
        await snap("1-settings");
        // a long run for the sounds
        await button(page, "Play").click();
        await until(page, "playing");
        await inMusic(page);
        if (full) await box(page).locator(".drills-score").scrollIntoViewIfNeeded();
        row.cursor = await cursorXs(page);
        await snap("2-playing");
        row.keysLockedWhilePlaying = await box(page).locator('[data-key="G"]').isDisabled();
        const L = {};
        L.bothOn = await levels(page);
        await button(page, "Piano").click(); L.pianoMuted = await levels(page);
        row.note = (await box(page).locator(".drills-note").getAttribute("data-muted"));
        await snap("3-piano-muted");
        await button(page, "Backing").click(); L.bothMuted = await levels(page);
        await button(page, "Piano").click(); L.backingMuted = await levels(page);
        await button(page, "Backing").click(); L.bothOnAgain = await levels(page);
        row.levels = L;
        row.wholeWhilePlaying = full ? wholeScreen(await measure(page)) : null;
        await button(page, "Stop").click();
        await until(page, "idle");
        row.afterStop = { levels: await levels(page, 500), lit: await lit(page), cursorHidden: await box(page).locator(".drills-cursor").isHidden() };
        // a short run to the end, for the question
        await button(page, "4×").click();
        await fastest(page);
        row.fastest = (await settings(page)).tempo;
        await button(page, "Play").click();
        await until(page, "assess", 60000);
        row.wholeAtQuestion = full ? wholeScreen(await measure(page)) : null;
        await box(page).locator('[data-assessment="progress"]').scrollIntoViewIfNeeded();
        await snap("4-assess");
        row.controlsGone = (await box(page).locator(".drills-controls").isHidden()) && (await box(page).locator(".drills-progress").isHidden());
        await page.waitForTimeout(700);
        await box(page).locator('[data-assessment="progress"]').click();
        await until(page, "idle");
        const keyF = () => box(page).locator('.drills-keys [data-key="F"]').evaluate((b) => ({ label: b.getAttribute("aria-label"), status: b.dataset.status, fill: getComputedStyle(b).backgroundColor }));
        row.answered = await keyF();
        row.controlsBack = await button(page, "Play").isVisible();
        await box(page).evaluate((el) => (el.scrollTop = 0));
        await snap("5-answered");
        if (full) await leave(page);
        row.afterClose = await keyF();
        await snap("6-closed");
        await page.waitForTimeout(500);
        await page.reload();
        await until(page, "idle");
        await waitFor(() => keyF().then((k) => !!k.status && k.status !== "none"), { timeout: 8000, what: "stored answer" }).catch(() => {});
        row.afterReload = await keyF();
        const distinct = new Set(row.cursor.filter((x) => x !== null)).size;
        const on = (v) => v > 0.01, off = (v) => v === 0;
        row.ok = row.set.key === "F" && row.set.chord === "F6" && row.set.tempo === "65" && row.set.repeats === "8×" && row.set.score.endsWith("F.svg") &&
          distinct >= 3 && row.keysLockedWhilePlaying &&
          on(L.bothOn[0]) && on(L.bothOn[1]) && off(L.pianoMuted[0]) && on(L.pianoMuted[1]) && off(L.bothMuted[0]) && off(L.bothMuted[1]) &&
          on(L.backingMuted[0]) && off(L.backingMuted[1]) && on(L.bothOnAgain[0]) && on(L.bothOnAgain[1]) &&
          row.afterStop.levels.every(off) && row.afterStop.lit === 0 && row.afterStop.cursorHidden &&
          (!full || (row.wholeWhilePlaying && row.wholeAtQuestion)) &&
          row.controlsGone && row.controlsBack && row.answered.status === "progress" && /progress|almost/i.test(row.answered.label) &&
          JSON.stringify(row.afterClose) === JSON.stringify(row.answered) && JSON.stringify(row.afterReload) === JSON.stringify(row.answered) &&
          page.errors.length === 0;
        row.errors = page.errors;
      } catch (e) { row.error = String(e.message); row.ok = false; }
      log("S4", row);
      await page.context().close();
    }

// S5 + S16: open during a run, close during a run, Stop in full screen; the lit keys go on.
if (only.includes("S5"))
  for (const size of [PHONE, DESK])
    for (const native of [true, false]) {
      const row = { size: name(size), native };
      const page = await newPage(browser, { size, native, audioTap: true });
      try {
        await open(page); await chartLoaded(page);
        await button(page, "8×").click();
        await button(page, "Play").click();
        await until(page, "playing");
        await inMusic(page);
        await waitFor(() => lit(page).then((n) => n > 0), { what: "lit keys in the lesson page" });
        await placeBox(page, 80);
        const b0 = await block(page);
        await enter(page, { native });
        row.open = { state: await state(page), whole: wholeScreen(await measure(page)) };
        await waitFor(async () => (await block(page)) !== b0 && (await lit(page)) > 0, { what: "lit keys moving on in full screen" });
        row.open.lit = await lit(page);
        row.open.levels = await levels(page);
        row.open.cursor = await cursorXs(page, 8);
        if (native) await shot(page, `148-S16-${name(size)}-keys-lit-in-full-screen.png`);
        const b1 = await block(page);
        await leave(page);
        row.closed = { state: await state(page), top: await boxTop(page) };
        await waitFor(async () => (await block(page)) !== b1 && (await lit(page)) > 0, { what: "lit keys moving on after closing" });
        row.closed.lit = await lit(page);
        row.closed.levels = await levels(page);
        // and Stop, in full screen
        await enter(page, { native });
        await button(page, "Stop").click();
        await until(page, "idle");
        row.stopped = { state: await state(page), levels: await levels(page, 500), lit: await lit(page) };
        await leave(page);
        const on = (v) => v > 0.01;
        row.ok = row.open.state === "playing" && row.open.whole && row.open.lit > 0 && row.open.levels.every(on) && new Set(row.open.cursor.filter((x) => x !== null)).size >= 2 &&
          row.closed.state === "playing" && row.closed.lit > 0 && row.closed.levels.every(on) && Math.abs(row.closed.top - page.pressedAt.top) <= 80 &&
          row.stopped.state === "idle" && row.stopped.levels.every((v) => v === 0) && row.stopped.lit === 0 && page.errors.length === 0;
      } catch (e) { row.error = String(e.message); row.ok = false; }
      log("S5", row);
      await page.context().close();
    }

// S15: the chart follows the key and lights chord by chord, in full screen (and in the lesson page, to compare).
if (only.includes("S15"))
  for (const size of [PHONE, DESK])
    for (const mode of ["lesson", "native", "page"]) {
      const row = { size: name(size), mode };
      const full = mode !== "lesson";
      const page = await newPage(browser, { size, native: mode !== "page" });
      try {
        await open(page); await chartLoaded(page);
        await placeBox(page, 80);
        if (full) await enter(page, { native: mode === "native" });
        row.chartC = await chartIs(page, SCORES1, "C");
        await box(page).locator('[data-key="Eb"]').click();
        await waitFor(() => chartIs(page, SCORES1, "Eb"), { what: "Eb chart" });
        row.chartEb = true;
        await box(page).locator('[data-key="B"]').click();
        await waitFor(() => chartIs(page, SCORES1, "B"), { what: "B chart" });
        await box(page).locator('[data-key="Eb"]').click();
        await waitFor(() => chartIs(page, SCORES1, "Eb"), { what: "Eb chart again" });
        await fastest(page);
        await button(page, "1×").click();
        await record(page);
        await button(page, "Play").click();
        await waitFor(() => lit(page).then((n) => n > 0), { timeout: 20000, what: "lit keys" });
        row.fill = await box(page).locator(".keyboard rect.sounding").first().evaluate((el) => getComputedStyle(el).fill);
        if (full) {
          await box(page).locator(".keyboard svg").scrollIntoViewIfNeeded();
          row.chartOnScreen = await box(page).locator(".keyboard svg").evaluate((svg) => { const r = svg.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
          if (mode === "native") await shot(page, `148-S15-${name(size)}-keys-lit.png`);
        }
        await until(page, "idle", 30000);
        row.litAfter = await lit(page);
        const { chords } = await (await page.request.get(`${ORIGIN}${SCORES1}Eb.keys.json`)).json();
        const seen = await page.evaluate(() => window.chartSeen);
        const countIn = seen.filter((s) => s.block === "-1");
        const sorted = (k) => [...k].sort((a, b) => a - b);
        row.countInEvents = countIn.length;
        row.countInLit = countIn.filter((s) => s.lit.length).length;
        row.blocks = seen.filter((s) => Number(s.block) >= 0).length;
        row.matchesPublished = JSON.stringify(seen.filter((s) => Number(s.block) >= 0).map((s) => s.lit)) === JSON.stringify(chords.map(sorted));
        row.wholeAfter = full ? wholeScreen(await measure(page)) : null;
        // Stop part-way
        await button(page, "Play").click();
        await waitFor(() => lit(page).then((n) => n > 0), { timeout: 20000, what: "lit keys, second run" });
        await button(page, "Stop").click();
        await until(page, "idle");
        row.litAfterStop = await lit(page);
        if (full) await leave(page);
        row.chartAfterClose = await chartIs(page, SCORES1, "Eb");
        row.chartWidthAfterClose = (await measure(page)).keyboard.width;
        row.ok = row.chartC && row.chartEb && row.fill === "rgb(160, 198, 232)" && row.countInEvents > 0 && row.countInLit === 0 && row.matchesPublished && row.litAfter === 0 &&
          row.litAfterStop === 0 && row.chartAfterClose && (!full || (row.chartOnScreen && row.wholeAfter)) && page.errors.length === 0;
      } catch (e) { row.error = String(e.message); row.ok = false; }
      log("S15", row);
      await page.context().close();
    }

// S17: the chart's files fail to load.
if (only.includes("S17"))
  for (const size of [PHONE, DESK])
    for (const native of [true, false]) {
      const row = { size: name(size), native };
      const page = await newPage(browser, { size, native });
      try {
        let asked = 0;
        await page.route(`**${SCORES1}C.keys.json`, (route) => (++asked === 1 ? route.abort() : route.continue()));
        await open(page);
        await waitFor(() => asked === 1, { what: "first ask" });
        await page.waitForTimeout(300);
        row.chartsBefore = await box(page).locator(".keyboard svg").count();
        await placeBox(page, 80);
        await enter(page, { native });
        const m = await measure(page);
        row.whole = wholeScreen(m);
        if (native) await shot(page, `148-S17-${name(size)}-no-chart-full-screen.png`);
        await fastest(page);
        await button(page, "1×").click();
        await button(page, "Play").click();
        await waitFor(() => chartIs(page, SCORES1, "C"), { timeout: 20000, what: "chart after Play" });
        await waitFor(() => lit(page).then((n) => n > 0), { timeout: 20000, what: "lit keys" });
        await until(page, "idle", 30000);
        row.asked = asked;
        row.wholeAfter = wholeScreen(await measure(page));
        await leave(page);
        row.closedAt = await boxTop(page);
        row.ok = row.chartsBefore === 0 && row.whole && row.wholeAfter && asked === 2 && Math.abs(row.closedAt - page.pressedAt.top) <= 1 && page.errors.length === 0;
        row.errors = page.errors;
      } catch (e) { row.error = String(e.message); row.ok = false; }
      log("S17", row);
      await page.context().close();
    }

// S13: the issue's own sequence, on Exercise 16.
if (only.includes("S13"))
  for (const size of [PHONE, DESK]) {
    const row = { size: name(size) };
    const page = await newPage(browser, { size, native: true, audioTap: true, touch: size === PHONE });
    const tag = `148-S13-ex16-${name(size)}`;
    try {
      await open(page, "/courses/block-chords/dominant-seventh-chromatic-passing-tones/"); await chartLoaded(page);
      await placeBox(page, 60);
      await shot(page, `${tag}-1-lesson.png`);
      const before = await settings(page);
      await enter(page, { native: true });
      row.whole = wholeScreen(await measure(page));
      await box(page).locator('.drills-keys button').nth(5)[page.touch ? "tap" : "click"]();
      await button(page, "Faster")[page.touch ? "tap" : "click"]();
      await button(page, "Play")[page.touch ? "tap" : "click"]();
      await until(page, "playing");
      await inMusic(page);
      await box(page).locator(".drills-score").scrollIntoViewIfNeeded();
      row.cursor = await cursorXs(page, 8);
      row.lit = await lit(page);
      row.on = await levels(page);
      await button(page, "Piano")[page.touch ? "tap" : "click"]();
      row.pianoMuted = await levels(page);
      await shot(page, `${tag}-2-playing.png`);
      await button(page, "Stop")[page.touch ? "tap" : "click"]();
      await until(page, "idle");
      const inFull = await settings(page);
      await leave(page);
      const after = await settings(page);
      row.closedAt = await boxTop(page);
      row.before = before; row.after = after;
      await shot(page, `${tag}-3-closed.png`);
      row.ok = row.whole && new Set(row.cursor.filter((x) => x !== null)).size >= 2 && row.lit > 0 && row.on.every((v) => v > 0.01) && row.pianoMuted[0] === 0 && row.pianoMuted[1] > 0.01 &&
        JSON.stringify(after) === JSON.stringify(inFull) && after.key !== before.key && after.tempo !== before.tempo && after.piano === "false" &&
        Math.abs(row.closedAt - page.pressedAt.top) <= 1 && page.errors.length === 0;
    } catch (e) { row.error = String(e.message); row.ok = false; }
    log("S13", row);
    await page.context().close();
  }

save(`s4-play-${only.join("-")}.json`, out);
await browser.close();
for (const [id, rows] of Object.entries(out)) if (rows.length) console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
