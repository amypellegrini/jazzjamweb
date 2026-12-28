import { launch, newPage, open, tempo, run, analyse, box, btn, SITE, AUTH, L1, EV, course } from "./lib.mjs";
const b = await launch();
const session = async (ctx) => { const s = await (await ctx.request.post(`${AUTH}/__fake-supabase/__control/sessions`, { data: { email: "qa147@example.com" } })).json();
  await ctx.addCookies([["jj_at", s.access_token], ["jj_rt", s.refresh_token]].map(([name, value]) => ({ name, value, url: AUTH, httpOnly: true, secure: true, sameSite: "Lax" }))); };
const cue = (p) => box(p).evaluate((el) => { const c = el.querySelector(".drills-count-in"); const r = (s) => { const x = el.querySelector(s).getBoundingClientRect(); return [x.left, x.top + scrollY, x.width, x.height].map(Math.round).join(); };
  return { state: el.dataset.state, n: c.querySelector(".drills-count-in-number").textContent, passed: c.querySelectorAll("[data-passed]").length, bar: c.querySelector(".drills-count-in-fill").style.width, status: el.querySelector(".drills-status-text").textContent, score: r(".drills-score"), transport: r(".drills-transport"), cue: r(".drills-count-in") }; });
const shot = (p, name) => box(p).locator(".drills-panel").first().screenshot({ path: EV + name });

console.log("== S5/S6 all exercises, signed in through the Worker");
{ const p = await newPage(b); await session(p.context()); let ok = 0; const parts = new Set();
  for (const e of course.exercises) { const l = course.lessons.find((l) => l.slug === e.lesson);
    await open(p, AUTH + l.url); await tempo(p, 240);
    const vis = await box(p).evaluate((el) => { const c = el.querySelector(".drills-count-in"), t = c.querySelector(".drills-count-in-track").getBoundingClientRect(), s = el.querySelector(".drills-score").getBoundingClientRect(); return { boxes: document.querySelectorAll("article section.drills").length, stops: c.querySelectorAll(".drills-count-in-stop").length, w: Math.round(t.width), above: c.getBoundingClientRect().bottom <= s.top }; });
    const a = analyse(await run(p)); const good = a.numbers === "1 2 1 2 3 4" && a.passed === "1,2,3,4,5,6" && vis.stops === 6 && vis.w > 100 && vis.above && vis.boxes === 1; ok += good;
    let other = ""; if (!parts.has(l.part)) { parts.add(l.part); await box(p).locator('.drills-keys button[data-key="Gb"]').click(); const o = analyse(await run(p)); other = ` | S6 key Gb: ${o.numbers} late ${o.cueMinusClickMs} full +${o.fullAfterBeatOneMs}ms`;
      await tempo(p, 60); await btn(p, "Play").click(); await p.waitForFunction(() => document.querySelectorAll("article .drills-count-in-stop[data-passed]").length === 4); await shot(p, `147-s6-part${l.part}-ex${e.number}-key-Gb.png`); await btn(p, "Stop").click(); }
    console.log(e.number, l.slug, good ? "ok" : "BAD", JSON.stringify(vis), a.numbers, "late", a.cueMinusClickMs.join(), "full", a.fullAfterBeatOneMs, other); }
  console.log("ok", ok, "of", course.exercises.length, "errors", p.errors); await p.context().close(); }

console.log("== S9 states");
{ const p = await newPage(b); await open(p); await p.waitForTimeout(500);
  console.log("idle", JSON.stringify(await cue(p))); await shot(p, "147-s9-1-idle.png");
  await tempo(p, 120); await btn(p, "1×").click(); await btn(p, "Play").click();
  await p.waitForFunction(() => document.querySelectorAll("article .drills-count-in-stop[data-passed]").length === 3);
  console.log("mid", JSON.stringify(await cue(p))); await btn(p, "Stop").click();
  console.log("stopped", JSON.stringify(await cue(p))); await shot(p, "147-s9-2-after-stop.png");
  await p.waitForTimeout(1500); console.log("stopped+1.5s", JSON.stringify(await cue(p)));
  const r = await run(p, { stop: false }); console.log("second run", JSON.stringify(analyse(r)), "first shown", r.log.find((x) => x.p > 0 && x.state === "playing").n);
  await p.waitForTimeout(500); console.log("playing", JSON.stringify(await cue(p))); await shot(p, "147-s9-3-exercise-playing.png");
  await p.waitForFunction(() => document.querySelector("article section.drills").dataset.state === "idle", null, { timeout: 30000 });
  console.log("ended", JSON.stringify(await cue(p))); await shot(p, "147-s9-4-after-end.png");
  console.log("third run", JSON.stringify(analyse(await run(p))));
  await tempo(p, 240); await btn(p, "4×").click(); await btn(p, "Play").click();
  await p.waitForFunction(() => document.querySelector("article section.drills").dataset.state === "assess", null, { timeout: 60000 });
  console.log("ended 4x, question", JSON.stringify(await cue(p)));
  await box(p).locator('[data-assessment="done"]').click(); console.log("run after answer", JSON.stringify(analyse(await run(p)))); await p.context().close(); }

