// QA harness for amypellegrini/jazzjamweb#89 (PR #204). Throwaway; lives outside the worktree.
//
//   port 8081  the PR's real Worker code (worker/index.mjs handleRequest), served over HTTP by Node.
//   port 8082  local stand-ins for the two services the Worker talks to:
//                /v1/subscribers/:id        RevenueCat's customer read (state set by the driver)
//                /auth/v1/*                 Supabase Auth: the repo's in-memory fake (tests/support/fake-supabase.mjs)
//                /rest/v1/entitlements,
//                /rest/v1/rpc/sync_entitlements   Supabase Data API over a real Postgres (PGlite) holding
//                                           every migration in supabase/migrations/, run as the role
//                                           PostgREST would use for the request's key and token.
//                /__control/*               driver controls (state, outages, dumps)
//
// Nothing here reaches the network: the Worker's fetch is wrapped so api.revenuecat.com goes to 8082,
// SUPABASE_URL is 8082, and any other origin throws.
//
// Harness-only devices on 8081, none of them part of the product:
//   GET /__qa/holds?entitlement=X   calls the PR's holdsEntitlement() the way its doc comment says #88
//                                   will: with the access token currentUser() finds behind the cookies.
//   header x-qa-billing-environment: sandbox   runs the request with BILLING_ENVIRONMENT=sandbox
//   header x-qa-unset: NAME[,NAME]             runs the request with those settings missing
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const WORKTREE = process.argv[2];
const WORKER_PORT = 8081;
const SERVICES_PORT = 8082;
const SERVICES = `http://127.0.0.1:${SERVICES_PORT}`;
const load = (file) => import(pathToFileURL(path.join(WORKTREE, file)).href);

const { handleRequest } = await load("worker/index.mjs");
const { holdsEntitlement } = await load("worker/entitlements.mjs");
const { currentUser, supabaseFor } = await load("worker/auth.mjs");
const { parseCookies } = await load("worker/cookies.mjs");
const { createFakeSupabase } = await load("tests/support/fake-supabase.mjs");
const { createSupabaseStandIn } = await load("unit/practice/supabase-stand-in.mjs");

const ANON_KEY = "fake-anon-key"; // the repo fake's auth routes insist on this one
const SECRET_KEY = "sb_secret_qa_local_only";
const RC_LIVE_KEY = "pdl_QaLivePublicKey";
const RC_SANDBOX_KEY = "pdl_QaSandboxPublicKey";
const WEBHOOK_SECRET = "qa-webhook-secret-local-only";

const baseEnv = {
  SUPABASE_URL: SERVICES,
  SUPABASE_ANON_KEY: ANON_KEY,
  SUPABASE_SECRET_KEY: SECRET_KEY,
  REVENUECAT_API_KEY_LIVE: RC_LIVE_KEY,
  REVENUECAT_API_KEY_SANDBOX: RC_SANDBOX_KEY,
  REVENUECAT_WEBHOOK_SECRET: WEBHOOK_SECRET,
  BILLING_ENVIRONMENT: "production",
  ASSETS: { fetch: async () => new Response("static page (QA harness stub)") },
};

// ---------------------------------------------------------------- services (8082)
const auth = createFakeSupabase({ basePath: "" });
const pg = await createSupabaseStandIn();
const state = {
  customers: new Map(), // app user id -> subscriber (RevenueCat Customer Info "subscriber")
  rcCalls: [], // { id, key: "live" | "sandbox" | "other", at }
  rcMode: "ok", // ok | 500 | hang | garbage | empty200
  rcClockOffset: 0,
  restMode: "ok", // ok | 500 | hang | notarray
  restCalls: [],
  workerLogs: [],
};

