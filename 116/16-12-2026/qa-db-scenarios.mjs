// QA driver for jazzjamweb#116 — the real migration on the repo's PGlite Supabase stand-in.
const WT = "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/autopilot-qa/qa-jazzjamweb-116";
const { createSupabaseStandIn } = await import(`${WT}/unit/practice/supabase-stand-in.mjs`);
const results = [];
const record = (id, ok, observed) => { results.push({ id, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${id} — ${observed}`); };
const attempt = async (fn) => { try { const r = await fn(); return { ok: true, r }; } catch (e) { return { ok: false, err: e.message }; } };
const INS = "insert into public.practice_sessions (exercise_id, key, tempo_bpm, repeats) values ($1, $2, $3, $4) returning *";

const { db, addUser, as } = await createSupabaseStandIn();
const ann = await addUser("ann@example.com"), bob = await addUser("bob@example.com");

// S6
{
  const r = await as(ann, INS, ["block-chords/c6-positions", "Eb", 80, 4]);
  const row = r.rows[0];
  record("S6", row.user_id === ann && row.practised_at instanceof Date && Math.abs(Date.now() - row.practised_at) < 60000 && row.key === "Eb" && row.tempo_bpm === 80 && row.repeats === 4,
    `row ${JSON.stringify(row)}`);
}
// S7
{
  const bad = {
    key_H: ["block-chords/c6-positions", "H", 80, 4], tempo0: ["block-chords/c6-positions", "C", 0, 4],
    repeats0: ["block-chords/c6-positions", "C", 80, 0], exerciseNoSlash: ["c6-positions", "C", 80, 4], exerciseUpper: ["Block-Chords/C6", "C", 80, 4],
  };
  const out = {};
  for (const [n, p] of Object.entries(bad)) { const a = await attempt(() => as(ann, INS, p)); out[n] = a.ok ? "STORED" : a.err; }
  record("S7", Object.values(out).every((v) => /check constraint/.test(v)), JSON.stringify(out));
}
await as(ann, INS, ["block-chords/c6-positions", "F", 90, 8]);
await as(bob, INS, ["block-chords/c6-positions", "G", 100, 4]);
// S12
{
  const byUser = await as(bob, "select * from public.practice_sessions where user_id = $1", [ann]);
  const all = await as(bob, "select key from public.practice_sessions");
  const spoof = await attempt(() => as(bob, "insert into public.practice_sessions (user_id, exercise_id, key, tempo_bpm, repeats) values ($1, 'block-chords/c6-positions', 'C', 80, 4)", [ann]));
  const annRows = await db.query("select count(*)::int n from public.practice_sessions where user_id = $1", [ann]);
  record("S12", byUser.rows.length === 0 && all.rows.map((r) => r.key).join() === "G" && !spoof.ok && /row-level security/.test(spoof.err) && annRows.rows[0].n === 2,
    `Bob selecting Ann's user_id -> ${byUser.rows.length} rows; Bob select * -> [${all.rows.map((r) => r.key)}]; Bob inserting as Ann -> ${spoof.err}; Ann still has ${annRows.rows[0].n} rows`);
}
// S13
{
  const before = (await db.query("select id, user_id, key, tempo_bpm from public.practice_sessions order by id")).rows;
  const tries = {
    annUpdateOwn: () => as(ann, "update public.practice_sessions set tempo_bpm = 200 where user_id = $1", [ann]),
    annDeleteOwn: () => as(ann, "delete from public.practice_sessions where user_id = $1", [ann]),
    annUpdateBob: () => as(ann, "update public.practice_sessions set tempo_bpm = 200 where user_id = $1", [bob]),
    annDeleteBob: () => as(ann, "delete from public.practice_sessions where user_id = $1", [bob]),
  };
  const out = {};
  for (const [n, f] of Object.entries(tries)) { const a = await attempt(f); out[n] = a.ok ? `ALLOWED (${a.r.affectedRows} rows)` : a.err; }
  const after = (await db.query("select id, user_id, key, tempo_bpm from public.practice_sessions order by id")).rows;
  record("S13", Object.values(out).every((v) => /permission denied/.test(v)) && JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(out)}; rows unchanged: ${JSON.stringify(before) === JSON.stringify(after)}`);
}
// S17
{
  const sel = await attempt(() => as(null, "select * from public.practice_sessions"));
  const ins = await attempt(() => as(null, INS, ["block-chords/c6-positions", "C", 80, 4]));
  record("S17", !sel.ok && !ins.ok && /permission denied/.test(sel.err) && /permission denied/.test(ins.err), `anon select -> ${sel.err}; anon insert -> ${ins.err}`);
}
// S15
{
  const count = async () => (await db.query("select user_id, count(*)::int n from public.practice_sessions group by user_id")).rows.map((r) => `${r.user_id === ann ? "ann" : "bob"}:${r.n}`).sort().join(" ");
  const before = await count();
  await db.query("delete from auth.users where id = $1", [ann]);
  const after = await count();
  record("S15", before === "ann:2 bob:1" && after === "bob:1", `before account deletion {${before}}; after deleting Ann from auth.users {${after}}`);
}
console.log(JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
process.exit(results.every((r) => r.ok) ? 0 : 1);
