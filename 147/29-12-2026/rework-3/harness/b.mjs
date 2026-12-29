// S9-S16 (the line, the dots, the number's row, nothing moves, chart and cursor), S23 captures.
import { launch, newPage, open, tempo, layout, cue, box, play, stem, repeats, keyBtn, waitPassed, waitBlock, waitState, SITE, L1, L251, EV, SEL, course, offCentre } from "./lib.mjs";
import { geom, pixels, rowSpans } from "./geom.mjs";
// The line's right end, from the capture's own pixels: every row of the line must end on the same column.
async function squareEnd(p, g, tag, when, color, DSF) { const t = g.track, x = Math.floor(t.right) - 12, y = Math.floor(t.top) - 3; const buf = await p.screenshot({ clip: { x, y, width: 18, height: 22 } });
  const s = await rowSpans(b, buf, color), rows = s.rows.map((r, i) => ({ y: y + i / DSF, last: r[1] < 0 ? null : x + (r[1] + 1) / DSF })).filter((r) => r.last !== null);
  // the white panel's own right edge in the same capture, below its rounded corner (rows 10 to 16 px under the panel's top)
  const w = await rowSpans(b, buf, "255,255,255"), panelEdge = [...new Set(w.rows.map((r, i) => ({ y: y + i / DSF, last: x + (r[1] + 1) / DSF, none: r[1] < 0 })).filter((r) => !r.none && r.y >= t.top + 10 && r.y < t.top + 16).map((r) => r.last))];
  const ends = [...new Set(rows.map((r) => r.last))], thick = rows.length / DSF;
  console.log(`S9/S10 [${when}] right end, from the capture's pixels (${color}): ${rows.length} device rows = ${thick} px thick, drawn from y ${rows[0]?.y} to ${rows.at(-1)?.y + 1 / DSF} (measured box ${t.top} to ${t.bottom}); every row ends at x ${ends.join(", ")}; the white panel's right edge is drawn at x ${panelEdge.join(", ")} (measured box right ${t.right}; the browser snaps drawing to the pixel grid)`,
    check("S9", `${tag} ${when} square right end`, ends.length === 1 && Math.abs(thick - 4) <= 0.5, JSON.stringify(rows)),
    "line ends on the panel's drawn right edge:", check("S10", `${tag} ${when} drawn end at the panel's edge`, panelEdge.length === 1 && ends[0] === panelEdge[0] && Math.abs(ends[0] - t.right) <= 0.5, `${ends} vs ${panelEdge}`)); }
const b = await launch();
const fails = []; const course_keys = course.drills.keys;
const check = (id, what, cond, detail = "") => { if (!cond) fails.push(`${id} ${what} ${detail}`); return cond ? "ok" : `FAIL(${detail})`; };
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
const strip = (l, extra = []) => { const c = structuredClone(l); delete c.fill; delete c.noteShown; delete c.zz; for (const k of extra) delete c[k]; return c; };
const diff = (a, b) => { const out = []; for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(`${k}: ${JSON.stringify(a[k])} -> ${JSON.stringify(b[k])}`); return out; };
const AT = [0, 0.25, 0.5, 0.625, 0.75, 0.875];
const only = process.argv[2] ? process.argv[2].split(",").map(Number) : [1280, 390, 360];

