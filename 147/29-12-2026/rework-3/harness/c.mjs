// S4, S5, S6, S17, S18, S19, S18.
import { launch, newPage, open, tempo, run, analyse, ok, layout, cue, box, play, stem, repeats, keyBtn, waitPassed, waitBlock, waitState, SITE, L1, EV, SEL, course, offCentre } from "./lib.mjs";
const b = await launch();
const fails = [];
const check = (id, what, cond, detail = "") => { if (!cond) fails.push(`${id} ${what} ${detail}`); return cond ? "ok" : `FAIL(${detail})`; };
const reset = (c) => (c.bar === "0%" || c.bar === "") /* never played: no inline width, the stylesheet gives 0 */ && c.passed === 0 && c.n === "";
const which = new Set((process.argv[2] ?? "S5,S17,S18,S19,S4").split(","));

if (which.has("S5")) { console.log("== S5/S6 every exercise's lesson page (site served with the lesson gate off, so each lesson shows in full)");
  const p = await newPage(b); let good = 0; const parts = new Set();
  for (const e of course.exercises) { const l = course.lessons.find((l) => l.slug === e.lesson);
    await open(p, SITE + l.url); await tempo(p, 240);
    const boxes = await p.evaluate(() => document.querySelectorAll("article section.drills").length);
    const L = await layout(p), chord = await box(p).locator(".drills-chord").textContent();
    const edge = Math.abs(L.bar.top - L.panel.top) < 0.6 && Math.abs(L.bar.left - L.panel.left) < 0.6 && Math.abs(L.bar.right - L.panel.right) < 0.6 && L.stops.length === 6 && Math.abs(L.bar.height - 4) < 0.5 && Math.abs(L.bar.width - L.panel.width) < 0.6 && L.stops.every((s, i) => Math.abs(s.width - 12) < 0.5 && Math.abs(s.height - 12) < 0.5 && Math.abs((s.left + s.right) / 2 - L.panel.left - [0, .25, .5, .625, .75, .875][i] * L.panel.width) < 0.6 && Math.abs((s.top + s.bottom) / 2 - L.bar.top - 2) < 0.6) && L.docOverflow <= 0;
    const row = L.number.top < L.chord.bottom && L.number.bottom > L.chord.top && L.number.left - L.chordText.right >= 4 && L.number.right <= L.note.left + 0.5 && Math.abs(offCentre(L)) < 1 && Math.abs(L.head.height - 24) < 0.1;
    const a = analyse(await run(p)); const fine = ok(a) && edge && row && boxes === 1; good += fine;
    let other = "";
    if (!parts.has(l.part)) { parts.add(l.part); await keyBtn(p, "Gb").click(); await p.waitForTimeout(300); const name = await box(p).locator(".drills-chord").textContent();
      const o = analyse(await run(p)); const L2 = await layout(p); const edge2 = Math.abs(offCentre(L2)) < 1 && L2.number.left - L2.chordText.right >= 4 && Math.abs(L2.bar.top - L2.panel.top) < 0.6 && Math.abs(L2.bar.width - L2.panel.width) < 0.6;
      other = ` | S6 key Gb "${name}": ${o.numbers}, stop-click ms ${o.cueMinusClickMs}, full +${o.fullAfterBeatOneMs}ms, edge ${edge2} ${check("S6", `part ${l.part}`, ok(o) && edge2)}`;
      await tempo(p, 60); await play(p).click(); await waitPassed(p, 4); await p.waitForTimeout(120); await box(p).locator(".drills-panel").evaluate((x) => x.scrollIntoView({ block: "center" }));
      await box(p).locator(".drills-panel").screenshot({ path: `${EV}147r3-s6-part${l.part}-ex${e.number}-key-Gb.png` }); await play(p).click(); }
    console.log(String(e.number).padStart(2), l.slug, `"${chord}"`, check("S5", `ex ${e.number}`, fine, JSON.stringify({ edge, row, boxes, a })), "boxes", boxes, "thin-line-on-top-edge-with-six-centred-dots", edge, "number-centred-in-chord-row", row, "off", offCentre(L).toFixed(2), "stops", L.stops.length, "|", a.numbers, "| stop-click ms", a.cueMinusClickMs.join(), "| full +" + a.fullAfterBeatOneMs + "ms", other); }
  console.log("S5 ok", good, "of", course.exercises.length, "| lessons with an exercise:", new Set(course.exercises.map((e) => e.lesson)).size, "of", course.lessons.length, "| page errors", JSON.stringify(p.errors)); if (p.errors.length) fails.push("S5 page errors");
  await p.context().close(); }

