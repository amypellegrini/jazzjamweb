// S18 (cursor over several lines), S26 (count-in line), S27 (tempo press and hold), S28 (the introduction).
// Ordinary audio clock throughout, except where a run's end is only waited for (S28).
import { launch, newPage, open, enter, leave, measure, wholeScreen, marginsRight, controlsPlain, SIZES, name, shot, save, chartLoaded, box, button, waitFor, pool, placeBox, fastest, INTRO, ORIGIN } from "./lib.mjs";
const browser = await launch();
const only = (process.env.ONLY ?? "S18,S26,S27,S28").split(",");
const out = { S18: [], S26: [], S27: [], S28: [] };
const log = (id, row) => { out[id].push(row); console.log(id, row.ok ? "ok  " : "FAIL", JSON.stringify(row).slice(0, 700)); };
const state = (page) => box(page).getAttribute("data-state");
const until = (page, s, timeout = 60000) => waitFor(() => state(page).then((x) => x === s), { timeout, what: `state ${s}` });
const jobs = [];
const job = (id, row, fn) => only.includes(id) && jobs.push(async () => {
  let page;
  try { page = await fn(row); if (page.errors.length) { row.ok = false; row.errors = page.errors; } } catch (e) { row.error = String(e.message); row.ok = false; }
  log(id, row); await page?.context().close();
});
const PHONE = { width: 375, height: 667 }, SIDE = { width: 667, height: 375 }, DESK = { width: 1280, height: 800 };
const LESSONS = { 9: "diatonic-passing-tones", 16: "dominant-seventh-chromatic-passing-tones", 28: "two-five-one-passing-tones-on-the-one-chord-descending" };

for (const size of [PHONE, SIDE, DESK]) for (const [n, slug] of Object.entries(LESSONS))
  job("S18", { exercise: n, size: name(size) }, async (row) => {
    const page = await newPage(browser, { size, native: true, hurry: 1 });
    await open(page, `/courses/block-chords/${slug}/`); await chartLoaded(page);
    await placeBox(page, 10); await enter(page, { native: true });
    await fastest(page); await button(page, "1×").click(); await button(page, "Play").click(); await until(page, "playing");
    const { scores, home } = await box(page).locator(".drills-config").evaluate((s) => JSON.parse(s.textContent));
    const blocks = await (await page.request.get(`${ORIGIN}${scores}${home}.cursor.json`)).json();
    await box(page).locator(".drills-score").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const seen = await box(page).evaluate((el) => new Promise((done) => {
      const seen = {};
      const tick = () => {
        if (el.dataset.state !== "playing") return done(seen);
        const c = el.querySelector(".drills-cursor"), i = Number(el.dataset.block);
        if (!c.hidden && i >= 0) { const r = c.getBoundingClientRect(), g = el.querySelector(".drills-score img").getBoundingClientRect(); seen[i] = { x: ((r.left + r.width / 2 - g.left) / g.width) * 100, top: ((r.top - g.top) / g.height) * 100, bottom: ((r.bottom - g.top) / g.height) * 100, wide: r.width / g.width * 100, out: r.left < 0 || r.right > innerWidth }; }
        requestAnimationFrame(tick);
      };
      tick();
    }));
    row.blocks = blocks.length; row.seen = Object.keys(seen).length; row.lines = new Set(blocks.map((b) => b.top)).size;
    row.worst = Math.max(...blocks.map((b, i) => (seen[i] ? Math.max(Math.abs(seen[i].x - b.x), Math.abs(seen[i].top - (b.top ?? 4)), Math.abs(seen[i].bottom - (b.bottom ?? 96))) : 999)));
    row.outOfScreen = Object.values(seen).filter((s) => s.out).length;
    if (size !== SIDE) { // a picture with the cursor on the second line
      await button(page, "Play").click(); await until(page, "playing");
      const second = blocks.findIndex((b) => b.top !== blocks[0].top);
      if (second > 0) await waitFor(() => box(page).getAttribute("data-block").then((b) => Number(b) >= second + 1), { every: 15, what: "second line" });
      await box(page).locator(".drills-score").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await shot(page, `148-S18-ex${n}-${name(size)}-second-line.png`);
    }
    row.ok = row.seen === row.blocks && row.worst < 0.6 && row.lines >= 2 && row.outOfScreen === 0;
    return page;
  });