async function lineChecks(p, tag, when) {
  await box(p).locator(".drills-panel").evaluate((e) => e.scrollIntoView({ block: "center" }));
  const g = await geom(p, SEL); const { panel, track, fill, dots } = g;
  console.log(`[${when}] panel ${JSON.stringify(panel)} radius ${g.panelRadius.join(" ")} overflow ${g.panelOverflow} padding-top ${g.panelPaddingTop}`);
  console.log(`[${when}] track ${JSON.stringify(track)} css height ${g.trackCssHeight} radius ${g.trackRadius.join(" ")} overflow ${g.trackOverflow} bg ${g.trackBg}`);
  console.log(`[${when}] fill  ${JSON.stringify(fill)} css height ${g.fillCssHeight} radius ${g.fillRadius.join(" ")} width style ${g.fillWidthStyle} bg ${g.fillBg}`);
  console.log(`S9 [${when}] thickness about 4 px:`, check("S9", `${tag} ${when} track height`, near(track.height, 4, 0.5), track.height), check("S9", `${tag} ${when} fill height`, near(fill.height, 4, 0.5), fill.height),
    "| square ends (radius 0 on track and fill):", check("S9", `${tag} ${when} radius`, [...g.trackRadius, ...g.fillRadius].every((r) => r === "0px"), [...g.trackRadius, ...g.fillRadius].join()),
    "| not clipped, not transformed:", check("S9", `${tag} ${when} clip`, g.clipping.length === 0 && g.trackTransform === "none", JSON.stringify(g.clipping)),
    "| fill inside the track from its left end:", check("S9", `${tag} ${when} fill box`, near(fill.left, track.left, 0.1) && near(fill.top, track.top, 0.1) && near(fill.bottom, track.bottom, 0.1) && fill.right <= track.right + 0.1));
  console.log(`S10 [${when}] line on the panel's top edge:`, check("S10", `${tag} ${when} top`, near(track.top, panel.top, 0.1), track.top - panel.top), "left:", check("S10", `${tag} ${when} left`, near(track.left, panel.left, 0.1), track.left - panel.left), "right:", check("S10", `${tag} ${when} right`, near(track.right, panel.right, 0.1), track.right - panel.right),
    "| width", track.width, "vs panel", panel.width, check("S10", `${tag} ${when} width`, near(track.width, panel.width, 0.1)),
    "| panel corners still rounded:", check("S10", `${tag} ${when} panel radius`, g.panelRadius.every((r) => parseFloat(r) > 0), g.panelRadius.join()), g.panelRadius.join(" "));
  const cyLine = track.top + track.height / 2;
  console.log(`S11 [${when}] dots:`, dots.length, dots.map((d) => `${d.rect.width}x${d.rect.height} r=${d.radius[0]} centre(${(d.cx - panel.left).toFixed(2)}, ${(d.cy - panel.top).toFixed(2)}) at ${((d.cx - panel.left) / panel.width).toFixed(4)}`).join(" | "));
  console.log(`S11 [${when}] six dots:`, check("S11", `${tag} ${when} count`, dots.length === 6), "round:", check("S11", `${tag} ${when} round`, dots.every((d) => d.radius.every((r) => r === "50%") && near(d.rect.width, d.rect.height, 0.05))),
    "larger than the line:", check("S11", `${tag} ${when} larger`, dots.every((d) => d.rect.height > track.height + 2), dots[0]?.rect.height),
    "centre on the line's centre:", check("S11", `${tag} ${when} cy`, dots.every((d) => near(d.cy, cyLine, 0.1)), dots.map((d) => d.cy - cyLine).join()),
    "centre on its click (panel-left + stop x panel-width):", check("S11", `${tag} ${when} cx`, dots.every((d, i) => near(d.cx, panel.left + AT[i] * panel.width, 0.1)), dots.map((d, i) => (d.cx - panel.left - AT[i] * panel.width).toFixed(2)).join()),
    "max offset px", Math.max(...dots.map((d, i) => Math.abs(d.cx - panel.left - AT[i] * panel.width))).toFixed(3));
  console.log(`S12 [${when}] first dot: left ${dots[0].rect.left} vs panel left ${panel.left} (hangs ${(panel.left - dots[0].rect.left).toFixed(2)} px outside), box left ${g.box.left}, box padding ${g.boxPadding}, box overflow ${g.boxOverflow}`);
  console.log(`S12 [${when}] every dot on top at its centre and four edges:`, check("S12", `${tag} ${when} hits`, dots.every((d) => d.hits.every(Boolean)), JSON.stringify(dots.map((d) => d.hits))),
    "| no clipping ancestor:", check("S12", `${tag} ${when} ancestors`, g.clipping.length === 0, JSON.stringify(g.clipping)),
    "| inside the viewport:", check("S12", `${tag} ${when} viewport`, dots.every((d) => d.inViewport)),
    "| first dot inside the outer box:", check("S12", `${tag} ${when} in box`, dots[0].rect.left >= g.box.left, `${dots[0].rect.left} vs ${g.box.left}`),
    "| page sideways overflow", g.docOverflow, g.bodyOverflow, "can scroll sideways by", g.canScrollSideways, check("S12", `${tag} ${when} overflow`, g.docOverflow <= 0 && g.bodyOverflow <= 0 && g.canScrollSideways === 0),
    "| overlaps a control:", check("S12", `${tag} ${when} interactive`, dots.every((d) => d.overlapsInteractive.length === 0), JSON.stringify(dots.map((d) => d.overlapsInteractive))),
    "| ancestors that clip but do not reach a dot:", JSON.stringify(g.notCutting), "| under the dots:", JSON.stringify([...new Set(dots.flatMap((d) => d.under))]));
  console.log(`S13 [${when}] top row starts below the dots:`, check("S13", `${tag} ${when} head below dots`, g.head.top >= Math.max(...dots.map((d) => d.rect.bottom)), `${g.head.top} vs ${dots[0].rect.bottom}`), "gap", (g.head.top - dots[0].rect.bottom).toFixed(2));
  return g;
}
// Is the dot fully painted? Read the capture's pixels around it: the ring at 5 px from the centre in 8 directions, and the centre.
async function painted(p, g, i, tag, when, scale) {
  const d = g.dots[i], pad = 4, clip = { x: d.rect.left - pad, y: d.rect.top - pad, width: d.rect.width + 2 * pad, height: d.rect.height + 2 * pad };
  const buf = await p.screenshot({ clip }); const c = [d.cx - clip.x, d.cy - clip.y], k = 5 * Math.SQRT1_2;
  const pts = [[0, 0], [-5, 0], [5, 0], [0, -5], [0, 5], [-k, -k], [k, -k], [-k, k], [k, k], [-7.5, 0], [7.5, 0]].map(([dx, dy]) => [c[0] + dx, c[1] + dy]);
  const px = await pixels(b, buf, scale, pts); const ring = px.slice(1, 9);
  console.log(`S12 [${when}] dot ${i + 1} pixels: centre ${px[0]} | ring at 5 px (L R T B and diagonals) ${ring.join(" ")} | 7.5 px left ${px[9]} right ${px[10]}`,
    check("S12", `${tag} ${when} dot ${i + 1} painted`, new Set(ring).size === 1, ring.join(" ")));
  return px;
}

