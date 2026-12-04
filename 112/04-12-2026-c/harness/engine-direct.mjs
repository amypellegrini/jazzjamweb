// S24, S26, S34, S28: the engine asked directly. Every valid request names the QA site's origin,
// so the engine fetches scores from the local site and never from the live one.
import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
const S = "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/qa-112-c";
const ENGINE = "http://localhost:8392", ORIGIN = "http://localhost:8391";
const SCORE = "/assets/courses/block-chords/drills/c6-positions/C.musicxml";
const out = { S24: [], S26: [], S34: [], S28: [] };
const ask = async (params, origin = ORIGIN, path = "/drills/render") => {
  const url = new URL(path, ENGINE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const r = await fetch(url, { headers: origin ? { Origin: origin } : {} });
  let body = null; try { body = await r.clone().json(); } catch {}
  return { status: r.status, acao: r.headers.get("access-control-allow-origin"), body, r };
};
let ok = true;
const check = (id, name, cond, detail) => { out[id].push({ name, pass: !!cond, ...detail }); if (!cond) ok = false; };

for (const tempo of ["39", "241", "120.5", "abc", "", "-60"]) {
  const a = await ask({ score: SCORE, tempo, repeats: "1" });
  check("S24", `tempo=${tempo}`, a.status === 400 && typeof a.body?.error === "string" && a.acao === ORIGIN, { status: a.status, error: a.body?.error });
}
for (const tempo of ["40", "240"]) {
  const a = await ask({ score: SCORE, tempo, repeats: "1" });
  check("S24", `tempo=${tempo} accepted`, a.status === 200 && a.body.tempo === Number(tempo) && a.body.countInBeats === 8 && Math.abs(a.body.blocks[0].startSeconds - 480 / Number(tempo)) < 1e-9, { status: a.status, firstBlock: a.body?.blocks?.[0]?.startSeconds, duration: a.body?.durationSeconds });
}
for (const repeats of ["2", "0", "16", "loop", ""]) {
  const a = await ask({ score: SCORE, tempo: "240", repeats });
  check("S26", `repeats=${repeats}`, a.status === 400 && typeof a.body?.error === "string", { status: a.status, error: a.body?.error });
}
for (const [repeats, blocks] of [["1", 9], ["4", 36], ["8", 72]]) {
  const a = await ask({ score: SCORE, tempo: "240", repeats });
  check("S26", `repeats=${repeats} accepted`, a.status === 200 && a.body.blocks.length === blocks, { status: a.status, blocks: a.body?.blocks?.length, duration: a.body?.durationSeconds });
}
// S34: foreign origin (with a request that is refused before any score is fetched), bad paths, missing key
{
  const a = await ask({ score: SCORE, tempo: "39", repeats: "1" }, "https://evil.example");
  check("S34", "foreign origin gets no ACAO", a.status === 400 && a.acao === null, { status: a.status, acao: a.acao });
  const p = await fetch(`${ENGINE}/drills/render`, { method: "OPTIONS", headers: { Origin: "https://evil.example" } });
  check("S34", "foreign origin preflight gets no ACAO", p.headers.get("access-control-allow-origin") === null, { status: p.status });
  const p2 = await fetch(`${ENGINE}/drills/render`, { method: "OPTIONS", headers: { Origin: ORIGIN } });
  check("S34", "own origin preflight", p2.status === 204 && p2.headers.get("access-control-allow-origin") === ORIGIN, { status: p2.status });
  for (const score of ["/assets/courses/../../etc/passwd.musicxml", "/assets/courses/block-chords/drills/c6-positions/../C.musicxml", "/etc/passwd", "/assets/articles/x.musicxml", "https://evil.example/assets/courses/x.musicxml", "/assets/courses/block-chords/drills/c6-positions/C.svg", ""]) {
    const b = await ask({ score, tempo: "240", repeats: "1" });
    check("S34", `bad score ${score || "(empty)"}`, b.status === 400, { status: b.status, error: b.body?.error });
  }
  const m = await ask({ score: "/assets/courses/block-chords/drills/c6-positions/H.musicxml", tempo: "240", repeats: "1" });
  check("S34", "missing key", m.status === 404, { status: m.status, error: m.body?.error });
  const post = await fetch(`${ENGINE}/drills/render`, { method: "POST", headers: { Origin: ORIGIN } });
  check("S34", "POST refused", post.status === 405, { status: post.status });
  const stem = await fetch(`${ENGINE}/drills/stems/..%2F..%2Fmain.db`);
  check("S34", "stem traversal refused", stem.status === 404, { status: stem.status });
}
// S28: decode the real stems and measure them
const pcm = (file) => { const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", "44100", "-"], { maxBuffer: 1 << 30 }); return new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2); };
const rms = (x, from, to) => { let s = 0; const a = Math.max(0, Math.round(from * 44100)), b = Math.min(x.length, Math.round(to * 44100)); for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)) / 32768; };
const db = (v) => (v <= 0 ? -120 : Math.round(200 * Math.log10(v)) / 10);
for (const tempo of [120, 240, 60]) {
  const a = await ask({ score: SCORE, tempo: String(tempo), repeats: "1" });
  const beat = 60 / tempo, first = a.body.blocks[0].startSeconds;
  const files = {};
  for (const stem of ["piano", "backing"]) {
    const r = await fetch(a.body.stems[stem], { headers: { Origin: ORIGIN } });
    const f = `${S}/qa/engine-tmp/${tempo}-${stem}.mp3`;
    writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    files[stem] = { pcm: pcm(f), type: r.headers.get("content-type"), acao: r.headers.get("access-control-allow-origin"), bytes: readFileSync(f).length };
  }
  const P = files.piano.pcm, B = files.backing.pcm;
  // onsets in the backing during the count-in: 10 ms windows, a jump of 12 dB over the window before, 80 ms apart
  const win = 0.01, env = [];
  for (let t = 0; t < first - 0.02; t += win) env.push(rms(B, t, t + win));
  const peak = Math.max(...env);
  const onsets = [];
  for (let i = 0; i < env.length; i++) {
    const prev = Math.max(i ? env[i - 1] : 0, 1e-5);
    if (env[i] > peak * 0.25 && env[i] / prev > 3 && (!onsets.length || i * win - onsets.at(-1) > 0.08)) onsets.push(Math.round(i * win * 1000) / 1000);
  }
  const beats = onsets.map((t) => Math.round((t / beat) * 100) / 100 + 1);
  const nearest = beats.map((b) => Math.round(b));
  const pianoCountIn = rms(P, 0, first - 0.05), pianoAfter = rms(P, first, first + beat), backingCountIn = rms(B, 0, first), backingAfter = rms(B, first, a.body.durationSeconds);
  const sameLength = Math.abs(P.length - B.length) <= 1;
  const m = { tempo, countInBeats: a.body.countInBeats, firstBlock: first, countInOnsetsSeconds: onsets, onBeats: beats, pianoCountInDb: db(pianoCountIn), pianoFirstBlockDb: db(pianoAfter), backingCountInDb: db(backingCountIn), backingRestDb: db(backingAfter), stemSeconds: [P.length / 44100, B.length / 44100], durationSeconds: a.body.durationSeconds, contentType: files.piano.type, stemAcao: files.backing.acao };
  check("S28", `stems at ${tempo} bpm`, JSON.stringify(nearest) === JSON.stringify([1, 3, 5, 6, 7, 8]) && beats.every((b, i) => Math.abs(b - nearest[i]) < 0.15) && db(pianoCountIn) < -60 && db(pianoAfter) > -40 && db(backingAfter) > -45 && sameLength && files.piano.type === "audio/mpeg" && files.backing.acao === ORIGIN, m);
}
writeFileSync(`${S}/evidence/text/engine-direct.json`, JSON.stringify(out, null, 1));
for (const [id, rows] of Object.entries(out)) console.log(id, rows.every((r) => r.pass) ? "PASS" : "FAIL", rows.filter((r) => !r.pass).map((r) => JSON.stringify(r)).join("\n"));
process.exit(ok ? 0 : 1);
