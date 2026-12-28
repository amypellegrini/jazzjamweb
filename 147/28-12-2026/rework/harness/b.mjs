// S9-S13 (layout: bar as the panel's top edge, number in the chord row, nothing moves) and S17 (demo boxes).
import { launch, newPage, open, tempo, layout, cue, box, play, stem, repeats, keyBtn, waitPassed, waitBlock, waitState, SITE, L1, L251, EV, SEL, course } from "./lib.mjs";
const b = await launch();
const fails = []; const course_keys = course.drills.keys;
const check = (id, what, cond, detail = "") => { if (!cond) fails.push(`${id} ${what} ${detail}`); return cond ? "ok" : `FAIL(${detail})`; };
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
const strip = (l, extra = []) => { const c = structuredClone(l); delete c.fill; delete c.noteShown; for (const k of extra) delete c[k]; return c; };
const diff = (a, b) => { const out = []; for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(`${k}: ${JSON.stringify(a[k])} -> ${JSON.stringify(b[k])}`); return out; };

for (const width of [1280, 390, 360]) for (const [name, url] of [["ex1-C6", L1], ["251", L251]]) {
  const tag = `${width}px ${name}`; console.log(`\n==== ${tag}`);
  const p = await newPage(b, { viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  await open(p, SITE + url);
  await box(p).locator(".drills-panel").evaluate((e) => e.scrollIntoView({ block: "center" }));
  const idle = await layout(p);
  const shot = (n) => box(p).locator(".drills-panel").screenshot({ path: `${EV}147r-${n}-${width}px-${name}.png` });

  // S9: the bar is the panel's top edge, across its whole width.
  const { panel, bar, stops, head, chord, number, note, score, keyboard } = idle;
  console.log("S9 panel", JSON.stringify(panel), "bar", JSON.stringify(bar));
  console.log("S9 bar on panel top/left/right:", check("S9", tag + " top", near(bar.top, panel.top), bar.top - panel.top), check("S9", tag + " left", near(bar.left, panel.left), bar.left - panel.left), check("S9", tag + " right", near(bar.right, panel.right), bar.right - panel.right),
    "| full width:", check("S9", tag + " width", near(bar.width, panel.width), `${bar.width} vs ${panel.width}`), "| bar height", bar.height);
  const at = [0, 0.25, 0.5, 0.625, 0.75, 0.875];
  console.log("S9 stops:", stops.length, stops.map((s) => ((s.left - bar.left) / bar.width).toFixed(3)).join(" "),
    check("S9", tag + " stop places", stops.length === 6 && stops.every((s, i) => Math.abs((s.left - bar.left) / bar.width - at[i]) < 0.005)),
    "inside bar:", check("S9", tag + " stops inside", stops.every((s) => s.left >= bar.left - 0.5 && s.right <= bar.right + 0.5 && s.top >= bar.top - 0.5 && s.bottom <= bar.bottom + 0.5)));
  console.log("S9 nothing above the bar; row starts below it:", check("S9", tag + " head below bar", head.top >= bar.bottom, `${head.top} vs ${bar.bottom}`), "gap bar->row", (head.top - bar.bottom).toFixed(1), "| page sideways overflow", check("S9", tag + " overflow", idle.docOverflow <= 0, idle.docOverflow));
  // what the eye meets at the bar and at the corners (is anything painted over it?)
  const hit = await p.evaluate((SEL) => { const el = document.querySelector(SEL), b = el.querySelector(".drills-count-in").getBoundingClientRect(), pn = el.querySelector(".drills-panel"), cs = getComputedStyle(pn), bs = getComputedStyle(el.querySelector(".drills-count-in"));
    const cls = (x, y) => document.elementFromPoint(x, y)?.className ?? null;
    return { mid: cls(b.left + b.width * 0.4, b.top + b.height / 2), leftStop: cls(b.left + 6, b.top + 6), rightEnd: cls(b.right - 3, b.top + 6), panelRadius: cs.borderTopLeftRadius, barRadius: bs.borderTopLeftRadius + " " + bs.borderTopRightRadius, panelPaddingTop: cs.paddingTop, panelBorder: cs.borderTopWidth }; }, SEL);
  console.log("S9 hit test", JSON.stringify(hit), check("S9", tag + " bar on top", /drills-count-in/.test(hit.mid) && /drills-count-in/.test(hit.leftStop) && /drills-count-in/.test(hit.rightEnd)));

  // S10: the number's place: on the chord name's line, after it, before the note; one row.
  console.log("S10 head", JSON.stringify(head), "chord", JSON.stringify(chord), "number", JSON.stringify(number), "note", JSON.stringify(note));
  console.log("S10 same line:", check("S10", tag + " line", number.top < chord.bottom && number.bottom > chord.top && number.top >= head.top - 0.5 && number.bottom <= head.bottom + 0.5),
    "after chord:", check("S10", tag + " after chord", number.left >= chord.right, `${number.left} vs ${chord.right}`), "gap", (number.left - chord.right).toFixed(1),
    "before note:", check("S10", tag + " before note", number.right <= note.left + 0.5, `${number.right} vs ${note.left}`),
    "chord on one line:", check("S10", tag + " chord lines", idle.chordLines === 1, idle.chordLines),
    "score right under the row:", check("S10", tag + " no extra row", near(score.top, head.bottom, 1), `${score.top} vs ${head.bottom}`), "row height", head.height);

  // S12: the muted note in each wording.
  for (const [label, clicks] of [["Piano muted", ["piano"]], ["both", ["backing"]], ["Drums muted", ["piano"]]]) {
    for (const s of clicks) await stem(p, s).click();
    const l = await layout(p), n = l.noteShown;
    console.log(`S12 note "${n?.text}"`, JSON.stringify(n?.rect), "lines", n?.lines,
      "in row:", check("S12", `${tag} ${label} row`, n && n.rect.top >= l.head.top - 0.5 && n.rect.bottom <= l.head.bottom + 0.5, n && `${n.rect.top}-${n.rect.bottom} vs ${l.head.top}-${l.head.bottom}`),
      "one line:", check("S12", `${tag} ${label} wraps`, n?.lines === 1, n?.lines),
      "clear of number:", check("S12", `${tag} ${label} overlap`, n && n.rect.left >= l.number.right - 0.5, n && `${n.rect.left} vs ${l.number.right}`),
      "inside panel:", check("S12", `${tag} ${label} inside`, n && n.rect.right <= l.panel.right + 0.5),
      "nothing moved:", check("S12", `${tag} ${label} moved`, diff(strip(idle), strip(l)).length === 0, diff(strip(idle), strip(l)).join("; ")));
  }
  await stem(p, "piano").click(); // both muted again, the longest wording, for the states below
  // The widest chord name of this drill, with the longest note.
  let widest = { w: 0 }; const home = await box(p).locator('.drills-keys button[aria-pressed="true"]').getAttribute("data-key");
  for (const k of course_keys) { await keyBtn(p, k).click(); const l = await layout(p); if (l.chord.width > widest.w) widest = { k, w: l.chord.width, text: await box(p).locator(".drills-chord").textContent(), l }; }
  { const l = widest.l, n = l.noteShown;
    console.log(`S12 widest chord "${widest.text}" (key ${widest.k})`, "chord", JSON.stringify(l.chord), "number", JSON.stringify(l.number), "note", JSON.stringify(n.rect), "lines", n.lines, "chord lines", l.chordLines,
      check("S12", `${tag} widest chord`, l.chordLines === 1 && n.lines === 1 && l.number.left >= l.chord.right && n.rect.left >= l.number.right - 0.5 && near(l.head.height, idle.head.height), `chordLines ${l.chordLines} noteLines ${n.lines} head ${l.head.height} vs ${idle.head.height}`));
    await keyBtn(p, widest.k).click(); await tempo(p, 60); await play(p).click(); await waitPassed(p, 5); await p.waitForTimeout(150);
    const c = await layout(p); console.log("S12 widest chord while counting:", (await cue(p)).n, check("S12", `${tag} widest counting`, c.chordLines === 1 && c.noteShown.lines === 1 && near(c.head.height, idle.head.height) && c.number.left >= c.chord.right, JSON.stringify(c.head)));
    await shot("s12-widest-chord-count-3-both-muted"); await play(p).click(); }
  await keyBtn(p, home).click();
  await p.waitForFunction((s) => document.querySelector(s + " .keyboard svg"), SEL); await p.waitForTimeout(400);
  const idle2 = await layout(p); console.log("back on the home key, same as at first:", check("S11", tag + " home again", diff(strip(idle), strip(idle2)).length === 0, diff(strip(idle), strip(idle2)).join("; ")));
  await shot("s9-idle-both-muted");

  // S11: nothing moves between states. S13: cursor and keyboard chart.
  const same = (state, l, extra) => { const d = diff(strip(idle, extra), strip(l, extra)); console.log(`S11 ${state}:`, check("S11", `${tag} ${state}`, d.length === 0, d.join("; "))); };
  await tempo(p, 120); await repeats(p, 1).click();
  await play(p).click(); same("just after Play (loading/lead-in) " + JSON.stringify((await cue(p)).state), await layout(p));
  for (let i = 1; i <= 6; i++) { await waitPassed(p, i); const c = await cue(p), l = await layout(p); same(`count ${i} shows "${c.n}"`, l);
    if (i === 2) { // the number itself, measured while it shows
      const nr = await p.evaluate((SEL) => { const el = document.querySelector(SEL), n = el.querySelector(".drills-count-in-number"), r = document.createRange(); r.selectNodeContents(n); const g = r.getBoundingClientRect(), f = el.getBoundingClientRect(), cs = getComputedStyle(n); return { left: g.left - f.left, right: g.right - f.left, top: g.top - f.top, bottom: g.bottom - f.top, font: cs.fontSize, weight: cs.fontWeight, color: cs.color }; }, SEL);
      console.log("S10 the digit's own ink box", JSON.stringify(nr), "inside its reserved room:", check("S10", tag + " digit room", nr.left >= l.number.left - 0.5 && nr.right <= l.number.right + 0.5), "clear of chord:", check("S10", tag + " digit chord", nr.left >= l.chord.right), "clear of note:", check("S10", tag + " digit note", nr.right <= l.noteShown.rect.left + 0.5, `${nr.right} vs ${l.noteShown.rect.left}`), "below the bar:", check("S10", tag + " digit bar", nr.top >= l.bar.bottom - 0.5, `${nr.top} vs ${l.bar.bottom}`));
      console.log("S13 during the count-in: cursor hidden", c.cursorHidden, "keys lit", c.lit, check("S13", tag + " count-in quiet", c.cursorHidden && c.lit === 0));
      const f = l.fill; console.log("S9 fill inside the bar:", JSON.stringify(f), check("S9", tag + " fill inside", near(f.left, l.bar.left) && near(f.top, l.bar.top) && near(f.height, l.bar.height) && f.right <= l.bar.right + 0.5)); }
    if (i === 5) { await shot("s10-count-3-both-muted"); await box(p).screenshot({ path: `${EV}147r-s10-whole-box-count-3-${width}px-${name}.png` }); } }
  await waitBlock(p); await p.waitForTimeout(120);
  { const c = await cue(p), l = await layout(p); same("playing (beat one passed)", l);
    const g = await p.evaluate((SEL) => { const el = document.querySelector(SEL), f = el.getBoundingClientRect(), r = (s) => { const x = el.querySelector(s).getBoundingClientRect(); return { left: x.left - f.left, right: x.right - f.left, top: x.top - f.top, bottom: x.bottom - f.top }; }; return { cursor: r(".drills-cursor"), score: r(".drills-score"), kb: r(".keyboard"), panel: r(".drills-panel"), bar: r(".drills-count-in") }; }, SEL);
    console.log("S13 on beat one:", JSON.stringify(c), "cursor", JSON.stringify(g.cursor));
    console.log("S13 cursor shown inside the score, below the bar:", check("S13", tag + " cursor", !c.cursorHidden && g.cursor.top >= g.score.top - 1 && g.cursor.bottom <= g.score.bottom + 1 && g.cursor.top >= g.bar.bottom, JSON.stringify(g)), "keys lit:", check("S13", tag + " keys lit", c.lit > 0, c.lit),
      "chart inside the panel under the score:", check("S13", tag + " chart", g.kb.top >= g.score.bottom - 1 && g.kb.bottom <= g.panel.bottom + 0.5 && g.kb.left >= g.panel.left - 0.5 && g.kb.right <= g.panel.right + 0.5, JSON.stringify(g)),
      "bar full:", check("S13", tag + " bar full", c.bar === "100%" && c.passed === 6 && c.n === "", JSON.stringify(c)));
    await shot("s13-playing-beat-one"); }
  await play(p).click(); { const c = await cue(p); same("after Stop", await layout(p)); console.log("   cue after Stop", JSON.stringify(c), check("S11", tag + " stop resets", c.bar === "0%" && c.passed === 0 && c.n === "")); }
  await tempo(p, 240); await play(p).click(); await waitBlock(p); await waitState(p, "idle");
  { const c = await cue(p); same("after the end of a 1x run", await layout(p)); console.log("   cue at end", JSON.stringify(c), check("S11", tag + " end resets", c.bar === "0%" && c.passed === 0 && c.n === "")); }
  await repeats(p, 4).click(); await play(p).click(); await waitState(p, "assess", 90000);
  { const c = await cue(p), l = await layout(p); same("at the self-assessment question (panel and everything in it)", l, ["box", "transport", "controls", "progress"]);
    console.log("   cue at question", JSON.stringify(c), check("S11", tag + " question resets", c.bar === "0%" && c.passed === 0 && c.n === ""), "| box height idle", idle.box.height, "at question", l.box.height, "(the question adds its own lines under the controls, as before this change)"); }
  console.log("page errors", JSON.stringify(p.errors)); if (p.errors.length) fails.push(`${tag} page errors`);
  await p.context().close();
}

// S17: the boxes on "How to use this course".
for (const width of [1280, 360]) {
  console.log(`\n==== S17 how-to page ${width}px`);
  const ctx = await b.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 }); const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(String(e)));
  await p.route("https://plausible.io/**", (r) => r.fulfill({ body: "" }));
  await p.goto(SITE + "/courses/block-chords/how-to-use-this-course/"); await p.waitForFunction(() => [...document.querySelectorAll("section.drills")].every((e) => e.drills && e.querySelector(".keyboard svg"))); await p.waitForTimeout(500);
  const boxes = await p.evaluate(() => [...document.querySelectorAll("section.drills")].map((el) => { const r = (s) => el.querySelector(s).getBoundingClientRect(), pn = r(".drills-panel"), bar = r(".drills-count-in"), n = r(".drills-count-in-number"), ch = r(".drills-chord"), hd = r(".drills-panel-head");
    return { id: el.id, demo: el.hasAttribute("data-demo"), state: el.dataset.state, playDisabled: el.querySelector(".drills-play").disabled, stops: el.querySelectorAll(".drills-count-in-stop").length, passed: el.querySelectorAll(".drills-count-in-stop[data-passed]").length,
      fill: el.querySelector(".drills-count-in-fill").getBoundingClientRect().width, number: el.querySelector(".drills-count-in-number").textContent,
      dTop: +(bar.top - pn.top).toFixed(2), dLeft: +(bar.left - pn.left).toFixed(2), dRight: +(bar.right - pn.right).toFixed(2), barW: bar.width, panelW: pn.width, barH: bar.height, headBelowBar: hd.top >= bar.bottom, numberOnChordLine: n.top < ch.bottom && n.bottom > ch.top }; }));
  for (const x of boxes) { const good = x.stops === 6 && x.passed === 0 && x.fill === 0 && x.number === "" && Math.abs(x.dTop) < 0.6 && Math.abs(x.dLeft) < 0.6 && Math.abs(x.dRight) < 0.6 && x.headBelowBar && x.numberOnChordLine && (!x.demo || x.playDisabled);
    console.log(JSON.stringify(x), check("S17", `${width}px ${x.id}`, good)); }
  console.log("boxes", boxes.length, "demo boxes", boxes.filter((x) => x.demo).length);
  const demo = p.locator("section.drills[data-demo]").first(); await demo.locator(".drills-panel").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await demo.locator(".drills-panel").screenshot({ path: `${EV}147r-s17-demo-box-panel-${width}px.png` });
  // answering the demo's question changes nothing in the cue
  await demo.locator('[data-assessment="done"]').click(); const after = await demo.evaluate((el) => ({ passed: el.querySelectorAll("[data-passed]").length, n: el.querySelector(".drills-count-in-number").textContent, fill: el.querySelector(".drills-count-in-fill").style.width }));
  console.log("demo after an answer", JSON.stringify(after), check("S17", `${width}px demo after answer`, after.passed === 0 && after.n === ""));
  // the playable box on that page counts too
  const live = p.locator("section.drills:not([data-demo])").first();
  if (await live.count()) { for (let i = 0; i < 36; i++) await live.locator('.drills-step[data-step="1"]').click(); const seen = [];
    await live.evaluate((el) => { window.seen = []; new MutationObserver(() => { const t = el.querySelector(".drills-count-in-number").textContent; if (t && window.seen.at(-1) !== t) window.seen.push(t); }).observe(el.querySelector(".drills-count-in-number"), { childList: true, characterData: true, subtree: true }); });
    await live.locator(".drills-play").click(); await p.waitForFunction(() => +document.querySelector("section.drills:not([data-demo])").dataset.block >= 0, null, { timeout: 30000 });
    const s = await p.evaluate(() => window.seen.join(" ")); const d = await demo.evaluate((el) => ({ passed: el.querySelectorAll("[data-passed]").length, n: el.querySelector(".drills-count-in-number").textContent }));
    console.log("playable box on the how-to page counted:", s, check("S17", `${width}px how-to live`, s === "1 2 1 2 3 4"), "| demo box meanwhile", JSON.stringify(d), check("S17", `${width}px demo untouched`, d.passed === 0 && d.n === ""));
    await live.locator(".drills-play").click(); }
  console.log("page errors", JSON.stringify(errors)); if (errors.length) fails.push(`S17 ${width} page errors`);
  await ctx.close();
}
console.log("\nFAILS", fails.length); for (const f of fails) console.log(" -", f);
await b.close();
