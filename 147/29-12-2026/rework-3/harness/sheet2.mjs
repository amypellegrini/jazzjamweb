import { launch, EV } from "./lib.mjs"; import { readFileSync, readdirSync } from "node:fs";
const b = await launch(); const p = await b.newPage({ viewport: { width: 1360, height: 800 } }); const all = readdirSync(EV);
for (const [out, cols, files] of [
 ["147r3-sheet-muted-notes.png", 2, ["s15-widest-chord-count-3-both-muted-1280px-251","s15-widest-chord-count-3-both-muted-390px-251","s16-641px-both-muted","s15-widest-chord-count-3-both-muted-360px-251","s16-640px-both-muted","s15-widest-chord-count-3-both-muted-360px-ex1-C6"]],
 ["147r3-sheet-count-in-60bpm.png", 2, [1,2,3,4,5,6].map((i) => `s4-60bpm-click${i}`).concat("s4-60bpm-click7-beat-one")],
 ["147r3-sheet-corners.png", 4, all.filter((f) => /corner-(left|right)-(counting|full)-(1280|360)px-ex1/.test(f)).map((f) => f.slice(6, -4))]]) {
 await p.setContent(`<style>body{display:grid;grid-template-columns:repeat(${cols},1fr);gap:14px;font:13px sans-serif;background:#eee;padding:10px;align-items:start;margin:0}img{max-width:100%;border:1px solid #ccc}</style>` + files.map((f) => `<div>${f}<br><img src="data:image/png;base64,${readFileSync(EV + "147r3-" + f + ".png", "base64")}"></div>`).join(""));
 await p.waitForTimeout(300); await p.screenshot({ path: EV + out, fullPage: true }); }
await b.close();
