// QA driver for jazzjamweb#116 — the real Worker against the repo's in-memory fake Supabase.
const WT = "/Users/amypellegrini/Documents/GitHub/JazzJam/.scratch/autopilot-qa/qa-jazzjamweb-116";
const { setup, ORIGIN } = await import(`${WT}/worker/test/helpers.mjs`);
const { handleRequest } = await import(`${WT}/worker/index.mjs`);
const { practiceStanding } = await import(`${WT}/worker/practice-standing.mjs`);

const results = [];
const record = (id, ok, observed) => { results.push({ id, ok, observed }); console.log(`${ok ? "PASS" : "FAIL"} ${id} — ${observed}`); };
const RUN = { exerciseId: "block-chords/c6-positions", key: "Eb", tempoBpm: 80, repeats: 4 };
const signIn = async (c, email) => { c.supabase.addUser(email, "pw-123456"); await c.request("/auth/sign-in", { method: "POST", form: { email, password: "pw-123456" } }); };
const post = (c, body, headers = {}) => c.request("/api/practice-sessions", { method: "POST", json: body, headers });
const rest = (s) => s.calls.filter((x) => x.path.startsWith("/rest/v1/"));

// S1
{
  const c = setup(); await signIn(c, "s1@example.com");
  const r = await post(c, RUN); const { session } = await r.json();
  const ins = rest(c.supabase)[0];
  const ok = r.status === 201 && session.exercise_id === RUN.exerciseId && session.key === "Eb" && session.tempo_bpm === 80 && session.repeats === 4 && !Number.isNaN(Date.parse(session.practised_at)) && /^Bearer access-/.test(ins.headers.get("authorization")) && c.supabase.practiceSessions.length === 1;
  record("S1", ok, `status ${r.status}; stored ${JSON.stringify(c.supabase.practiceSessions[0])}; auth ${ins.headers.get("authorization").slice(0, 14)}…`);
}
// S2
{
  const c = setup(); await signIn(c, "s2@example.com");
  const st = {}; for (const t of [40, 240, 35, 245]) st[t] = (await post(c, { ...RUN, tempoBpm: t })).status;
  record("S2", st[40] === 201 && st[240] === 201 && st[35] === 400 && st[245] === 400 && c.supabase.practiceSessions.length === 2, `statuses ${JSON.stringify(st)}; rows ${c.supabase.practiceSessions.length}`);
}
// S3
{
  const c = setup(); await signIn(c, "s3@example.com");
  const keys = ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "B", "E", "A", "D", "G"];
  const st = []; for (const k of keys) st.push((await post(c, { ...RUN, key: k })).status);
  const bad = { H: (await post(c, { ...RUN, key: "H" })).status, eb: (await post(c, { ...RUN, key: "eb" })).status };
  record("S3", st.every((s) => s === 201) && bad.H === 400 && bad.eb === 400 && c.supabase.practiceSessions.length === 12, `12 keys -> ${[...new Set(st)]}; H ${bad.H}, eb ${bad.eb}; rows ${c.supabase.practiceSessions.length}`);
}
// S4
{
  const c = setup(); await signIn(c, "s4@example.com");
  const cases = {
    unknownExercise: { ...RUN, exerciseId: "block-chords/nope" }, tempoFloat: { ...RUN, tempoBpm: 80.5 }, tempoString: { ...RUN, tempoBpm: "80" },
    repeats0: { ...RUN, repeats: 0 }, repeatsNeg: { ...RUN, repeats: -1 }, missingKey: { exerciseId: RUN.exerciseId, tempoBpm: 80, repeats: 4 }, arrayBody: [RUN],
  };
  const out = {};
  for (const [n, b] of Object.entries(cases)) { const r = await post(c, b); out[n] = `${r.status} ${(await r.json()).error}`; }
  const malformed = await c.request("/api/practice-sessions", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
  // helpers only sends a body via json/form; send a raw malformed one through the Worker directly
  const raw = await handleRequest(new Request(`${ORIGIN}/api/practice-sessions`, { method: "POST", body: "{not json", headers: { "content-type": "application/json", origin: ORIGIN, cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join("; ") } }), c.env, { fetch: (i, init) => c.supabase.fetch(i, init) });
  out.malformedJson = `${raw.status} ${(await raw.json()).error}`; out.emptyBody = `${malformed.status}`;
  const ok = Object.values(out).every((v) => v.startsWith("400")) && c.supabase.practiceSessions.length === 0;
  record("S4", ok, `${JSON.stringify(out)}; rows ${c.supabase.practiceSessions.length}`);
}
// S5
{
  const c = setup(); await signIn(c, "s5@example.com");
  const r = await post(c, RUN, { origin: "https://evil.example" });
  record("S5", r.status === 403 && c.supabase.practiceSessions.length === 0, `status ${r.status}; rows ${c.supabase.practiceSessions.length}`);
}
// S8
{
  const c = setup(); await signIn(c, "s8@example.com");
  await post(c, { ...RUN, tempoBpm: 60, repeats: 1 });
  await post(c, { ...RUN, tempoBpm: 70, repeats: 4 });
  await post(c, { ...RUN, exerciseId: "block-chords/m7-positions", key: "C", tempoBpm: 100, repeats: 8 });
  const b = await (await c.request("/api/practice-sessions")).json();
  const eb = b.standing["block-chords/c6-positions"].Eb, m7 = b.standing["block-chords/m7-positions"].C;
  const ok = b.sessions.length === 3 && eb.sessions === 2 && eb.repeats === 5 && eb.lastTempoBpm === 70 && m7.sessions === 1 && m7.repeats === 8 && m7.lastTempoBpm === 100
    && !b.standing["block-chords/c6-positions"].C && Object.keys(b.standing).length === 2;
  record("S8", ok, `standing ${JSON.stringify(b.standing)}`);
}
// S9
{
  const empty = practiceStanding([]);
  const s = practiceStanding([
    { exercise_id: "block-chords/c6-positions", key: "F", tempo_bpm: 120, repeats: 4, practised_at: "2026-12-16T10:00:00Z" },
    { exercise_id: "block-chords/c6-positions", key: "F", tempo_bpm: 90, repeats: 1, practised_at: "2026-12-15T10:00:00Z" },
  ])["block-chords/c6-positions"]?.F;
  record("S9", JSON.stringify(empty) === "{}" && s.lastTempoBpm === 120 && s.lastPractisedAt === "2026-12-16T10:00:00Z" && s.sessions === 2 && s.repeats === 5, `empty ${JSON.stringify(empty)}; out-of-order -> ${JSON.stringify(s)}`);
}
// S10
{
  const c = setup(); await signIn(c, "s10@example.com");
  const r = await c.request("/api/practice-sessions"); const b = await r.json();
  record("S10", r.status === 200 && b.sessions.length === 0 && JSON.stringify(b.standing) === "{}", `status ${r.status}; ${JSON.stringify(b)}`);
}
// S11
{
  const ann = setup(); await signIn(ann, "ann@example.com");
  const bob = setup({}, ann.supabase); await signIn(bob, "bob@example.com");
  await post(ann, RUN); await post(ann, { ...RUN, key: "F" }); await post(bob, { ...RUN, key: "G", tempoBpm: 100 });
  const a = await (await ann.request("/api/practice-sessions")).json();
  const b = await (await bob.request("/api/practice-sessions")).json();
  const ok = a.sessions.map((s) => s.key).join() === "Eb,F" && b.sessions.map((s) => s.key).join() === "G"
    && !a.standing["block-chords/c6-positions"].G && Object.keys(b.standing["block-chords/c6-positions"]).join() === "G"
    && new Set(ann.supabase.practiceSessions.map((r) => r.user_id)).size === 2;
  record("S11", ok, `Ann sees ${a.sessions.map((s) => s.key)}; Bob sees ${b.sessions.map((s) => s.key)}; table holds ${ann.supabase.practiceSessions.length} rows for 2 user_ids`);
}
// S16
{
  const c = setup();
  const p = await post(c, RUN); const pb = await p.json();
  const g = await c.request("/api/practice-sessions"); const gb = await g.json();
  record("S16", p.status === 401 && pb.error === "signed_out" && g.status === 401 && gb.error === "signed_out" && rest(c.supabase).length === 0 && c.supabase.practiceSessions.length === 0,
    `POST ${p.status} ${pb.error}; GET ${g.status} ${gb.error}; Data API calls ${rest(c.supabase).length}; rows ${c.supabase.practiceSessions.length}`);
}
// S18
{
  const c = setup(); await signIn(c, "s18@example.com");
  delete c.env.SUPABASE_URL;
  const r = await post(c, RUN); const b = await r.json();
  record("S18", r.status === 503 && b.error === "unavailable" && c.supabase.practiceSessions.length === 0, `status ${r.status} ${b.error}; rows ${c.supabase.practiceSessions.length}`);
}
// S19
{
  const c = setup(); await signIn(c, "s19@example.com");
  const before = await post(c, RUN);
  await c.request("/auth/sign-out", { method: "POST", form: {} });
  const after = await post(c, RUN); const b = await after.json();
  record("S19", before.status === 201 && after.status === 401 && b.error === "signed_out" && c.supabase.practiceSessions.length === 1, `before sign-out ${before.status}; after ${after.status} ${b.error}; rows ${c.supabase.practiceSessions.length}`);
}
console.log(JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
process.exit(results.every((r) => r.ok) ? 0 : 1);