if (which.has("S17")) { console.log("\n== S17 stop in mid count-in, second and third runs, end of run, question");
  const p = await newPage(b); await open(p); await p.waitForTimeout(300);
  let c = await cue(p); console.log("idle", JSON.stringify(c), check("S17", "idle", reset(c) && c.stops === 6));
  await tempo(p, 120); await repeats(p, 1).click(); await play(p).click(); await waitPassed(p, 3); await p.waitForTimeout(200);
  c = await cue(p); console.log("mid count-in", JSON.stringify(c), check("S17", "mid", c.passed === 3 && c.n === "1" && parseFloat(c.bar) > 50 && parseFloat(c.bar) < 62.5));
  await play(p).click(); c = await cue(p); console.log("stopped in mid count-in", JSON.stringify(c), check("S17", "stopped", reset(c) && c.state === "idle"));
  await p.waitForTimeout(1500); c = await cue(p); console.log("1.5 s later", JSON.stringify(c), check("S17", "stays reset", reset(c)));
  let r = await run(p, { stop: false }); let a = analyse(r); console.log("second run", ok(a) ? "ok" : "BAD", JSON.stringify(a), check("S17", "second run", ok(a) && a.shownBeforeFirstClick === 0));
  await p.waitForTimeout(500); c = await cue(p); console.log("exercise playing", JSON.stringify(c), check("S17", "playing full", c.bar === "100%" && c.passed === 6 && c.n === ""));
  await waitState(p, "idle"); c = await cue(p); console.log("ended (1x)", JSON.stringify(c), check("S17", "ended", reset(c)));
  a = analyse(await run(p)); console.log("third run", JSON.stringify(a), check("S17", "third run", ok(a)));
  await tempo(p, 240); await repeats(p, 4).click(); await play(p).click(); await waitState(p, "assess", 90000);
  c = await cue(p); console.log("ended 4x, at the question", JSON.stringify(c), check("S17", "question", reset(c)));
  await box(p).locator('[data-assessment="done"]').click(); a = analyse(await run(p)); console.log("run after answering", JSON.stringify(a), check("S17", "after answer", ok(a)));
  // Stop pressed in the lead-in, before the first click, then a quick restart
  await tempo(p, 60); await play(p).click(); await play(p).click(); c = await cue(p); console.log("Play then Stop at once", JSON.stringify(c), check("S17", "instant stop", reset(c)));
  a = analyse(await run(p)); console.log("run after that", JSON.stringify(a), check("S17", "after instant stop", ok(a)));
  console.log("page errors", JSON.stringify(p.errors)); if (p.errors.length) fails.push("S17 page errors"); await p.context().close(); }

if (which.has("S18")) { console.log("\n== S18 backing muted before Play and during the count-in");
  const p = await newPage(b); await p.addInitScript(() => { qa.gains = []; const c = AudioContext.prototype.createGain; AudioContext.prototype.createGain = function () { const g = c.call(this); qa.gains.push(g); return g; }; });
  await open(p); await tempo(p, 120);
  for (const when of ["before", "during"]) {
    if (when === "before") await stem(p, "backing").click();
    await p.evaluate(() => { qa.log.length = 0; }); await play(p).click(); await waitPassed(p, 2);
    if (when === "during") await stem(p, "backing").click();
    await p.waitForTimeout(700); const g1 = await p.evaluate(() => qa.gains.map((g) => g.gain.value));
    const note = (await layout(p)).noteShown?.text;
    await waitBlock(p); await p.waitForTimeout(150);
    const o = await p.evaluate(() => { const [piano, backing] = qa.starts.slice(-2), f = document.querySelector(qa.SEL).drills.render().blocks[0].startSeconds; return { log: qa.log.slice(), first: f, clicks: qa.onsets(backing.buffer, f - .05), piano: qa.onsets(piano.buffer, f + 1)[0], g: qa.gains.map((g) => g.gain.value), sameStart: piano.when === backing.when }; });
    const a = analyse(o); console.log(`muted ${when} Play: note "${note}" | gains during the count-in ${JSON.stringify(g1)} | after beat one ${JSON.stringify(o.g)} |`, JSON.stringify(a), check("S18", when, ok(a)));
    await play(p).click(); await stem(p, "backing").click(); }
  console.log("page errors", JSON.stringify(p.errors)); await p.context().close(); }

