// S20: the boxes on "How to use this course".
import { launch, SITE, EV } from "./lib.mjs"; import { geom } from "./geom.mjs";
const b = await launch(); const fails = []; const AT = [0, 0.25, 0.5, 0.625, 0.75, 0.875];
const check = (id, what, cond, detail = "") => { if (!cond) fails.push(`${id} ${what} ${detail}`); return cond ? "ok" : `FAIL(${detail})`; };
const near = (a, b, tol = 0.1) => Math.abs(a - b) <= tol;
for (const width of [1280, 390, 360]) {
  console.log(`\n==== S20 how-to page ${width}px`);
  const ctx = await b.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 4 }); const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(String(e)));
  await p.route("https://plausible.io/**", (r) => r.fulfill({ body: "" }));
  await p.goto(SITE + "/courses/block-chords/how-to-use-this-course/"); await p.waitForFunction(() => [...document.querySelectorAll("section.drills")].every((e) => e.drills && e.querySelector(".keyboard svg"))); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
  const ids = await p.evaluate(() => [...document.querySelectorAll("section.drills")].map((e) => ({ id: e.id, demo: e.hasAttribute("data-demo") })));
  console.log("boxes", ids.length, JSON.stringify(ids));
  for (const { id, demo } of ids) { const sel = `#${id}`; await p.locator(sel + " .drills-panel").evaluate((e) => e.scrollIntoView({ block: "center" }));
    const g = await geom(p, sel), { panel, track, fill, dots } = g;
    const x = await p.evaluate((s) => { const el = document.querySelector(s), n = el.querySelector(".drills-count-in-number").getBoundingClientRect(), ch = el.querySelector(".drills-chord").getBoundingClientRect(); return { state: el.dataset.state, playDisabled: el.querySelector(".drills-play").disabled, passed: el.querySelectorAll(".drills-count-in-stop[data-passed]").length, number: el.querySelector(".drills-count-in-number").textContent, numberOffCentre: (n.left + n.right) / 2 - (el.querySelector(".drills-panel").getBoundingClientRect().left + el.querySelector(".drills-panel").getBoundingClientRect().right) / 2, rowHeight: el.querySelector(".drills-panel-head").getBoundingClientRect().height, numberOnChordLine: n.top < ch.bottom && n.bottom > ch.top && n.left >= ch.right }; }, sel);
    const good = dots.length === 6 && x.passed === 0 && fill.width === 0 && x.number === "" && near(track.top, panel.top) && near(track.left, panel.left) && near(track.right, panel.right) && near(track.height, 4, 0.5) && [...g.trackRadius, ...g.fillRadius].every((r) => r === "0px") && g.panelRadius.every((r) => parseFloat(r) > 0)
      && dots.every((d, i) => d.radius[0] === "50%" && near(d.rect.width, 12, 0.5) && near(d.cx, panel.left + AT[i] * panel.width) && near(d.cy, track.top + 2) && d.hits.every(Boolean) && d.overlapsInteractive.length === 0 && d.inViewport) && g.clipping.length === 0 && g.docOverflow <= 0 && g.canScrollSideways === 0 && dots[0].rect.left >= g.box.left && x.numberOnChordLine && Math.abs(x.numberOffCentre) < 1 && x.rowHeight === 24 && g.head.top >= dots[0].rect.bottom && (!demo || x.playDisabled);
    console.log(`${id} ${demo ? "(demo)" : "(playable)"}`, JSON.stringify(x), `| line ${track.width}x${track.height} at panel top/left/right offsets ${(track.top - panel.top).toFixed(2)}/${(track.left - panel.left).toFixed(2)}/${(track.right - panel.right).toFixed(2)}, radius ${g.trackRadius[0]}, panel radius ${g.panelRadius[0]} | dots ${dots.length} of ${dots[0].rect.width} px at ${dots.map((d) => ((d.cx - panel.left) / panel.width).toFixed(3)).join(" ")} | first dot hangs ${(panel.left - dots[0].rect.left).toFixed(2)} px left of the panel, box left ${g.box.left} | sideways overflow ${g.docOverflow} | fill ${fill.width}`, check("S20", `${width}px ${id}`, good, JSON.stringify(g).slice(0, 600)));
    if (demo) { await p.locator(sel + " .drills-panel").screenshot({ path: `${EV}147r3-s20-demo-box-panel-${width}px.png` }); if (width !== 390) await p.locator(sel).screenshot({ path: `${EV}147r3-s20-demo-box-whole-${width}px.png` }); } }
  const demo = p.locator("section.drills[data-demo]").first();
  await demo.locator('[data-assessment="done"]').click(); const after = await demo.evaluate((el) => ({ passed: el.querySelectorAll("[data-passed]").length, n: el.querySelector(".drills-count-in-number").textContent, fill: el.querySelector(".drills-count-in-fill").style.width }));
  console.log("demo after an answer", JSON.stringify(after), check("S20", `${width}px demo after answer`, after.passed === 0 && after.n === ""));
  const live = p.locator("section.drills:not([data-demo])").first();
  if (await live.count()) { for (let i = 0; i < 36; i++) await live.locator('.drills-step[data-step="1"]').click();
    await live.evaluate((el) => { window.seen = []; new MutationObserver(() => { const t = el.querySelector(".drills-count-in-number").textContent; if (t && window.seen.at(-1) !== t) window.seen.push(t); }).observe(el.querySelector(".drills-count-in-number"), { childList: true, characterData: true, subtree: true }); });
    await live.locator(".drills-play").click(); await p.waitForFunction(() => +document.querySelector("section.drills:not([data-demo])").dataset.block >= 0, null, { timeout: 30000 });
    const s = await p.evaluate(() => window.seen.join(" ")); const d = await demo.evaluate((el) => ({ passed: el.querySelectorAll("[data-passed]").length, n: el.querySelector(".drills-count-in-number").textContent }));
    console.log("playable box on the how-to page counted:", s, check("S20", `${width}px how-to live`, s === "1 2 1 2 3 4"), "| demo box meanwhile", JSON.stringify(d), check("S20", `${width}px demo untouched`, d.passed === 0 && d.n === ""));
    await live.locator(".drills-play").click(); }
  console.log("page errors", JSON.stringify(errors)); if (errors.length) fails.push(`S20 ${width} page errors`);
  await ctx.close();
}
console.log("\nFAILS", fails.length); for (const f of fails) console.log(" -", f);
await b.close();
