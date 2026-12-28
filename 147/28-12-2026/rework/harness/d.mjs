import { launch, newPage, open, layout, SITE, L251, SEL } from "./lib.mjs";
const b = await launch(); const p = await newPage(b, { viewport: { width: 360, height: 900 } }); await open(p, SITE + L251);
const l = await layout(p); console.log(JSON.stringify({ panel: l.panel, keyboard: l.keyboard, svg: l.keyboardSvg }));
console.log(await p.evaluate((s) => { const k = document.querySelector(s + " .keyboard"), c = getComputedStyle(k); return { overflowX: c.overflowX, scrollW: k.scrollWidth, clientW: k.clientW ?? k.clientWidth }; }, SEL));
await b.close();