console.log("== S10 muted");
{ const p = await newPage(b); await p.addInitScript(() => { qa.gains = []; const c = AudioContext.prototype.createGain; AudioContext.prototype.createGain = function () { const g = c.call(this); qa.gains.push(g); return g; }; });
  await open(p); await tempo(p, 120);
  for (const when of ["before", "during"]) {
    if (when === "before") await btn(p, "Backing").click();
    await p.evaluate(() => { qa.log.length = 0; }); await btn(p, "Play").click();
    await p.waitForFunction(() => document.querySelectorAll("article .drills-count-in-stop[data-passed]").length === 2);
    if (when === "during") await btn(p, "Backing").click();
    await p.waitForTimeout(700); const g1 = await p.evaluate(() => qa.gains.at(-1).gain.value);
    await p.waitForFunction(() => +document.querySelector("article section.drills").dataset.block >= 0); await p.waitForTimeout(100);
    const o = await p.evaluate(() => { const [piano, backing] = qa.starts.slice(-2), f = document.querySelector("article section.drills").drills.render().blocks[0].startSeconds; return { log: qa.log, first: f, clicks: qa.onsets(backing.buffer, f - .05), piano: qa.onsets(piano.buffer, f + 1)[0], g: qa.gains.at(-1).gain.value }; });
    console.log("muted", when, "backing gain in count-in", g1, "after beat one", o.g, JSON.stringify(analyse(o))); await btn(p, "Stop").click(); await btn(p, "Backing").click(); }
  await p.context().close(); }

console.log("== S11 failure and stop while loading");
{ const p = await newPage(b); await open(p); let mode = "fail";
  await p.route("**/c6-positions/C.musicxml", async (r) => { if (mode === "fail") return r.abort(); if (mode === "slow") await new Promise((d) => setTimeout(d, 2000)); return r.continue().catch(() => {}); });
  await btn(p, "Play").click(); await box(p).locator(".drills-error").waitFor({ state: "visible" });
  console.log("failed", await box(p).locator(".drills-error").textContent(), JSON.stringify(await cue(p))); await shot(p, "147-s11-1-error.png");
  mode = "slow"; await btn(p, "Play").click(); await p.waitForTimeout(500); console.log("loading", JSON.stringify(await cue(p))); await btn(p, "Stop").click(); await p.waitForTimeout(2500); console.log("stopped while loading", JSON.stringify(await cue(p)));
  mode = "ok"; await tempo(p, 120); console.log("next run", JSON.stringify(analyse(await run(p)))); await p.context().close(); }

console.log("== S4/S12 frames");
{ const p = await newPage(b, { recordVideo: { dir: EV + "video", size: { width: 1280, height: 900 } } }); await open(p); await box(p).locator(".drills-panel").scrollIntoViewIfNeeded(); await box(p).evaluate((e) => e.scrollIntoView({ block: "center" }));
  for (const t of [60, 90]) { await tempo(p, t); await btn(p, "1×").click(); await btn(p, "Play").click();
    for (let i = 1; i <= 6; i++) { await p.waitForFunction((n) => document.querySelectorAll("article .drills-count-in-stop[data-passed]").length === n, i); await shot(p, `147-s4-${t}bpm-click${i}.png`); }
    await p.waitForFunction(() => +document.querySelector("article section.drills").dataset.block >= 0); await shot(p, `147-s4-${t}bpm-click7-beat-one.png`); await p.waitForTimeout(800); await btn(p, "Stop").click(); }
  await box(p).screenshot({ path: EV + "147-s12-whole-box.png" }); await p.context().close(); }
await b.close();
