import { launch, EV } from "./lib.mjs"; import { readFileSync, readdirSync } from "node:fs";
const b = await launch(); const p = await b.newPage({ viewport: { width: 1360, height: 800 } });
const files = readdirSync(EV).filter((f) => f.endsWith(".png") && !f.includes("-sheet-"));
for (const [out, re, cols] of [["147r-sheet-count-in-60bpm.png", /s4-60/, 2], ["147r-sheet-top-edge-three-widths.png", /s10-count-3-both-muted/, 3], ["147r-sheet-phone-whole-box.png", /s10-whole-box-count-3-(360|390)px/, 4],
  ["147r-sheet-states.png", /s9-idle-both-muted-(1280|360)px-ex1|s13-playing-beat-one-(1280|360)px-ex1|s12-widest-chord-count-3-both-muted-360|s17|s16|s6-/, 2]]) {
  const pick = files.filter((f) => re.test(f)).sort();
  await p.setContent(`<style>body{display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px;font:13px sans-serif;background:#eee;padding:10px;align-items:start}img{max-width:100%;border:1px solid #ccc}</style>` + pick.map((f) => `<div>${f.replace("147r-", "").replace(".png", "")}<br><img src="data:image/png;base64,${readFileSync(EV + f, "base64")}"></div>`).join(""));
  await p.screenshot({ path: EV + out, fullPage: true }); console.log(out, pick.length); }
await b.close();
