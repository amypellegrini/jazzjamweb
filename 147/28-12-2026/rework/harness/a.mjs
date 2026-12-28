// S1, S2, S3, S7 (stand-in sound) and S8 (production audio, served locally).
import { launch, newPage, open, tempo, run, analyse, ok, repeats, L1 } from "./lib.mjs";
import { REAL } from "./lib.mjs";
import { readFileSync } from "node:fs";
const b = await launch();
const p = await newPage(b); await open(p);
console.log("standin note:", await p.locator("article section.drills .drills-standin").first().isVisible());
console.log("== S1/S2/S7 stand-in sound");
for (const t of [60, 40, 90, 120, 240]) for (let i = 0; i < 3; i++) { await tempo(p, t); const a = analyse(await run(p)); console.log(t, ok(a) ? "ok" : "BAD", JSON.stringify(a)); }
console.log("== S3 same page 60 -> 180 -> 60");
for (const t of [60, 180, 60]) { await tempo(p, t); const a = analyse(await run(p)); console.log(t, ok(a) ? "ok" : "BAD", JSON.stringify(a)); }
console.log("== S8 production render");
const q = await newPage(b);
const posted = [];
await q.route("https://api.jazzjam.app/**", (r) => { const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*" };
  if (r.request().method() !== "GET") { posted.push(r.request().method() + " " + u.pathname); return r.fulfill({ status: 204, headers: cors, body: "" }); } // usage events: dropped, never sent
  if (u.pathname.endsWith("/render")) return r.fulfill({ headers: cors, contentType: "application/json", body: readFileSync(REAL + `r${u.searchParams.get("tempo")}.json`) });
  const m = u.pathname.match(/-(\d+)bpm-x1-(piano|backing)\.mp3$/); if (m) return r.fulfill({ headers: cors, contentType: "audio/mpeg", body: readFileSync(REAL + `${m[1]}-${m[2]}`) });
  return r.fulfill({ status: 204, headers: cors, body: "" }); });
await q.route("**" + L1, async (r) => { const res = await r.fetch(); const h = await res.text(); const n = h.replace('"endpoint":""', '"endpoint":"https://api.jazzjam.app"'); if (n === h) throw Error("no endpoint"); await r.fulfill({ response: res, body: n }); });
await open(q); await repeats(q, 1).click();
for (const t of [60, 120]) for (let i = 0; i < 3; i++) { await tempo(q, t); const a = analyse(await run(q)); console.log(t, ok(a) ? "ok" : "BAD", JSON.stringify(a)); }
console.log("usage posts intercepted and dropped:", posted.length);
console.log("errors", p.errors, q.errors); await b.close();
