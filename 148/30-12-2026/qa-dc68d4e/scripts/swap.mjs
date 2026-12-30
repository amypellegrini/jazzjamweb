// S20, S21 (the question takes the controls' place, on screen), S25 (open, close, turn while it shows).
// The audio clock runs 40 times as fast: only what follows a run is looked at here.
import { launch, newPage, open, enter, leave, name, shot, save, chartLoaded, box, button, turn, settings, waitFor, pool, placeBox, LESSON1 } from "./lib.mjs";
const browser = await launch();
const out = { S20: [], S21: [], S25: [] };
const log = (id, row) => { out[id].push(row); if (!row.ok) console.log(id, "FAIL", JSON.stringify(row).slice(0, 900)); };
const LONG = "/courses/block-chords/dominant-seventh-chromatic-passing-tones/", LAST = "/courses/block-chords/two-five-one-passing-tones-on-the-one-chord-descending/";
const state = (page) => box(page).getAttribute("data-state");
/** The question on the screen: whole, nothing over it, controls gone, and where it stands in its block. */
export const look = (page) => box(page).evaluate((el) => {
  const q = el.querySelector(".drills-assess"), r = q.getBoundingClientRect(), t = el.querySelector(".drills-transport").getBoundingClientRect();
  const covered = [];
  for (const part of [q.querySelector("p"), ...q.querySelectorAll("button")]) {
    const b = part.getBoundingClientRect();
    if (b.top < -0.5 || b.left < -0.5 || b.bottom > innerHeight + 0.5 || b.right > innerWidth + 0.5) covered.push("off screen: " + part.textContent.trim().slice(0, 12));
    for (const [x, y] of [[b.left + 4, b.top + 4], [b.right - 6, b.bottom - 6], [b.left + b.width / 2, b.top + b.height / 2]])
      if (!q.contains(document.elementFromPoint(x, y))) covered.push("covered: " + part.textContent.trim().slice(0, 12));
  }
  return { covered, height: Math.round(r.height), top: Math.round(r.top), bottomGap: Math.round(innerHeight - r.bottom), place: [r.left - t.left, r.top - t.top, r.width].map(Math.round),
    controlsHidden: !el.querySelector(".drills-controls").checkVisibility({ visibilityProperty: true }) && !el.querySelector(".drills-progress").checkVisibility({ visibilityProperty: true }),
    focus: document.activeElement === q, boxScroll: Math.round(el.scrollTop), pageScroll: Math.round(scrollY) };
});
const controls = (page) => box(page).evaluate((el) => {
  const c = el.querySelector(".drills-controls").getBoundingClientRect(), t = el.querySelector(".drills-transport").getBoundingClientRect(), p = el.querySelector(".drills-play").getBoundingClientRect();
  return { place: [c.left - t.left, c.top - t.top, c.width].map(Math.round), playInView: p.height > 0 && p.top >= 0 && p.bottom <= innerHeight, focus: document.activeElement === el.querySelector(".drills-play"), questionHidden: !el.querySelector(".drills-assess").checkVisibility({ visibilityProperty: true }) };
});
const place = (page, how) => button(page, "Play").evaluate((el, how) => {
  if (how === "play at the foot") el.scrollIntoView({ block: "end", behavior: "instant" });
  if (how === "play at the top") el.scrollIntoView({ block: "start", behavior: "instant" });
}, how);
/** Plays until the question shows: to the end, or stopped by a real press on Stop after four repeats. */
const toQuestion = async (page, end) => {
  if (end === "stop") {
    await box(page).evaluate((el) => [...el.querySelectorAll(".drills-repeats button")].at(-1).click());
  }
  const at = await button(page, "Play").boundingBox();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  if (end === "stop") {
    await page.waitForFunction(() => Number(document.querySelector("article section.drills:not([data-demo])").dataset.repeat) >= 4, null, { polling: 20, timeout: 40000 });
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  }
  await waitFor(() => state(page).then((s) => s === "assess"), { timeout: 40000, what: "question" });
  await page.waitForTimeout(100);
};
const SZ = [[320, 568], [375, 667], [390, 844], [568, 320], [667, 375], [844, 390], [820, 1180], [1180, 820], [1280, 800], [1920, 1080]].map(([width, height]) => ({ width, height }));
const jobs = [];
for (const size of SZ) for (const mode of ["native", "page", "lesson"]) for (const [lesson, url] of [["1", LESSON1], ["16", LONG], ["28", LAST]])
  for (const end of ["itself", "stop"]) for (const pos of ["play at the foot", "play at the top"]) {
    if (mode === "page" && lesson !== "16") continue;
    jobs.push(async () => {
      const id = mode === "lesson" ? "S21" : "S20";
      const row = { size: name(size), mode, exercise: lesson, end, pos };
      const page = await newPage(browser, { size, native: mode !== "page", hurry: 40, signedIn: false });
      try {
        await open(page, url); await chartLoaded(page);
        if (mode !== "lesson") { await placeBox(page, 10); await enter(page, { native: mode === "native" }); }
        await box(page).evaluate((el) => { el.querySelector('[data-key="Eb"]').click(); el.querySelector('[data-step="1"]').click(); el.querySelector('[data-stem="piano"]').click(); });
        await waitFor(() => box(page).locator(".drills-score img").evaluate((i) => i.complete && i.src.endsWith("Eb.svg")), { what: "score" });
        await chartLoaded(page); await page.waitForTimeout(150);
        const c0 = await controls(page);
        await place(page, pos);
        const before = await box(page).evaluate((el) => ({ box: el.scrollTop, page: scrollY }));
        await toQuestion(page, end);
        const s0 = await settings(page);
        row.q = await look(page);
        row.moved = [row.q.boxScroll - before.box, row.q.pageScroll - before.page].map(Math.round);
        const pic = end === "itself" && pos === "play at the foot" && mode !== "page" && lesson === "16";
        if (pic) await shot(page, `148-${id}-ex16-${name(size)}-question.png`);
        await page.waitForTimeout(600);
        const a = await box(page).locator('[data-assessment="done"]').boundingBox();
        await page.mouse.click(a.x + a.width / 2, a.y + a.height / 2);
        await page.waitForTimeout(100);
        if (pic) await shot(page, `148-${id}-ex16-${name(size)}-answered.png`);
        row.c = await controls(page);
        const s1 = await settings(page);
        row.settings = [s1.key, s1.tempo, s1.repeats, s1.piano, s1.backing].join(" ");
        const status = await box(page).locator('.drills-keys [data-key="Eb"]').getAttribute("data-status");
        // and the box plays again
        await page.waitForTimeout(600);
        await button(page, "Play").click();
        await waitFor(() => state(page).then((s) => s !== "idle"), { what: "a new run" });
        row.ok = row.q.covered.length === 0 && row.q.controlsHidden && row.q.focus && JSON.stringify(row.q.place) === JSON.stringify(c0.place) && JSON.stringify(row.c.place) === JSON.stringify(c0.place) &&
          row.c.playInView && row.c.focus && row.c.questionHidden && status === "done" && s1.key === "Eb" && s1.tempo === "65" && s1.piano === "false" && s1.backing === "true" && s1.repeats === (end === "stop" ? "8×" : "4×") && s0.key === "Eb" && page.errors.length === 0;
      } catch (e) { row.error = String(e.message); row.ok = false; }
      log(id, row);
      await page.context().close();
    });
  }