for (const size of SIZES) for (const native of [true, false])
  job("S26", { size: name(size), native }, async (row) => {
    const page = await newPage(browser, { size, native, audioTap: true });
    await open(page); await chartLoaded(page); await placeBox(page, 10); await enter(page, { native });
    await button(page, "1×").click();
    await box(page).locator(".drills-panel").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const geometry = () => box(page).evaluate((el) => {
      const r = (q) => { const b = el.querySelector(q).getBoundingClientRect(); return [b.left, b.right].map((v) => Math.round(v * 10) / 10); };
      return { line: r(".drills-count-in"), panel: r(".drills-panel"), dots: [...el.querySelectorAll(".drills-count-in-stop")].map((d) => { const b = d.getBoundingClientRect(); const hit = [[b.left + 1.5, b.top + 6], [b.right - 1.5, b.top + 6], [b.left + 6, b.top + 1], [b.left + 6, b.bottom - 1]].every(([x, y]) => document.elementFromPoint(x, y) === d); return { left: Math.round(b.left * 10) / 10, right: Math.round(b.right * 10) / 10, whole: b.left >= -0.1 && b.right <= innerWidth + 0.1 && hit }; }) };
    });
    row.g = await geometry();
    await box(page).evaluate((el) => {
      const seen = (window.counts = []);
      const n = el.querySelector(".drills-count-in-number");
      new MutationObserver(() => seen.push({ n: n.textContent, at: el.drills.position(), passed: el.querySelectorAll("[data-passed]").length, w: parseFloat(el.querySelector(".drills-count-in-fill").style.width) })).observe(n, { childList: true, characterData: true, subtree: true });
      // the clicks themselves, heard at the speakers (backing is the second tap)
      const loud = (window.heard = []); let was = 0;
      window.listening = setInterval(() => {
        const tap = window.__taps?.at(-1); if (!tap) return;
        const buf = new Float32Array(256); tap.getFloatTimeDomainData(buf);
        const peak = Math.max(...buf.map(Math.abs)); if (peak > 0.02 && was <= 0.02) loud.push(el.drills.position()); was = peak;
      }, 4);
    });
    await button(page, "Play").evaluate((b) => b.click()); await until(page, "playing");
    await waitFor(() => box(page).locator(".drills-count-in-number").textContent().then((t) => t === "3"), { every: 15, timeout: 20000, what: "the count of 3" });
    if (native) await shot(page, `148-S26-${name(size)}-counting.png`);
    await waitFor(() => box(page).getAttribute("data-block").then((b) => Number(b) >= 0), { what: "the music" });
    await page.waitForTimeout(200);
    row.g2 = await geometry();
    row.full = await box(page).locator(".drills-count-in-fill").evaluate((f) => f.style.width);
    const counts = await page.evaluate(() => (clearInterval(window.listening), window.counts)), heard = await page.evaluate(() => window.heard);
    const first = await box(page).evaluate((el) => el.drills.render().blocks[0].startSeconds);
    row.numbers = counts.map((c) => c.n).join(" ").trim();
    row.late = counts.slice(0, 6).map((c, i) => Math.round((c.at - ([0, 2, 4, 5, 6, 7][i] * first) / 8) * 1000));
    row.clicksHeard = heard.filter((t) => t < first - 0.05).map((t) => Math.round(t * 100) / 100);
    row.apart = counts.slice(0, 6).map((c) => Math.round(Math.min(...heard.map((t) => Math.abs(t - c.at))) * 1000));
    await button(page, "Stop").evaluate((b) => b.click()); await until(page, "idle");
    row.reset = await box(page).evaluate((el) => el.querySelectorAll("[data-passed]").length === 0 && el.querySelector(".drills-count-in-fill").style.width === "0%" && !el.querySelector(".drills-count-in-number").textContent);
    row.ok = [row.g, row.g2].every((g) => Math.abs(g.line[0] - g.panel[0]) < 0.6 && Math.abs(g.line[1] - g.panel[1]) < 0.6 && g.dots.length === 6 && g.dots.every((d) => d.whole)) && row.numbers === "1 2 1 2 3 4" && row.late.every((l) => l >= -5 && l < 150) && row.full === "100%" && row.reset && row.apart.every((a) => a < 150);
    return page;
  });

