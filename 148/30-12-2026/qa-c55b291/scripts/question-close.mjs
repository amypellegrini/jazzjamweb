// S25 (tablets and phones turned in the lesson with the question low, half-way and high), S30 (closing full screen
// with a question open), S31 (closing with none open), S32 (height-only changes, and reading elsewhere).
// The audio clock runs 40 times as fast; only what follows a run is looked at.
import { launch, newPage, open, name, save, chartLoaded, box, button, waitFor, placeBox, shot, turn, pool, INTRO, enter, leave, boxTop, isOpen, nativeEl } from "./lib.mjs";
const browser = await launch(); const out = { S25: [], S30: [], S31: [], S32: [] };
const log = (id, row) => { out[id].push(row); if (!row.ok) console.log(id, "FAIL", JSON.stringify(row).slice(0, 700)); };
const state = (page) => box(page).getAttribute("data-state");
const jobs = [];
const job = (id, row, fn) => (!process.env.ONLY || process.env.ONLY.split(",").includes(id)) && jobs.push(async () => { let page; try { page = await fn(row); if (page.errors.length) { row.ok = false; row.errors = page.errors; } } catch (e) { row.error = String(e.message); row.ok = false; } log(id, row); await page?.context().close(); });
const z = (width, height) => ({ width, height }), flip = (s) => z(s.height, s.width);
const PHONES = [z(320, 568), z(375, 667), z(390, 844)], TABLETS = [z(768, 1024), z(820, 1180), z(834, 1194), z(1024, 1366)];
const EX1 = undefined, EX16 = "/courses/block-chords/dominant-seventh-chromatic-passing-tones/";
/** The question: whole on the screen, with nothing (the Listen button) over it. */
const look = (page) => box(page).evaluate((el) => {
  const q = el.querySelector(".drills-assess"), r = q.getBoundingClientRect(); const wrong = [];
  for (const part of [q.querySelector("p"), ...q.querySelectorAll("button")]) {
    const b = part.getBoundingClientRect();
    if (b.top < -0.5 || b.bottom > innerHeight + 0.5 || b.left < -0.5 || b.right > innerWidth + 0.5) wrong.push("off screen");
    else if (![[b.left + 4, b.top + 4], [b.right - 6, b.bottom - 6], [b.left + b.width / 2, b.top + b.height / 2]].every(([x, y]) => q.contains(document.elementFromPoint(x, y)))) wrong.push("covered");
  }
  return { whole: wrong.length === 0, wrong: [...new Set(wrong)].join(), top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), screen: innerHeight, showing: Math.max(0, Math.round(Math.min(innerHeight, r.bottom) - Math.max(0, r.top))) };
});
const start = async (opts, url) => { const page = await newPage(browser, { hurry: 40, signedIn: false, ...opts }); await open(page, url); await chartLoaded(page); await turn(page, opts.size); return page; };
/** Plays four repeats to their end, so that the question shows. */
const ask = async (page) => { await button(page, "Play").evaluate((b) => { b.scrollIntoView({ block: "center", behavior: "instant" }); b.click(); }); await waitFor(() => state(page).then((s) => s === "assess"), { timeout: 40000, what: "question" }); await page.waitForTimeout(150); };
const answer = async (page) => { await page.waitForTimeout(550); const b = await box(page).locator('[data-assessment="done"]').boundingBox(); await (page.touch ? page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2) : page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)); await page.waitForTimeout(150); return (await state(page)) === "idle" && (await box(page).locator('.drills-keys [aria-pressed="true"]').getAttribute("data-status")) === "done"; };
const putQuestion = (page, where) => page.evaluate((where) => { const r = document.querySelector("article section.drills:not([data-demo]) .drills-assess").getBoundingClientRect(); const top = where === "low" ? innerHeight - r.height - 76 : where === "high" ? 16 : (innerHeight - r.height) / 2; scrollBy({ top: r.top - top, behavior: "instant" }); }, where).then(() => page.waitForTimeout(150));

for (const size of [...TABLETS, ...PHONES]) for (const from of [size, flip(size)]) for (const where of ["low", "half-way", "high"]) for (const [ex, url] of [["1", EX1], ["16", EX16]])
  job("S25", { from: name(from), to: name(flip(from)), where, exercise: ex, touch: true }, async (row) => {
    const page = await start({ size: from, touch: true, native: false }, url); await ask(page); await putQuestion(page, where);
    row.before = await look(page);
    const pic = ex === "1" && where === "low" && [820, 1180].includes(from.width);
    if (pic) await shot(page, `148-S25-lesson-${name(from)}-1-question.png`);
    await turn(page, flip(from)); await page.waitForTimeout(350); row.after = await look(page);
    if (pic) await shot(page, `148-S25-lesson-${name(from)}-2-turned.png`);
    row.answered = await answer(page); // On a 320px-high screen, half-way down is under the Listen button before the turn: this script put it there.
    row.ok = row.before.showing === row.before.height && row.after.whole && row.answered; return page;
  });

