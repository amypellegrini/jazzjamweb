// S15, S16: every chord name x every key x every muted-note wording x widths, and the 641/640 breakpoint.
import { launch, newPage, open, layout, tempo, box, play, waitPassed, waitBlock, stem, cue, SITE, L251, EV, SEL, course, offCentre } from "./lib.mjs";
const b = await launch(), fails = []; const WIDTHS = [1280, 768, 641, 640, 414, 390, 360, 320];
const worst = {}; const names = new Set(); let n = 0; const seenDrill = new Set();
const pages = course.exercises.map((e) => course.lessons.find((l) => l.slug === e.lesson));
async function lane(list) { const p = await newPage(b);
  for (const l of list) { await p.setViewportSize({ width: 1280, height: 900 }); await open(p, SITE + l.url);
    for (const w of WIDTHS) { await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(60);
      const rows = await p.evaluate(() => { const el = document.querySelector(qa.SEL), out = [], st = (s) => el.querySelector(`.drills-sound button[data-stem="${s}"]`);
        for (const k of el.querySelectorAll(".drills-keys button[data-key]")) { k.click();
          for (const [label, c] of [["none", []], ["piano", ["piano"]], ["both", ["backing"]], ["drums", ["piano"]]]) { c.forEach((s) => st(s).click()); const L = qa.layout(); out.push({ label, chord: el.querySelector(".drills-chord").textContent, L }); }
          st("backing").click(); }
        return out; });
      for (const { label, chord, L } of rows) { n++; names.add(chord); const N = L.noteShown, off = Math.abs(offCentre(L)), gl = L.number.left - L.chordText.right, gr = N ? N.rect.left - L.number.right : null;
        const x = (worst[w] ??= { off: 0, chordGap: 1e9, noteGap: 1e9, head: new Set(), lines: {}, bad: 0 });
        x.off = Math.max(x.off, off); if (gl < x.chordGap) { x.chordGap = gl; x.chordAt = chord; } if (N && gr < x.noteGap) { x.noteGap = gr; x.noteAt = N.text; } x.head.add(L.head.height); if (N) (x.lines[N.text] ??= new Set()).add(N.lines);
        const good = off < 1 && gl >= 4 && (!N || (gr >= 4 && N.rect.right <= L.head.right + 1 && N.rect.top >= L.stops[0].bottom && N.rect.bottom <= L.score.top + 1)) && L.head.height === 24 && L.chordLines === 1 && L.docOverflow <= 0 && (label === "none") === !N;
        if (!good) { x.bad++; if (w !== 320) fails.push(`${l.slug} ${w} ${label} ${chord} off ${off} gaps ${gl}/${gr} head ${L.head.height} chordLines ${L.chordLines} note ${JSON.stringify(N)} overflow ${L.docOverflow}`); } } } }
  console.log("page errors", JSON.stringify(p.errors)); await p.context().close(); }
const third = Math.ceil(pages.length / 3); await Promise.all([0, 1, 2].map((i) => lane(pages.slice(i * third, (i + 1) * third))));
console.log("S15 combinations measured", n, "lessons", pages.length, "different chord names", names.size);
for (const w of WIDTHS) { const x = worst[w]; console.log(`${w}px: number off centre at most ${x.off.toFixed(2)} px | smallest gap name-number ${x.chordGap.toFixed(1)} (${x.chordAt}) | smallest gap number-note ${x.noteGap.toFixed(1)} (${x.noteAt}) | row height ${[...x.head]} | note lines ${Object.entries(x.lines).map(([k, v]) => k + ": " + [...v]).join("; ")} | bad ${x.bad}${w === 320 ? " (320 px is extra, recorded only)" : ""}`); }
// S16
const p = await newPage(b, { deviceScaleFactor: 2, viewport: { width: 641, height: 900 } }); await open(p, SITE + L251); await box(p).locator('[data-key="Db"]').click(); await stem(p, "piano").click(); await stem(p, "backing").click(); await tempo(p, 40); await play(p).click(); await waitPassed(p, 1);
for (const [w, k] of [[641, 2], [640, 3], [641, 4], [390, 5], [1280, 6]]) { await p.setViewportSize({ width: w, height: 900 }); await waitPassed(p, k); await p.waitForTimeout(120); const L = await layout(p), c = await cue(p), dot = await box(p).locator(".drills-note-dot").evaluate((e) => getComputedStyle(e).display);
  const good = Math.abs(offCentre(L)) < 1 && L.noteShown.lines === (w <= 640 ? 2 : 1) && (dot === "none") === (w <= 640) && L.head.height === 24 && c.n === ["", "1", "2", "1", "2", "3", "4"][k] && L.stops.every((s, i) => Math.abs((s.left + s.right) / 2 - L.panel.left - [0, .25, .5, .625, .75, .875][i] * L.panel.width) < 0.6);
  if (!good) fails.push("S16 " + w); console.log(`S16 resized to ${w} at count ${k}: shows "${c.n}", off centre ${offCentre(L).toFixed(2)}, note lines ${L.noteShown.lines}, dot ${dot}, row ${L.head.height}, dots on their clicks`, good ? "ok" : "FAIL");
  if (w === 641 || w === 640) await box(p).locator(".drills-panel").screenshot({ path: `${EV}147r3-s16-${w}px-both-muted.png` }); }
await waitBlock(p); console.log("S16 beat one reached:", JSON.stringify(await cue(p)));
console.log("FAILS", fails.length); fails.slice(0, 30).forEach((f) => console.log(" -", f)); await b.close();