for (const [size, touch, native] of [[PHONE, true, true], [PHONE, true, false], [SIDE, true, true], [{ width: 320, height: 568 }, true, true], [DESK, false, true], [DESK, false, false]])
  job("S27", { size: name(size), touch, native }, async (row) => {
    const page = await newPage(browser, { size, native, touch });
    await open(page); await chartLoaded(page); await placeBox(page, 10); await enter(page, { native });
    const tempo = () => box(page).locator(".drills-tempo-value").textContent().then(Number);
    await button(page, "Faster").evaluate((b) => b.scrollIntoView({ block: "center", behavior: "instant" }));
    const scroll0 = await box(page).evaluate((el) => el.scrollTop);
    const cdp = await page.context().newCDPSession(page);
    const at = async (l) => { const b = await box(page).locator(`.drills-step[aria-label="${l}"]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const down = (p) => touch ? cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }) : page.mouse.move(p.x, p.y).then(() => page.mouse.down());
    const move = (p) => touch ? cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [p] }) : page.mouse.move(p.x, p.y);
    const up = () => touch ? cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) : page.mouse.up();
    const plus = await at("Faster"), minus = await at("Slower");
    await down(plus); await page.waitForTimeout(60); await up(); await page.waitForTimeout(120); row.short = await tempo();
    await down(plus); await page.waitForTimeout(1500); await up(); row.held = await tempo(); await page.waitForTimeout(500); row.afterRelease = await tempo();
    // a finger that drifts down 40px while it holds
    await down(minus); await page.waitForTimeout(500); for (let i = 1; i <= 8; i++) { await move({ x: minus.x, y: minus.y + i * 5 }); await page.waitForTimeout(40); }
    await page.waitForTimeout(300); await up(); row.drifted = await tempo(); await page.waitForTimeout(400); row.driftStopped = (await tempo()) === row.drifted;
    await down(plus); await waitFor(() => tempo().then((t) => t === 240), { timeout: 15000, what: "240" }); await page.waitForTimeout(300); await up(); row.top = await tempo(); row.topDisabled = await button(page, "Faster").isDisabled();
    await down(minus); await waitFor(() => tempo().then((t) => t === 40), { timeout: 15000, what: "40" }); await page.waitForTimeout(300); await up(); row.bottom = await tempo(); row.bottomDisabled = await button(page, "Slower").isDisabled();
    await down(plus); await page.waitForTimeout(60); await up(); await page.waitForTimeout(150); row.shortAgain = await tempo();
    row.scrolled = (await box(page).evaluate((el) => el.scrollTop)) - scroll0;
    row.selected = await page.evaluate(() => String(getSelection()));
    row.whole = wholeScreen(await measure(page));
    await leave(page); row.afterClose = await tempo();
    row.ok = row.short === 65 && row.held > 80 && row.held === row.afterRelease && row.drifted < row.held && row.driftStopped && row.top === 240 && row.topDisabled && row.bottom === 40 && row.bottomDisabled && row.shortAgain === 45 && row.scrolled === 0 && !row.selected && row.whole && row.afterClose === 45;
    return page;
  });

for (const size of [PHONE, DESK]) for (const touch of size === PHONE ? [true] : [false])
  job("S28", { size: name(size), touch }, async (row) => {
    const page = await newPage(browser, { size, native: true, touch, hurry: 40 });
    let posts = 0; page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/") && posts++);
    await open(page, INTRO); await chartLoaded(page);
    const demo = page.locator(".drills[data-demo]");
    row.demos = await demo.count();
    await demo.scrollIntoViewIfNeeded();
    row.demoShows = { question: await demo.locator(".drills-assess").isVisible(), controls: await demo.locator(".drills-controls").isVisible(), progress: await demo.locator(".drills-progress").isVisible(), fullScreen: await demo.locator(".drills-full-screen").count() };
    row.words = (await demo.locator(".drills-assess-question").textContent()).trim();
    const answers = [];
    for (const a of ["done", "progress", "attempted", "done"]) { const b = demo.locator(`[data-assessment="${a}"]`); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); await (touch ? page.touchscreen.tap(r.x + 40, r.y + 20) : page.mouse.click(r.x + 40, r.y + 20)); await page.waitForTimeout(40); answers.push([a, await demo.locator('.drills-keys [aria-pressed="true"]').getAttribute("data-status"), await demo.locator(".drills-assess").isVisible()]); }
    row.answers = answers;
    await demo.locator(".drills-assess").evaluate((el) => el.scrollIntoView({ block: "center" })); await shot(page, `148-S28-${name(size)}-example.png`);
    await page.waitForTimeout(400);
    const y = await page.evaluate(() => scrollY); row.posts = posts;
    // the introduction's own drill
    await placeBox(page, 10); await enter(page, { native: true });
    const m = await measure(page); row.real = wholeScreen(m) && marginsRight(m) && controlsPlain(m);
    await button(page, "Play").click(); await until(page, "assess"); await page.waitForTimeout(600);
    row.question = await box(page).locator(".drills-assess").evaluate((q) => { const r = q.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
    await shot(page, `148-S28-${name(size)}-real-drill-question.png`);
    await box(page).locator('[data-assessment="done"]').click(); await until(page, "idle"); await page.waitForTimeout(200); row.postsAfterReal = posts;
    row.demoStill = await demo.locator('.drills-keys [aria-pressed="true"]').getAttribute("data-status");
    await leave(page); row.lessonBack = await page.evaluate(() => document.querySelectorAll("[inert]").length === 0);
    row.ok = row.demos === 1 && row.demoShows.question && !row.demoShows.controls && !row.demoShows.progress && row.demoShows.fullScreen === 0 && answers.every(([a, s, v]) => a === s && v) && row.posts === 0 && row.real && row.question && row.postsAfterReal === 1 && row.lessonBack;
    return page;
  });
await pool(jobs, Number(process.env.N ?? 3));
save(`merged-${only.join("-")}.json`, out);
await browser.close();
for (const [id, rows] of Object.entries(out)) if (rows.length) console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