for (const size of [...PHONES, z(820, 1180), z(768, 1024), z(1280, 800)]) for (const from of size.width === 1280 ? [size] : [size, flip(size)]) for (const turned of size.width === 1280 ? [false] : [false, true])
  for (const [how, native] of [["button", true], ["button", false], ["Escape", true], ["Escape", false], ["browser", true]]) for (const opened of ["before the run", "with the question showing"])
    job("S30", { size: name(from), turned, how, native, opened }, async (row) => {
      const touch = size.width !== 1280, page = await start({ size: from, touch, native }, row.opened === "before the run" ? EX16 : EX1);
      if (opened === "before the run") { await placeBox(page, 30); await enter(page, { native }); await ask(page); }
      else { await ask(page); await button(page, "Full screen").evaluate((b) => b.click()); await waitFor(() => isOpen(page), { what: "open" }); if (native) await waitFor(() => nativeEl(page).then((c) => c === "drills"), { what: "native" }); await page.waitForTimeout(250); }
      row.open = (await look(page)).whole;
      if (turned) { await turn(page, flip(from)); await page.waitForTimeout(300); row.openTurned = (await look(page)).whole; }
      if (how === "button") { await box(page).evaluate((el) => el.scrollTo({ top: 0, behavior: "instant" })); await page.waitForTimeout(200); row.scrolledAway = (await look(page)).showing; }
      await leave(page, how); await page.waitForTimeout(350);
      row.closed = await look(page); row.nativeLeft = (await nativeEl(page)) !== null; row.inert = await page.evaluate(() => document.querySelectorAll("[inert]").length);
      if (how === "button" && native && opened === "before the run" && [390, 844, 820].includes(from.width)) await shot(page, `148-S30-${name(from)}${turned ? "-turned" : ""}-closed.png`);
      row.answered = await answer(page);
      row.ok = row.open && row.openTurned !== false && row.closed.whole && !row.nativeLeft && row.inert === 0 && row.answered; return page;
    });

for (const size of [z(375, 667), z(667, 375), z(820, 1180), z(1180, 820), z(1280, 800)]) for (const [how, native] of [["button", true], ["button", false], ["Escape", true], ["Escape", false], ["browser", true]])
  for (const what of ["never played", "question answered in full screen", "during a run", "only the height changed"]) for (const top of [0.05, 0.4])
    job("S31", { size: name(size), how, native, what, top }, async (row) => {
      const page = await start({ size, touch: size.width !== 1280, native });
      await placeBox(page, Math.round(size.height * top)); row.wanted = await boxTop(page); await enter(page, { native });
      row.openedAt = page.pressedAt.top;
      if (what.startsWith("question")) { await ask(page); if (!(await answer(page))) throw new Error("not answered"); }
      if (what === "during a run") { await button(page, "8×").evaluate((b) => b.click()); await button(page, "Play").evaluate((b) => b.click()); await waitFor(() => state(page).then((s) => s === "playing"), { every: 10, what: "playing" }); }
      if (what.startsWith("only")) await turn(page, z(size.width, size.height - 56));
      row.stateBefore = await state(page); await leave(page, how); await page.waitForTimeout(250); row.closedAt = await boxTop(page);
      row.ok = Math.abs(row.closedAt - row.openedAt) <= 1; return page;
    });

for (const size of [z(390, 844), z(844, 390), z(820, 1180), z(1180, 820)]) {
  for (const by of [-56, 56, -200]) for (const showing of ["whole", "a part", "none"])
    job("S32", { what: "only the height changes", size: name(size), by, showing }, async (row) => {
      const page = await start({ size, touch: true, native: false }); await ask(page);
      await page.evaluate((showing) => { const r = document.querySelector("article section.drills:not([data-demo]) .drills-assess").getBoundingClientRect(); scrollBy({ top: r.top - (showing === "whole" ? 20 : showing === "a part" ? innerHeight - 60 : innerHeight + 200), behavior: "instant" }); }, showing);
      await page.waitForTimeout(200); const y = await page.evaluate(() => scrollY); row.showing0 = (await look(page)).showing;
      await turn(page, z(size.width, size.height + by)); await page.waitForTimeout(350); row.moved = (await page.evaluate(() => scrollY)) - y; // Already at the foot of the page, a taller screen has less to scroll: the browser itself stops at the new end.
      row.atTheFoot = await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
      row.ok = (Math.abs(row.moved) < 1 || (by > 0 && row.atTheFoot && row.moved === -by)) && (showing !== "none" || row.showing0 === 0); return page;
    });
  // Reading elsewhere: turned with the question open, the page does what it does with no question open.
  for (const where of ["above the box", "below the box"]) job("S32", { what: "turned while reading elsewhere", size: name(size), where }, async (row) => {
    const read = async (withQuestion) => {
      const page = await start({ size, touch: true, native: false }, where === "above the box" ? EX16 : INTRO /* the only lesson with much below its box */); if (withQuestion) await ask(page);
      await page.evaluate((where) => { const el = document.querySelector("article section.drills:not([data-demo])").getBoundingClientRect(); scrollBy({ top: where === "above the box" ? el.top - innerHeight - 300 : el.bottom + 40, behavior: "instant" }); }, where);
      await page.waitForTimeout(200); const q0 = withQuestion ? (await look(page)).showing : null;
      const gap = () => box(page).evaluate((el, where) => { const r = el.getBoundingClientRect(); return Math.round(where === "above the box" ? r.top : r.bottom); }, where);
      const before = await gap(), y0 = await page.evaluate(() => scrollY); await turn(page, flip(size)); await page.waitForTimeout(350);
      return { page, before, y0, after: await gap(), y: await page.evaluate(() => scrollY), q0, showing: withQuestion ? (await look(page)).showing : null };
    };
    const plain = await read(false), asked = await read(true); await plain.page.context().close();
    for (const [k, r] of [["withoutQuestion", plain], ["withQuestion", asked]]) row[k] = { before: r.before, after: r.after, scrolled: Math.round(r.y - r.y0), questionShowing: [r.q0, r.showing] };
    row.ok = asked.q0 === 0 && asked.showing === 0 && Math.abs(plain.before - asked.before) <= 1 && Math.abs(plain.after - asked.after) <= 1; return asked.page;
  });
}
await pool(jobs, 5); save(`question-close${process.env.ONLY ? "-" + process.env.ONLY.replace(",", "-") : ""}.json`, out); await browser.close();
for (const [id, rows] of Object.entries(out)) rows.length && console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
