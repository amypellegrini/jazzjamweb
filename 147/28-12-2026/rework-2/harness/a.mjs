// S1, S2, S3, S7 (stand-in sound) and S8 (production audio, served locally).
import { launch, newPage, open, tempo, run, analyse, ok, repeats, L1, REAL } from "./lib.mjs";
import { readFileSync, existsSync } from "node:fs";
const which = new Set((process.argv[2] ?? "standin,real").split(","));
const b = await launch(); let bad = 0;
const line = (t, a) => { const good = ok(a) && a.shownBeforeFirstClick === 0; if (!good) bad++; console.log(t, good ? "ok" : "BAD", JSON.stringify(a)); };
if (which.has("standin")) {
  const p = await newPage(b); await open(p);
  console.log("standin note:", await p.locator("article section.drills .drills-standin").first().isVisible());
  console.log("== S1/S2/S7 stand-in sound");
  for (const t of [60, 40, 90, 120, 240]) for (let i = 0; i < 3; i++) { await tempo(p, t); line(t, analyse(await run(p))); }
  console.log("== S3 same page 60 -> 180 -> 60");
  for (const t of [60, 180, 60]) { await tempo(p, t); line(t, analyse(await run(p))); }
  console.log("errors", p.errors);
}
if (which.has("real")) {
  console.log("== S8 production render");
  const q = await newPage(b);
  const posted = [], gets = [];
  await q.route("https://api.jazzjam.app/**", (r) => { const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (r.request().method() !== "GET") { posted.push(r.request().method() + " " + u.pathname); return r.fulfill({ status: 204, headers: cors, body: "" }); } // usage events: dropped, never sent
    gets.push(u.pathname + u.search);
    if (u.pathname.endsWith("/render")) return r.fulfill({ headers: cors, contentType: "application/json", body: readFileSync(REAL + `r${u.searchParams.get("tempo")}.json`) });
    const m = u.pathname.match(/-(\d+)bpm-x1-(piano|backing)\.mp3$/); if (m && existsSync(REAL + `${m[1]}-${m[2]}`)) return r.fulfill({ headers: cors, contentType: "audio/mpeg", body: readFileSync(REAL + `${m[1]}-${m[2]}`) });
    console.log("UNSERVED", u.href); return r.fulfill({ status: 204, headers: cors, body: "" }); });
  await q.route("**" + L1, async (r) => { const res = await r.fetch(); const h = await res.text(); const n = h.replace('"endpoint":""', '"endpoint":"https://api.jazzjam.app"'); if (n === h) throw Error("no endpoint"); await r.fulfill({ response: res, body: n }); });
  await open(q); await repeats(q, 1).click();
  console.log("standin note shown:", await q.locator("article section.drills .drills-standin").first().isVisible().catch(() => false));
  for (const t of [60, 120]) for (let i = 0; i < 3; i++) { await tempo(q, t); line(t, analyse(await run(q))); }
  console.log("requests the page made to the render host (answered locally):", JSON.stringify([...new Set(gets)]));
  console.log("usage posts intercepted and dropped:", posted.length, JSON.stringify([...new Set(posted)]));
  console.log("errors", q.errors);
}
console.log("BAD", bad); await b.close();