for (const width of only) for (const [name, url] of [["ex1-C6", L1], ["251", L251]]) {
  const tag = `${width}px ${name}`; console.log(`\n==== ${tag}`);
  const DSF = 4;
  const p = await newPage(b, { viewport: { width, height: 900 }, deviceScaleFactor: DSF });
  await open(p, SITE + url);
  await box(p).locator(".drills-panel").evaluate((e) => e.scrollIntoView({ block: "center" }));
  const idle = await layout(p);
  const shot = (n) => box(p).locator(".drills-panel").screenshot({ path: `${EV}147r3-${n}-${width}px-${name}.png` });
  const corner = async (n, side, g) => { const w = 84, h = 52; const x = side === "left" ? g.panel.left - 18 : g.panel.right - w + 18; await p.screenshot({ path: `${EV}147r3-corner-${side}-${n}-${width}px-${name}.png`, clip: { x, y: g.panel.top - 14, width: w, height: h } }); };

  const g0 = await lineChecks(p, tag, "idle");
  for (const i of [0, 1, 5]) await painted(p, g0, i, tag, "idle", DSF);
  await corner("idle", "left", g0); await corner("idle", "right", g0);
  await squareEnd(p, g0, tag, "idle", "214,205,240", DSF);

  // S13: the number's place.
  const { panel, head, chord, number, note, score } = idle;
  console.log("S13 head", JSON.stringify(head), "chord", JSON.stringify(chord), "number", JSON.stringify(number), "note", JSON.stringify(note));
  console.log("S13 same line:", check("S13", tag + " line", number.top < chord.bottom && number.bottom > chord.top && number.top >= head.top - 0.5 && number.bottom <= head.bottom + 0.5),
    "after chord:", check("S13", tag + " after chord", number.left - idle.chordText.right >= 4, `${number.left} vs ${idle.chordText.right}`), "gap to the name's words", (number.left - idle.chordText.right).toFixed(1), "| number's room centred on the box:", check("S13", tag + " centred", Math.abs(offCentre(idle)) < 1, offCentre(idle)), "off by", offCentre(idle).toFixed(2), "| row height 24:", check("S14", tag + " row 24", near(head.height, 24, 0.1), head.height), "|",
    "before note:", check("S13", tag + " before note", number.right <= note.left + 0.5, `${number.right} vs ${note.left}`),
    "chord on one line:", check("S13", tag + " chord lines", idle.chordLines === 1, idle.chordLines),
    "score right under the row:", check("S13", tag + " no extra row", near(score.top, head.bottom, 1), `${score.top} vs ${head.bottom}`), "row height", head.height);

  // S15: the muted note in each wording.
  for (const [label, clicks] of [["Piano muted", ["piano"]], ["both", ["backing"]], ["Drums muted", ["piano"]]]) {
    for (const s of clicks) await stem(p, s).click();
    const l = await layout(p), n = l.noteShown;
    console.log(`S15 note "${n?.text}"`, "words (font boxes)", JSON.stringify(n?.rect), "lines box", JSON.stringify(n?.boxRect), "row", l.head.top, l.head.bottom, "lines", n?.lines,
      "in row:", check("S15", `${tag} ${label} row`, n && n.boxRect.top >= l.head.top - 0.5 && n.boxRect.bottom <= l.head.bottom + 0.5, n && `${n.boxRect.top}-${n.boxRect.bottom} vs ${l.head.top}-${l.head.bottom}`),
      "lines as designed:", check("S15", `${tag} ${label} lines`, n?.lines === (label === "both" && width <= 640 ? 2 : 1), n?.lines),
      "clear of number:", check("S15", `${tag} ${label} overlap`, n && n.rect.left >= l.number.right - 0.5, n && `${n.rect.left} vs ${l.number.right}`), "gap", n && (n.rect.left - l.number.right).toFixed(1),
      "inside panel:", check("S15", `${tag} ${label} inside`, n && n.rect.right <= l.panel.right + 0.5),
      "nothing moved:", check("S15", `${tag} ${label} moved`, diff(strip(idle), strip(l)).length === 0, diff(strip(idle), strip(l)).join("; ")));
  }
  await stem(p, "piano").click(); // both muted again, the longest wording, for the states below
  let widest = { w: 0 }; const home = await box(p).locator('.drills-keys button[aria-pressed="true"]').getAttribute("data-key");
  for (const k of course_keys) { await keyBtn(p, k).click(); const l = await layout(p); if (l.chordText.width > widest.w) widest = { k, w: l.chordText.width, text: await box(p).locator(".drills-chord").textContent(), l }; }
  { const l = widest.l, n = l.noteShown;
    console.log(`S15 widest chord "${widest.text}" (key ${widest.k})`, "chord words", JSON.stringify(l.chordText), "number", JSON.stringify(l.number), "note", JSON.stringify(n.rect), "lines", n.lines, "chord lines", l.chordLines, "note clear of number by", (n.rect.left - l.number.right).toFixed(1),
      check("S15", `${tag} widest chord`, l.chordLines === 1 && n.lines === (width <= 640 ? 2 : 1) && l.number.left - l.chordText.right >= 4 && n.rect.left - l.number.right >= 4 && Math.abs(offCentre(l)) < 1 && near(l.head.height, idle.head.height), `chordLines ${l.chordLines} noteLines ${n.lines} head ${l.head.height} vs ${idle.head.height}`));
    await keyBtn(p, widest.k).click(); await tempo(p, 60); await play(p).click(); await waitPassed(p, 5); await p.waitForTimeout(150);
    const c = await layout(p); console.log("S15 widest chord while counting:", (await cue(p)).n, check("S15", `${tag} widest counting`, c.chordLines === 1 && c.noteShown.lines === (width <= 640 ? 2 : 1) && Math.abs(offCentre(c)) < 1 && near(c.head.height, idle.head.height) && c.number.left - c.chordText.right >= 4, JSON.stringify(c.head)));
    await shot("s15-widest-chord-count-3-both-muted"); await play(p).click(); }
  await keyBtn(p, home).click();
  await p.waitForFunction((s) => document.querySelector(s + " .keyboard svg"), SEL); await p.waitForTimeout(400);
  const idle2 = await layout(p); console.log("back on the home key, same as at first:", check("S14", tag + " home again", diff(strip(idle), strip(idle2)).length === 0, diff(strip(idle), strip(idle2)).join("; ")));

  // S14: nothing moves between states. S16: cursor and keyboard chart. Captures in mid count-in at 40 bpm.
  const same = (state, l, extra) => { const d = diff(strip(idle, extra), strip(l, extra)); console.log(`S14 ${state}:`, check("S14", `${tag} ${state}`, d.length === 0, d.join("; "))); };
  await stem(p, "piano").click(); await stem(p, "backing").click(); // sounds back on for the owner's captures
  { const l = await layout(p); same("sounds back on", l); }
  await tempo(p, 40); await repeats(p, 1).click();
  await play(p).click(); same("just after Play (loading/lead-in) " + JSON.stringify((await cue(p)).state), await layout(p));
  for (let i = 1; i <= 6; i++) { await waitPassed(p, i); const c = await cue(p), l = await layout(p); same(`count ${i} shows "${c.n}"`, l);
    { const o = await p.evaluate((SEL) => { const el = document.querySelector(SEL), r = document.createRange(); r.selectNodeContents(el.querySelector(".drills-count-in-number")); const g = r.getBoundingClientRect(), q = el.querySelector(".drills-panel").getBoundingClientRect(), d = el.querySelectorAll(".drills-count-in-stop")[2].getBoundingClientRect(); return { panel: (g.left + g.right) / 2 - (q.left + q.right) / 2, dot3: (g.left + g.right) / 2 - (d.left + d.right) / 2 }; }, SEL);
      console.log(`S13 digit "${c.n}" centre minus box centre ${o.panel.toFixed(2)} px, minus third dot's centre ${o.dot3.toFixed(2)} px`, check("S13", `${tag} digit ${i} centred`, Math.abs(o.panel) < 1, o.panel)); }
    if (i === 2) {
      const nr = await p.evaluate((SEL) => { const el = document.querySelector(SEL), n = el.querySelector(".drills-count-in-number"), r = document.createRange(); r.selectNodeContents(n); const g = r.getBoundingClientRect(), f = el.getBoundingClientRect(), cs = getComputedStyle(n); return { left: g.left - f.left, right: g.right - f.left, top: g.top - f.top, bottom: g.bottom - f.top, font: cs.fontSize, weight: cs.fontWeight, color: cs.color }; }, SEL);
      const dotsBottom = Math.max(...l.stops.map((s) => s.bottom));
      console.log("S13 the digit's own box", JSON.stringify(nr), "inside its reserved room:", check("S13", tag + " digit room", nr.left >= l.number.left - 0.5 && nr.right <= l.number.right + 0.5), "clear of chord:", check("S13", tag + " digit chord", nr.left - l.chordText.right >= 4, `${nr.left} vs ${l.chordText.right}`), "gap to chord", (nr.left - l.chordText.right).toFixed(1),
        "clear of note room:", check("S13", tag + " digit note", nr.right <= l.note.left + 0.5, `${nr.right} vs ${l.note.left}`), "gap to note room", (l.note.left - nr.right).toFixed(1),
        "number's row below the dots:", check("S13", tag + " digit dots", l.number.top >= dotsBottom - 0.5, `${l.number.top} vs ${dotsBottom}`));
      console.log("S16 during the count-in: cursor hidden", c.cursorHidden, "keys lit", c.lit, check("S16", tag + " count-in quiet", c.cursorHidden && c.lit === 0)); }
    if (i === 3) { await p.waitForTimeout(250); const g = await lineChecks(p, tag, "counting, 3 dots passed");
      console.log("S11 [counting] passed dots", g.dots.map((d) => d.passed ? "passed" : "-").join(" "), "| colours passed", g.dots[0].bg, g.dots[0].border, "| not passed", g.dots[5].bg, g.dots[5].border);
      for (const i of [0, 2, 5]) await painted(p, g, i, tag, "counting", DSF);
      await corner("counting", "left", g); await corner("counting", "right", g);
      await shot("panel-mid-count-in"); await box(p).screenshot({ path: `${EV}147r3-whole-box-mid-count-in-${width}px-${name}.png` }); } }
  await waitBlock(p); await p.waitForTimeout(120);
  { const c = await cue(p), l = await layout(p); same("playing (beat one passed)", l);
    const g = await p.evaluate((SEL) => { const el = document.querySelector(SEL), f = el.getBoundingClientRect(), r = (s) => { const x = el.querySelector(s).getBoundingClientRect(); return { left: x.left - f.left, right: x.right - f.left, top: x.top - f.top, bottom: x.bottom - f.top }; }; const dots = [...el.querySelectorAll(".drills-count-in-stop")].map((d) => d.getBoundingClientRect().bottom - f.top); return { cursor: r(".drills-cursor"), score: r(".drills-score"), kb: r(".keyboard"), panel: r(".drills-panel"), bar: r(".drills-count-in"), dotsBottom: Math.max(...dots) }; }, SEL);
    console.log("S16 on beat one:", JSON.stringify(c), "cursor", JSON.stringify(g.cursor));
    console.log("S16 cursor shown inside the score, below the line and dots:", check("S16", tag + " cursor", !c.cursorHidden && g.cursor.top >= g.score.top - 1 && g.cursor.bottom <= g.score.bottom + 1 && g.cursor.top >= g.dotsBottom, JSON.stringify(g)), "keys lit:", check("S16", tag + " keys lit", c.lit > 0, c.lit),
      "chart inside the panel under the score:", check("S16", tag + " chart", g.kb.top >= g.score.bottom - 1 && g.kb.bottom <= g.panel.bottom + 0.5 && g.kb.left >= g.panel.left - 0.5 && g.kb.right <= g.panel.right + 0.5, JSON.stringify(g)),
      "score and chart where they were when idle:", check("S16", tag + " unshifted", JSON.stringify(l.score) === JSON.stringify(idle.score) && JSON.stringify(l.keyboard) === JSON.stringify(idle.keyboard) && JSON.stringify(l.keyboardSvg) === JSON.stringify(idle.keyboardSvg)),
      "line full:", check("S16", tag + " bar full", c.bar === "100%" && c.passed === 6 && c.n === "", JSON.stringify(c)));
    const gg = await lineChecks(p, tag, "playing, line full"); await squareEnd(p, gg, tag, "full", "91,63,168", DSF); await corner("full", "left", gg); await corner("full", "right", gg);
    console.log("S9 [full] fill is the track's whole width:", check("S9", tag + " full width", near(gg.fill.width, gg.track.width, 0.1), `${gg.fill.width} vs ${gg.track.width}`));
    await shot("s16-playing-beat-one"); }
  await play(p).click(); { const c = await cue(p); same("after Stop", await layout(p)); console.log("   cue after Stop", JSON.stringify(c), check("S14", tag + " stop resets", c.bar === "0%" && c.passed === 0 && c.n === "")); }
  await tempo(p, 240); await play(p).click(); await waitBlock(p); await waitState(p, "idle");
  { const c = await cue(p); same("after the end of a 1x run", await layout(p)); console.log("   cue at end", JSON.stringify(c), check("S14", tag + " end resets", c.bar === "0%" && c.passed === 0 && c.n === "")); }
  await repeats(p, 4).click(); await play(p).click(); await waitState(p, "assess", 90000);
  { const c = await cue(p), l = await layout(p); same("at the self-assessment question (panel and everything in it)", l, ["box", "transport", "controls", "progress"]);
    console.log("   cue at question", JSON.stringify(c), check("S14", tag + " question resets", c.bar === "0%" && c.passed === 0 && c.n === ""), "| box height idle", idle.box.height, "at question", l.box.height, "(the question adds its own lines under the controls, as before this change)"); }
  console.log("page errors", JSON.stringify(p.errors)); if (p.errors.length) fails.push(`${tag} page errors`);
  await p.context().close();
}
console.log("\nFAILS", fails.length); for (const f of fails) console.log(" -", f);
await b.close();