// S25: the question is showing, and the box is opened, closed or the device turned.
const P = { width: 375, height: 667 }, Pl = { width: 667, height: 375 }, S = { width: 320, height: 568 }, Sl = { width: 568, height: 320 }, T = { width: 820, height: 1180 }, Tl = { width: 1180, height: 820 }, D = { width: 1280, height: 800 }, B = { width: 390, height: 844 }, Bl = { width: 844, height: 390 };
const paths = {
  "open": [D, P, Pl, S, Sl, T].map((z) => [z, ["open"]]),
  "open, close": [D, P, Pl, S, Sl, T].map((z) => [z, ["open", "close"]]),
  "turn in lesson": [[P, [Pl]], [Pl, [P]], [S, [Sl]], [Sl, [S]], [B, [Bl]], [Bl, [B]], [T, [Tl]], [Tl, [T]]],
  "open, turn": [[P, ["open", Pl]], [Pl, ["open", P]], [S, ["open", Sl]], [Sl, ["open", S]], [B, ["open", Bl]], [Bl, ["open", B]], [T, ["open", Tl]], [Tl, ["open", T]]],
  "open, turn, close": [[P, ["open", Pl, "close"]], [Pl, ["open", P, "close"]], [B, ["open", Bl, "close"]], [Bl, ["open", B, "close"]], [S, ["open", Sl, "close"]]],
  "open, turn, turn back, close": [[P, ["open", Pl, P, "close"]], [Bl, ["open", B, Bl, "close"]]],
};
for (const [what, list] of Object.entries(paths)) for (const [size, steps] of list) for (const native of [true, false]) for (const [lesson, url] of [["1", LESSON1], ["16", LONG]]) {
  if (what === "turn in lesson" && !native) continue;
  jobs.push(async () => {
    const row = { what, size: name(size), native, exercise: lesson, after: [] };
    const page = await newPage(browser, { size, native, hurry: 40, signedIn: false });
    try {
      await open(page, url); await chartLoaded(page);
      await turn(page, size);
      await place(page, "play at the foot"); await toQuestion(page, "itself");
      for (const step of steps) {
        if (step === "open") await button(page, "Full screen").evaluate((b) => b.click()).then(() => page.waitForTimeout(400));
        else if (step === "close") await button(page, "Close full screen").evaluate((b) => b.click()).then(() => page.waitForTimeout(400));
        else { await turn(page, step); await page.waitForTimeout(250); }
        const q = await look(page);
        row.after.push([typeof step === "string" ? step : name(step), q.covered.join("; ") || "whole", q.top]);
      }
      const pic = native && lesson === "16" && ["open, turn", "turn in lesson"].includes(what) && [375, 667].includes(size.width);
      if (pic) await shot(page, `148-S25-${what.replaceAll(/\W+/g, "-")}-from-${name(size)}.png`);
      row.state = await state(page);
      await page.waitForTimeout(550);
      const a = await box(page).locator('[data-assessment="attempted"]').boundingBox();
      if (a) await page.mouse.click(a.x + a.width / 2, a.y + a.height / 2);
      await page.waitForTimeout(100);
      row.answered = await box(page).locator('.drills-keys [aria-pressed="true"]').getAttribute("data-status");
      row.c = await controls(page);
      row.ok = row.after.every((x) => x[1] === "whole") && row.state === "assess" && row.answered === "attempted" && row.c.playInView && page.errors.length === 0;
    } catch (e) { row.error = String(e.message); row.ok = false; }
    log("S25", row);
    await page.context().close();
  });
}
const only = process.env.MATCH;
await pool(jobs, 5);
save("swap.json", out);
await browser.close();
for (const [id, rows] of Object.entries(out)) console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
