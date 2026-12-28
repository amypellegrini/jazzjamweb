import { launch, EV } from "./lib.mjs"; import { readFileSync, readdirSync } from "node:fs";
const b = await launch(); const p = await b.newPage({ viewport: { width: 1360, height: 800 } });
for (const [out, re] of [["147-sheet-count-in-60bpm.png", /s4-60/], ["147-sheet-states-and-parts.png", /s9|s11|s6/]]) {
  await p.setContent("<style>body{display:grid;grid-template-columns:1fr 1fr;gap:12px;font:14px sans-serif}img{width:100%}</style>" + readdirSync(EV).filter((f) => f.endsWith(".png") && re.test(f)).map((f) => `<div>${f}<br><img src="data:image/png;base64,${readFileSync(EV + f, "base64")}"></div>`).join(""));
  await p.screenshot({ path: EV + out, fullPage: true }); }
await b.close();
