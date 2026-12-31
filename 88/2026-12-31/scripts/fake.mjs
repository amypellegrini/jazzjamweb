// QA only: the repo's fakes for Supabase and RevenueCat, behind real sockets, with faults.
import http from "node:http";
import { createFakeSupabase } from "../pr/tests/support/fake-supabase.mjs";
import { createFakeRevenueCat, COURSE, SUBSCRIPTION } from "../pr/worker/test/fake-revenuecat.mjs";
const sb = createFakeSupabase({ confirmEmail: true }), rc = createFakeRevenueCat();
let faults = []; const log = [];
const plans = { COURSE, SUBSCRIPTION };
const qa = {
  user: ({ email, password }) => ({ id: sb.addUser(email, password).id }),
  buy: ({ id, plan, days = null, sandbox = false }) => rc.buy(id, plans[plan], { days, sandbox }),
  refundOneTime: ({ id }) => rc.refundOneTime(id, COURSE),
  sub: ({ id, set }) => Object.assign(rc.customer(id).subscriptions[SUBSCRIPTION.product], set),
  renew: ({ id, days }) => { const e = new Date(Date.now() + days * 864e5).toISOString();
    rc.customer(id).subscriptions[SUBSCRIPTION.product].expires_date = e; rc.customer(id).entitlements.all_access.expires_date = e; },
  expireTokens: ({ email }) => sb.handle(new Request("http://x/__control/expire-access-tokens", { method: "POST", body: JSON.stringify({ email }) })) && null,
  faults: (f) => { faults = f; }, log: () => log.splice(0), rows: ({ id }) => sb.entitlements.filter((r) => r.user_id === id),
};
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  if (req.url.startsWith("/__qa/")) {
    const r = await qa[req.url.slice(6)](body.length ? JSON.parse(body) : {});
    res.end(JSON.stringify(r ?? null)); return;
  }
  const path = decodeURIComponent(req.url);
  const fault = faults.find((f) => path.includes(f.match));
  log.push(`${req.method} ${path}${fault ? " <" + fault.kind + ">" : ""}`);
  if (fault?.kind === "500") { res.writeHead(500); return res.end("{}"); }
  if (fault?.kind === "drop") return req.socket.destroy();
  if (fault?.kind === "hang") return;
  if (fault?.kind === "mid") { res.writeHead(200, { "content-type": "application/json", "content-length": "400" }); res.write("[{"); return setTimeout(() => req.socket.destroy(), 40); }
  const isRc = req.url.startsWith("/__rc");
  const url = isRc ? "https://api.revenuecat.com" + req.url.slice(5) : "http://127.0.0.1:8094" + req.url;
  const r = new Request(url, { method: req.method, headers: Object.entries(req.headers).filter(([k]) => !["connection", "content-length", "transfer-encoding", "host"].includes(k)), body: body.length ? body : undefined });
  const a = await (isRc ? rc.fetch(r) : sb.handle(r));
  const h = {}; a.headers.forEach((v, k) => (h[k] = v));
  res.writeHead(a.status, h); res.end(Buffer.from(await a.arrayBuffer()));
}).listen(8094, "127.0.0.1", () => console.log("fake up"));