async function mirrorUsers() {
  for (const user of auth.users.values()) {
    await pg.db.query("insert into auth.users (id, email) values ($1, $2) on conflict (id) do nothing", [user.id, user.email]);
  }
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function userIdOf(token) {
  const response = await auth.fetch(`${SERVICES}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, authorization: `Bearer ${token}` },
  });
  return response.ok ? (await response.json()).id : null;
}

// The role PostgREST runs a request as: service_role for the secret key, authenticated for a valid
// user token with the publishable key, anon otherwise.
async function claimsOf(request) {
  const apikey = request.headers.get("apikey");
  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "") || null;
  if (apikey === SECRET_KEY) return { claims: { role: "service_role" } };
  if (apikey !== ANON_KEY) return { error: json({ message: "No API key found in request" }, 401) };
  if (!bearer) return { claims: { role: "anon" } };
  const sub = await userIdOf(bearer);
  if (!sub) return { error: json({ code: "PGRST301", message: "JWT expired" }, 401) };
  return { claims: { role: "authenticated", sub } };
}

function run(claims, sql, params) {
  return pg.db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await tx.exec(`set local role ${claims.role}`);
    return tx.query(sql, params);
  });
}

const pgError = (error) => {
  const denied = /permission denied/.test(String(error.message));
  return json({ code: error.code ?? "XX000", message: String(error.message) }, denied ? 403 : 400);
};

async function rest(request, url) {
  state.restCalls.push({ method: request.method, path: url.pathname, at: Date.now() });
  if (state.restMode === "500") return json({ message: "stand-in outage" }, 503);
  if (state.restMode === "hang") return new Promise(() => {});
  await mirrorUsers();
  const { claims, error } = await claimsOf(request);
  if (error) return error;

  if (request.method === "GET" && url.pathname === "/rest/v1/entitlements") {
    if (state.restMode === "notarray") return json({});
    const eq = (column) => url.searchParams.get(column)?.replace(/^eq\./, "") ?? null;
    const columns = (url.searchParams.get("select") ?? "*")
      .split(",")
      .filter((c) => ["user_id", "environment", "entitlement_id", "product_id", "expires_at", "*"].includes(c));
    try {
      const result = await run(
        claims,
        `select ${columns.join(", ")} from public.entitlements
         where ($1::text is null or entitlement_id = $1) and ($2::text is null or environment = $2)
           and ($3::uuid is null or user_id = $3)`,
        [eq("entitlement_id"), eq("environment"), eq("user_id")],
      );
      return json(result.rows);
    } catch (e) {
      return pgError(e);
    }
  }
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/sync_entitlements") {
    const body = await request.json();
    try {
      const result = await run(
        claims,
        `select public.sync_entitlements(p_user_id => $1, p_environment => $2, p_as_of => $3, p_entitlements => $4) as outcome`,
        [body.p_user_id, body.p_environment, body.p_as_of, JSON.stringify(body.p_entitlements)],
      );
      return json(result.rows[0].outcome);
    } catch (e) {
      return pgError(e);
    }
  }
  if (["POST", "PATCH", "DELETE"].includes(request.method) && url.pathname === "/rest/v1/entitlements") {
    // A student trying to write for themselves, as PostgREST would run it.
    const body = request.method === "DELETE" ? {} : await request.json();
    const sql = {
      POST: [
        "insert into public.entitlements (user_id, environment, entitlement_id, product_id, expires_at) values ($1, $2, $3, null, null)",
        [body.user_id, body.environment, body.entitlement_id],
      ],
      PATCH: ["update public.entitlements set expires_at = null", []],
      DELETE: ["delete from public.entitlements", []],
    }[request.method];
    try {
      const result = await run(claims, ...sql);
      return json({ affected: result.affectedRows ?? 0 });
    } catch (e) {
      return pgError(e);
    }
  }
  if (request.method === "GET" && url.pathname === "/rest/v1/entitlement_syncs") {
    try {
      return json((await run(claims, "select * from public.entitlement_syncs", [])).rows);
    } catch (e) {
      return pgError(e);
    }
  }
  return json({ message: `no stand-in for ${request.method} ${url.pathname}` }, 404);
}

function revenuecat(request, url) {
  const id = decodeURIComponent(url.pathname.replace("/v1/subscribers/", ""));
  const bearer = request.headers.get("authorization");
  const key = bearer === `Bearer ${RC_LIVE_KEY}` ? "live" : bearer === `Bearer ${RC_SANDBOX_KEY}` ? "sandbox" : "other";
  state.rcCalls.push({ id, key, at: Date.now() });
  if (state.rcMode === "hang") return new Promise(() => {});
  if (state.rcMode === "500") return json({ code: 7000, message: "stand-in outage" }, 503);
  if (state.rcMode === "garbage") return new Response("<html>bad gateway</html>", { status: 200 });
  if (state.rcMode === "empty200") return json({});
  if (key === "other") return json({ code: 7225, message: "Invalid API Key." }, 401);
  const known = state.customers.has(id);
  const subscriber = state.customers.get(id) ?? { entitlements: {}, subscriptions: {}, non_subscriptions: {} };
  const now = Date.now() + state.rcClockOffset;
  return json({ request_date: new Date(now).toISOString(), request_date_ms: now, subscriber }, known ? 200 : 201);
}

async function control(request, url) {
  const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
  switch (`${request.method} ${url.pathname}`) {
    case "POST /__control/user": {
      const user = auth.addUser(body.email, body.password);
      await mirrorUsers();
      return json({ id: user.id });
    }
    case "POST /__control/delete-user": {
      await pg.db.query("delete from auth.users where id = $1", [body.id]);
      return json({});
    }
    case "POST /__control/customer":
      if (body.subscriber === null) state.customers.delete(body.id);
      else state.customers.set(body.id, body.subscriber);
      return json({});
    case "POST /__control/mode":
      for (const key of ["rcMode", "restMode", "rcClockOffset"]) if (key in body) state[key] = body[key];
      return json({ rcMode: state.rcMode, restMode: state.restMode, rcClockOffset: state.rcClockOffset });
    case "POST /__control/expire-access-tokens":
      auth.expireAccessTokens();
      return json({});
    case "GET /__control/google-user": {
      await mirrorUsers();
      const user = auth.users.get("google.student@example.com");
      return json({ id: user?.id ?? null });
    }
    case "GET /__control/outbox":
      return json(auth.latestEmail(url.searchParams.get("email")) ?? null);
    case "GET /__control/db": {
      const entitlements = (
        await pg.db.query("select user_id, environment, entitlement_id, product_id, expires_at from public.entitlements order by 1, 2, 3")
      ).rows;
      const syncs = (await pg.db.query("select user_id, environment, as_of from public.entitlement_syncs order by 1, 2")).rows;
      return json({ entitlements, syncs });
    }
    case "GET /__control/calls":
      return json({ rc: state.rcCalls, rest: state.restCalls });
    case "POST /__control/reset-calls":
      state.rcCalls.length = 0;
      state.restCalls.length = 0;
      state.workerLogs.length = 0;
      return json({});
    case "GET /__control/logs":
      return json(state.workerLogs);
    default:
      return json({ message: "no such control" }, 404);
  }
}

async function services(request) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/__control/")) return control(request, url);
  if (url.pathname.startsWith("/v1/subscribers/")) return revenuecat(request, url);
  if (url.pathname.startsWith("/rest/v1/entitlement") || url.pathname === "/rest/v1/rpc/sync_entitlements") return rest(request, url);
  return auth.handle(request); // Supabase Auth, and the tables this PR does not touch
}

// ---------------------------------------------------------------- the Worker (8081)
// The Worker's own fetch, with RevenueCat's origin pointed at the stand-in. Signals pass through, so
// the Worker's real timeouts apply.
const workerFetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === "https://api.revenuecat.com") return fetch(new URL(url.pathname + url.search, SERVICES), init);
  if (url.origin !== SERVICES) throw new Error(`QA harness: refused fetch to ${url.origin}`);
  return fetch(input, init);
};

// The Worker logs with console; keep the lines so the driver can read what it said.
for (const level of ["log", "warn", "error"]) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    state.workerLogs.push({ level, line: args.map(String).join(" ") });
    original(...args);
  };
}

async function worker(request) {
  const url = new URL(request.url);
  const env = { ...baseEnv };
  if (request.headers.get("x-qa-billing-environment") === "sandbox") env.BILLING_ENVIRONMENT = "sandbox";
  for (const name of (request.headers.get("x-qa-unset") ?? "").split(",").filter(Boolean)) delete env[name.trim()];

  if (url.pathname === "/__qa/holds") {
    const supabase = supabaseFor(env, workerFetch);
    const { access, user } = await currentUser(supabase, parseCookies(request.headers.get("cookie")));
    const started = Date.now();
    const answer = await holdsEntitlement({ env, fetch: workerFetch, access }, url.searchParams.get("entitlement"));
    return json({ ...answer, signedIn: Boolean(user), ms: Date.now() - started });
  }
  return handleRequest(request, env, { fetch: workerFetch });
}

// ---------------------------------------------------------------- Node HTTP <-> fetch API
function serve(handler, port, name) {
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      const hasBody = !["GET", "HEAD"].includes(req.method);
      const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
        method: req.method,
        headers,
        body: hasBody ? Buffer.concat(chunks) : undefined,
      });
      const response = await handler(request);
      const out = {};
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") out[key] = value;
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out["set-cookie"] = cookies;
      res.writeHead(response.status, out);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(599, { "content-type": "text/plain" });
      res.end(`harness error: ${error?.stack ?? error}`);
    }
  });
  server.listen(port, "127.0.0.1", () => process.stdout.write(`${name} listening on 127.0.0.1:${port}\n`));
  return server;
}

serve(services, SERVICES_PORT, "stand-ins");
serve(worker, WORKER_PORT, "worker");
process.stdout.write(`pid ${process.pid}\n`);
