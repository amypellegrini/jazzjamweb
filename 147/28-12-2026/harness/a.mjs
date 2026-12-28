import { launch, newPage, open, tempo, run, analyse, box, btn, SITE, L1 } from "./lib.mjs";
import { readFileSync } from "node:fs";
const b = await launch();
const p = await newPage(b); await open(p);
console.log("== S1/S2 stand-in");
for (const t of [60, 40, 120, 240]) for (let i = 0; i < 3; i++) { await tempo(p, t); console.log(t, JSON.stringify(analyse(await run(p)))); }
console.log("== S3 same page 60 -> 180 -> 60");
for (const t of [60, 180, 60]) { await tempo(p, t); console.log(t, JSON.stringify(analyse(await run(p)))); }
console.log("== S8 production render");
const q = await newPage(b);
const D = "C:/Users/amyvp/jazzjam-workbench/.scratch/pqa-1228/work-147/real/";
await q.route("https://api.jazzjam.app/**", (r) => { const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*" };
  if (u.pathname.endsWith("/render")) return r.fulfill({ headers: cors, contentType: "application/json", body: readFileSync(D + `r${u.searchParams.get("tempo")}.json`) });
  const m = u.pathname.match(/-(\d+)bpm-x1-(piano|backing)\.mp3$/); if (m) return r.fulfill({ headers: cors, contentType: "audio/mpeg", body: readFileSync(D + `${m[1]}-${m[2]}`) });
  return r.fulfill({ status: 204, headers: cors, body: "" }); });
await q.route("**" + L1, async (r) => { const res = await r.fetch(); const h = await res.text(); const n = h.replace('"endpoint":""', '"endpoint":"https://api.jazzjam.app"'); if (n === h) throw Error("no endpoint"); await r.fulfill({ response: res, body: n }); });
await open(q); await btn(q, "1×").click();
for (const t of [60, 120]) for (let i = 0; i < 3; i++) { await tempo(q, t); console.log(t, JSON.stringify(analyse(await run(q)))); }
console.log("errors", p.errors, q.errors); await b.close();
