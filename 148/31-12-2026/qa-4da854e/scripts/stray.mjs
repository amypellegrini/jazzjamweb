// S22, S23, S24, S29: presses around the end of a run, and what is stored. Presses are real (mouse, or
// touch through CDP) and timed on the ordinary clock; only the audio clock is hurried to reach the end.
import { launch, newPage, open, enter, name, save, chartLoaded, box, button, waitFor, pool, placeBox, ORIGIN, LESSON1, shot } from "./lib.mjs";
const browser = await launch();
const out = { S22: [], S23: [], S24: [], S29: [] };
const log = (id, row) => { out[id].push(row); if (!row.ok) console.log(id, "FAIL", JSON.stringify(row).slice(0, 900)); };
const state = (page) => box(page).getAttribute("data-state");
const until = (page, s, timeout = 40000) => waitFor(() => state(page).then((x) => x === s), { timeout, every: 20, what: `state ${s}` });
const stored = async (page) => (await (await page.context().request.get(`${ORIGIN}/api/practice-sessions`)).json()).sessions;
const keyStatus = (page, k = "C") => box(page).locator(`.drills-keys [data-key="${k}"]`).getAttribute("data-status");
const repeatFrom = (page, n) => page.waitForFunction((n) => Number(document.querySelector("article section.drills:not([data-demo])").dataset.repeat) >= n, n, { polling: 15, timeout: 40000 });
const centre = async (page, label) => { const b = await button(page, label).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const under = (page, [x, y]) => page.evaluate(([x, y]) => { const b = document.elementFromPoint(x, y)?.closest("button"); return b?.dataset.assessment ?? b?.textContent.trim() ?? "nothing"; }, [x, y]);
const ready = async (opts, { full, repeats = "8×", url } = {}) => {
  const page = await newPage(browser, { hurry: 40, native: true, ...opts });
  page.posts = 0;
  page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/practice-sessions")) page.posts++; });
  await open(page, url); await chartLoaded(page);
  if (full) { await placeBox(page, 10); await enter(page, { native: true }); }
  await button(page, repeats).click();
  await button(page, "Play").evaluate((b) => b.scrollIntoView({ block: "center", behavior: "instant" }));
  return page;
};
const press = (page, touch) => (touch ? (x, y) => page.touchscreen.tap(x, y) : (x, y) => page.mouse.click(x, y));
const jobs = [];
const job = (id, row, fn) => jobs.push(async () => {
  let page;
  try { page = await fn(row); row.ok &&= page.errors.length === 0; } catch (e) { row.error = String(e.message); row.ok = false; }
  log(id, row); await page?.context().close();
});
const nothing = async (page, row) => {
  await page.waitForTimeout(700);
  row.state = await state(page); row.status = await keyStatus(page); row.posts = page.posts; row.stored = (await stored(page)).length;
  return row.state === "assess" && !row.status && row.posts === 0 && row.stored === 0;
};
const PHONES = [[320, 568], [375, 667], [390, 844], [667, 375], [844, 390]], WIDE = [[820, 1180], [1280, 800], [1920, 1080]];
for (const [width, height] of [...PHONES, ...WIDE]) for (const full of [true, false]) for (const touch of width < 850 ? [true, false] : [false]) {
  const size = { width, height }, base = { size: name(size), full, touch };
  for (const gap of [80, 150, 300, 420])
    job("S22", { what: `Stop twice, ${gap}ms apart`, ...base }, async (row) => {
      const page = await ready({ size, touch }, { full });
      const at = await centre(page, "Play"), tap = press(page, touch);
      await tap(...at); await repeatFrom(page, 4);
      await tap(...at); const t = Date.now(); await until(page, "assess");
      row.under = await under(page, at);
      await page.waitForTimeout(Math.max(0, gap - (Date.now() - t))); await tap(...at); row.gap = Date.now() - t;
      row.ok = await nothing(page, row); return page;
    });
  for (const label of ["Stop", "Piano", "Backing"]) for (const wait of [0, 250])
    job("S22", { what: `${label} ${wait}ms after the run ends by itself`, ...base }, async (row) => {
      const page = await ready({ size, touch }, { full, repeats: "4×" });
      const at = await centre(page, label === "Stop" ? "Play" : label), tap = press(page, touch);
      await button(page, "Play").evaluate((b) => b.click()); await until(page, "playing");
      await page.waitForFunction(() => document.querySelector("article section.drills:not([data-demo])").dataset.state === "assess", null, { polling: 10, timeout: 40000 });
      const t = Date.now(); if (wait) await page.waitForTimeout(wait);
      row.under = await under(page, at); await tap(...at); row.after = Date.now() - t;
      row.ok = await nothing(page, row);
      return page;
    });
  if (!touch)
    job("S22", { what: "Stop held down as the run ends, released after", ...base }, async (row) => {
      const page = await ready({ size, touch }, { full, repeats: "4×" });
      const at = await centre(page, "Play");
      await button(page, "Play").evaluate((b) => b.click()); await until(page, "playing"); await repeatFrom(page, 3);
      await page.mouse.move(...at); await page.mouse.down(); await until(page, "assess"); await page.waitForTimeout(100); await page.mouse.up();
      row.ok = await nothing(page, row); return page;
    });
}
// S23
for (const [width, height, touch] of [[375, 667, true], [1280, 800, false]]) for (const full of [true, false]) {
  const size = { width, height };
  for (const a of ["done", "progress", "attempted"])
    job("S23", { what: `deliberate ${a}`, size: name(size), full, touch }, async (row) => {
      const page = await ready({ size, touch }, { full, repeats: "4×" });
      await button(page, "Play").click(); await until(page, "assess"); await page.waitForTimeout(550);
      const b = await box(page).locator(`[data-assessment="${a}"]`).boundingBox();
      await press(page, touch)(b.x + b.width / 2, b.y + b.height / 2);
      await until(page, "idle"); await page.waitForTimeout(500);
      row.status = await keyStatus(page); row.posts = page.posts; row.stored = await stored(page);
      const s = row.stored[0];
      await page.reload(); await until(page, "idle"); await waitFor(() => keyStatus(page), { what: "stored colour" });
      row.afterReload = await keyStatus(page);
      row.ok = row.status === a && row.posts === 1 && row.stored.length === 1 && s.assessment === a && s.key === "C" && s.repeats === 4 && (s.tempo_bpm ?? s.tempoBpm) === 60 && row.afterReload === a;
      return page;
    });
  job("S23", { what: "signed out", size: name(size), full, touch }, async (row) => {
    const page = await ready({ size, touch, signedIn: false }, { full, repeats: "4×" });
    await button(page, "Play").click(); await until(page, "assess"); await page.waitForTimeout(550);
    await box(page).locator('[data-assessment="done"]').click(); await until(page, "idle"); await page.waitForTimeout(400);
    row.status = await keyStatus(page); row.posts = page.posts;
    await page.reload(); await until(page, "idle"); await page.waitForTimeout(500); row.afterReload = await keyStatus(page);
    row.ok = row.status === "done" && row.posts === 0 && !row.afterReload; return page;
  });
  // S24
  job("S24", { what: "Enter twice on Stop", size: name(size), full }, async (row) => {
    const page = await ready({ size }, { full });
    await button(page, "Play").focus(); await page.keyboard.press("Enter"); await repeatFrom(page, 4);
    await page.keyboard.press("Enter"); await page.waitForTimeout(80); await page.keyboard.press("Enter");
    row.ok = await nothing(page, row); return page;
  });
  for (const how of ["Enter twice", "Enter twice, slowly", "double click", "Enter held"])
    job("S24", { what: `${how} on an answer`, size: name(size), full }, async (row) => {
      const page = await ready({ size }, { full, repeats: "4×" });
      await button(page, "Play").click(); await until(page, "assess"); await page.waitForTimeout(550);
      const a = box(page).locator('[data-assessment="progress"]');
      if (how === "double click") await a.dblclick({ delay: 20 });
      else {
        await a.focus();
        if (how === "Enter held") { for (let i = 0; i < 40; i++) { await page.keyboard.down("Enter"); await page.waitForTimeout(33); } await page.keyboard.up("Enter"); }
        else { await page.keyboard.press("Enter"); await page.waitForTimeout(how.endsWith("slowly") ? 300 : 90); await page.keyboard.press("Enter"); }
      }
      const seen = []; for (let i = 0; i < 12; i++) { seen.push(await state(page)); await page.waitForTimeout(60); }
      row.states = [...new Set(seen)]; row.posts = page.posts; row.stored = (await stored(page)).length; row.status = await keyStatus(page);
      row.focus = await page.evaluate(() => document.activeElement.className);
      // The second click of a double click lands beside the controls, where the browser itself takes the focus off Play.
      await (how === "double click" ? button(page, "Play").click() : page.keyboard.press("Enter")); await waitFor(() => state(page).then((s) => s !== "idle"), { what: "a later press starting a run" });
      row.ok = row.states.join() === "idle" && row.posts === 1 && row.stored === 1 && row.status === "progress" && (how === "double click" || row.focus === "drills-play"); return page;
    });
  // S29
  for (const [what, repeats, stopAt] of [["1 repeat", "1×", null], ["stopped in the third repeat", "8×", 2], ["4 repeats, stopped in the fourth", "4×", 3]])
    job("S29", { what, size: name(size), full }, async (row) => {
      const page = await ready({ size, hurry: 10 }, { full, repeats });
      await button(page, "Play").click(); await until(page, "playing");
      if (stopAt !== null) { await repeatFrom(page, stopAt); await button(page, "Stop").click(); }
      await until(page, "idle");
      row.question = await box(page).locator(".drills-assess").isVisible(); row.controls = await button(page, "Play").isVisible(); row.posts = page.posts;
      row.ok = !row.question && row.controls && row.posts === 0; return page;
    });
}
for (const size of [{ width: 375, height: 667 }, { width: 1280, height: 800 }])
  job("S29", { what: "ended by another player on the page", size: name(size) }, async (row) => {
    const page = await ready({ size, hurry: 10 }, { full: false, url: LESSON1 });
    await button(page, "Play").click(); await repeatFrom(page, 4);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await page.locator("#listen").click(); await until(page, "assess"); await page.waitForTimeout(150);
    row.questionTop = await box(page).locator(".drills-assess").evaluate((q) => Math.round(q.getBoundingClientRect().top)); row.innerHeight = size.height;
    row.focusOnQuestion = await box(page).locator(".drills-assess").evaluate((q) => document.activeElement === q);
    row.shown = await box(page).locator(".drills-assess").evaluate((q) => q.checkVisibility({ visibilityProperty: true }));
    row.ok = row.shown && !row.focusOnQuestion && row.questionTop > size.height && row.posts !== 1; return page;
  });
await pool(jobs, 5);
save("stray.json", out);
await browser.close();
for (const [id, rows] of Object.entries(out)) console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
const landed = out.S22.filter((r) => ["done", "progress", "attempted"].includes(r.under)).length;
console.log(`S22 presses that were over an answer: ${landed}`);
