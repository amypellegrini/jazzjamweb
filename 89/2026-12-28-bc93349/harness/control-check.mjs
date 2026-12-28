// Harness control, not a product scenario: shows the stand-in database would store an answer sent
// for an upper-case id on the lower-case account (as Postgres does), so "rows unchanged" in 1.14 and
// 1.17 comes from the Worker not sending it, not from the stand-in refusing it.
const S = "http://127.0.0.1:8082";
const j = async (p, body, headers = {}) => (await fetch(S + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) })).json();
const { id } = await j("/__control/user", { email: "qa-control-check@example.com", password: "correct horse" });
const key = { apikey: "sb_secret_qa_local_only" };
const rows = async () => (await j("/__control/db")).entitlements.filter((r) => r.user_id === id).map((r) => r.entitlement_id);
const a = await j("/rest/v1/rpc/sync_entitlements", { p_user_id: id, p_environment: "production", p_as_of: new Date().toISOString(), p_entitlements: [{ entitlement_id: "block_chords", product_id: "pri_01mapjdfbhmw8htjkpx5pptttq", expires_at: null }] }, key);
const before = await rows();
const b = await j("/rest/v1/rpc/sync_entitlements", { p_user_id: id.toUpperCase(), p_environment: "production", p_as_of: new Date(Date.now() + 1000).toISOString(), p_entitlements: [] }, key);
console.log(`control: sync for the lower-case id -> ${JSON.stringify(a)}, rows ${JSON.stringify(before)}; empty answer sent straight to the database for the UPPER-case id -> ${JSON.stringify(b)}, rows ${JSON.stringify(await rows())}`);
