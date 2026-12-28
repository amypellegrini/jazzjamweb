import { launch, EV } from "./lib.mjs"; import { readFileSync, readdirSync } from "node:fs";
const b = await launch(); const p = await b.newPage({ viewport: { width: 1360, height: 800 } });
const files = readdirSync(EV).filter((f) => f.endsWith(".png") && !f.includes("-sheet-"));
const label = (f) => f.replace("147r2-", "").replace(".png", "");
const sheets = [
  ["147r2-sheet-corners-1280px.png", /corner-(left|right)-(idle|counting|full)-1280px-ex1/, 2, "width:100%;image-rendering:pixelated", (a, b) => ["idle", "counting", "full"].findIndex((s) => a.includes(s)) - ["idle", "counting", "full"].findIndex((s) => b.includes(s)) || a.localeCompare(b)],
  ["147r2-sheet-corners-phone.png", /corner-(left|right)-(idle|counting|full)-(390px-251|360px-ex1)/, 4, "width:100%;image-rendering:pixelated"],
  ["147r2-sheet-panel-three-widths.png", /panel-mid-count-in/, 3, "max-width:100%"],
  ["147r2-sheet-states.png", /s16-playing-beat-one-(1280|360)px-ex1|s15-widest-chord-count-3-both-muted-(360|1280)px-251|s20-demo-box-panel-(1280|360)|s19|s6-/, 2, "max-width:100%"],
  ["147r2-sheet-count-in-60bpm.png", /s4-60/, 2, "max-width:100%"],
];
for (const [out, re, cols, img, sort] of sheets) {
  const pick = files.filter((f) => re.test(f)).sort(sort ?? undefined);
  await p.setContent(`<style>body{display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px;font:13px sans-serif;background:#eee;padding:10px;align-items:start;margin:0}img{${img};border:1px solid #ccc}</style>` + pick.map((f) => `<div>${label(f)}<br><img src="data:image/png;base64,${readFileSync(EV + f, "base64")}"></div>`).join(""));
  await p.waitForTimeout(300); await p.screenshot({ path: EV + out, fullPage: true }); console.log(out, pick.length); }
await b.close();