if (which.has("S19")) { console.log("\n== S19 failed audio, and Stop while loading");
  const p = await newPage(b); await open(p); let mode = "fail"; const idle = await layout(p);
  await p.route("**/c6-positions/C.musicxml", async (r) => { if (mode === "fail") return r.abort(); if (mode === "slow") await new Promise((d) => setTimeout(d, 2000)); return r.continue().catch(() => {}); });
  await play(p).click(); await box(p).locator(".drills-error").waitFor({ state: "visible" });
  let c = await cue(p); const l = await layout(p); console.log("failed", JSON.stringify(c), check("S19", "failed", reset(c) && c.state === "idle" && !!c.error), "| panel unchanged:", check("S19", "panel on error", JSON.stringify(l.panel) === JSON.stringify(idle.panel) && JSON.stringify(l.head) === JSON.stringify(idle.head)));
  await box(p).locator(".drills-panel").evaluate((x) => x.scrollIntoView({ block: "center" })); await box(p).screenshot({ path: EV + "147r3-s16-error.png" });
  mode = "slow"; await play(p).click(); await p.waitForTimeout(500); c = await cue(p); console.log("loading", JSON.stringify(c), check("S19", "loading", reset(c) && c.state === "loading"));
  await play(p).click(); await p.waitForTimeout(2500); c = await cue(p); console.log("stopped while loading, after its audio arrived", JSON.stringify(c), check("S19", "stop loading", reset(c) && c.state === "idle"));
  mode = "ok"; await tempo(p, 120); const a = analyse(await run(p)); console.log("next run", JSON.stringify(a), check("S19", "next run", ok(a)));
  console.log("page errors (the failed request is logged to the console by the page, not thrown)", JSON.stringify(p.errors)); await p.context().close(); }

if (which.has("S4")) { console.log("\n== S4/S21 frames and recording, 60 then 90 bpm, desktop");
  const p = await newPage(b, { recordVideo: { dir: EV + "video", size: { width: 1280, height: 900 } } }); await open(p); await box(p).evaluate((e) => e.scrollIntoView({ block: "center" }));
  const shot = (n) => box(p).locator(".drills-panel").screenshot({ path: EV + n });
  for (const t of [60, 90]) { await tempo(p, t); await repeats(p, 1).click(); const seen = []; await p.evaluate(() => { qa.log.length = 0; }); await play(p).click();
    for (let i = 1; i <= 6; i++) { await waitPassed(p, i); seen.push((await cue(p)).n); await shot(`147r3-s4-${t}bpm-click${i}.png`); }
    await waitBlock(p); seen.push((await cue(p)).n || "(empty)"); await shot(`147r3-s4-${t}bpm-click7-beat-one.png`); await p.waitForTimeout(1200);
    const vals = await p.evaluate(() => qa.log.filter((x) => x.state === "playing").map((x) => x.n).filter((n, i, a) => i === 0 || n !== a[i - 1]));
    console.log(t, "bpm: number at each capture", seen.join(" "), "| every value the number took, in order:", JSON.stringify(vals), check("S4", `${t}`, JSON.stringify(vals) === JSON.stringify(["1", "2", "1", "2", "3", "4", ""]) || JSON.stringify(vals) === JSON.stringify(["", "1", "2", "1", "2", "3", "4", ""])));
    await play(p).click(); await p.waitForTimeout(600); }
  await box(p).screenshot({ path: EV + "147r3-s21-whole-box.png" }); const v = await p.video().path(); await p.context().close(); console.log("video", v); }
console.log("\nFAILS", fails.length); for (const f of fails) console.log(" -", f);
await b.close();
