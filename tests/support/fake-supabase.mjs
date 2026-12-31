// An in-memory stand-in for the slice of the Supabase Auth (GoTrue) HTTP API the
// Worker calls, and of the Data (PostgREST) API for public.practice_sessions,
// public.lesson_reads, public.entitlements and public.account_purchases. CI can't reach a real Supabase project, so both the Worker's unit
// tests (worker/test/) and the Playwright auth harness (tests/support/auth-harness.mjs)
// run against this. It mirrors the request and response shapes of the real API
// closely enough to pin them, not its every rule. The table's own rules (row-level
// security, constraints) are tested against the real migration in unit/practice/ and unit/billing/;
// here a token simply sees and adds its own user's rows.
//
// Test-only controls live beside the API under /__control:
//   GET  /__control/outbox?email=…        the latest email "sent" to that address
//   POST /__control/expire-access-tokens {email}  that user's access tokens stop working
//   POST /__control/sessions {email}      a session for a (new or existing) user
//   POST /__control/users {email,password} a confirmed email-and-password account
const encoder = new TextEncoder();

async function sha256Base64Url(value) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function apiError(status, errorCode, msg) {
  return json({ code: status, error_code: errorCode, msg }, status);
}

export const FAKE_ANON_KEY = "fake-anon-key";
export const FAKE_SECRET_KEY = "sb_secret_fake";

export function createFakeSupabase({
  basePath = "",
  confirmEmail = false,
  googleEmail = "google.student@example.com",
  missingTables = [], // tables the database does not have yet, as before a migration
} = {}) {
  const users = new Map(); // email -> { id, email, password, confirmed }
  const accessTokens = new Map(); // token -> email
  const refreshTokens = new Map(); // token -> email
  const authCodes = new Map(); // code -> { email, challenge }
  const emailTokens = new Map(); // token_hash -> { email, type }
  const outbox = [];
  const calls = [];
  const practiceSessions = []; // rows of public.practice_sessions
  let practiceSessionId = 0;
  const lessonReads = []; // rows of public.lesson_reads
  const entitlements = []; // rows of public.entitlements
  const accountPurchases = []; // rows of public.account_purchases
  const entitlementSyncs = new Map(); // `${user_id} ${environment}` -> as_of
  let counter = 0;
  const next = (prefix) => `${prefix}-${++counter}-${Math.random().toString(36).slice(2, 10)}`;

  function publicUser(user) {
    return { id: user.id, email: user.email, aud: "authenticated", role: "authenticated" };
  }

  function issueSession(email) {
    const access = next("access");
    const refresh = next("refresh");
    accessTokens.set(access, email);
    refreshTokens.set(refresh, email);
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: 3600,
      refresh_token: refresh,
      user: publicUser(users.get(email)),
    };
  }

  function createUser(email, password, confirmed) {
    const user = { id: crypto.randomUUID(), email, password, confirmed };
    users.set(email, user);
    return user;
  }

  function sendEmail(email, type, redirectTo) {
    const tokenHash = next(`${type}-hash`);
    emailTokens.set(tokenHash, { email, type });
    outbox.push({ email, type, token_hash: tokenHash, redirect_to: redirectTo });
  }

  function bearer(request) {
    const header = request.headers.get("authorization") ?? "";
    return header.startsWith("Bearer ") ? header.slice(7) : null;
  }

  async function body(request) {
    try {
      return await request.json();
    } catch {
      return {};
    }
  }

  function permissionDenied(name) {
    return json({ code: "42501", message: `permission denied for function ${name}` }, 401);
  }

  function syncEntitlements({ p_user_id: given, p_environment, p_as_of, p_entitlements }) {
    const p_user_id = given.toLowerCase(); // Postgres reads a uuid in either case as the same one
    if (![...users.values()].some((user) => user.id === p_user_id)) return "unknown_user";
    const account = `${p_user_id} ${p_environment}`;
    if (entitlementSyncs.get(account) > p_as_of) return "stale";
    entitlementSyncs.set(account, p_as_of);
    const kept = entitlements.filter((row) => row.user_id !== p_user_id || row.environment !== p_environment);
    const held = p_entitlements.map((row) => ({ user_id: p_user_id, environment: p_environment, ...row }));
    entitlements.splice(0, entitlements.length, ...kept, ...held);
    return "synced";
  }

  const routes = {
    "POST /auth/v1/signup": async (request, url) => {
      const { email, password } = await body(request);
      if (!email || !email.includes("@")) return apiError(400, "email_address_invalid", "Invalid email");
      if (!password || password.length < 6) {
        return apiError(422, "weak_password", "Password should be at least 6 characters.");
      }
      const existing = users.get(email);
      if (existing?.confirmed) return apiError(422, "user_already_exists", "User already registered");
      const user = existing ?? createUser(email, password, !confirmEmail);
      if (confirmEmail) {
        sendEmail(email, "signup", url.searchParams.get("redirect_to"));
        return json(publicUser(user));
      }
      return json(issueSession(email));
    },

    "POST /auth/v1/token": async (request, url) => {
      const grant = url.searchParams.get("grant_type");
      const params = await body(request);
      if (grant === "password") {
        const user = users.get(params.email);
        if (!user || user.password !== params.password) {
          return apiError(400, "invalid_credentials", "Invalid login credentials");
        }
        if (!user.confirmed) return apiError(400, "email_not_confirmed", "Email not confirmed");
        return json(issueSession(user.email));
      }
      if (grant === "refresh_token") {
        const email = refreshTokens.get(params.refresh_token);
        if (!email) return apiError(400, "refresh_token_not_found", "Invalid Refresh Token");
        refreshTokens.delete(params.refresh_token);
        return json(issueSession(email));
      }
      if (grant === "pkce") {
        const entry = authCodes.get(params.auth_code);
        if (!entry || (await sha256Base64Url(params.code_verifier ?? "")) !== entry.challenge) {
          return apiError(400, "bad_code_verifier", "code challenge does not match previously saved code verifier");
        }
        authCodes.delete(params.auth_code);
        return json(issueSession(entry.email));
      }
      return apiError(400, "unsupported_grant_type", "Unsupported grant type");
    },

    // Real Supabase sends the browser to Google first; the fake skips straight to the
    // consent having been given and returns to the app with an auth code.
    "GET /auth/v1/authorize": async (_request, url) => {
      if (url.searchParams.get("provider") !== "google") {
        return apiError(400, "validation_failed", "Unsupported provider");
      }
      if (url.searchParams.get("code_challenge_method") !== "s256") {
        return apiError(400, "validation_failed", "PKCE required");
      }
      if (!users.has(googleEmail)) createUser(googleEmail, null, true);
      const code = next("code");
      authCodes.set(code, { email: googleEmail, challenge: url.searchParams.get("code_challenge") });
      const back = new URL(url.searchParams.get("redirect_to"));
      back.searchParams.set("code", code);
      return new Response(null, { status: 302, headers: { location: back.toString() } });
    },

    "POST /auth/v1/verify": async (request) => {
      const { token_hash: tokenHash, type } = await body(request);
      const entry = emailTokens.get(tokenHash);
      const typeMatches = entry && (entry.type === type || (entry.type === "signup" && type === "email"));
      if (!typeMatches) return apiError(403, "otp_expired", "Email link is invalid or has expired");
      emailTokens.delete(tokenHash);
      users.get(entry.email).confirmed = true;
      return json(issueSession(entry.email));
    },

    "POST /auth/v1/recover": async (request, url) => {
      const { email } = await body(request);
      if (users.has(email)) sendEmail(email, "recovery", url.searchParams.get("redirect_to"));
      return json({});
    },

    "GET /auth/v1/user": async (request) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return apiError(401, "bad_jwt", "invalid JWT");
      return json(publicUser(users.get(email)));
    },

    "PUT /auth/v1/user": async (request) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return apiError(401, "bad_jwt", "invalid JWT");
      const { password } = await body(request);
      if (!password || password.length < 6) {
        return apiError(422, "weak_password", "Password should be at least 6 characters.");
      }
      users.get(email).password = password;
      return json(publicUser(users.get(email)));
    },

    "POST /auth/v1/logout": async (request) => {
      const token = bearer(request);
      const email = accessTokens.get(token);
      if (!email) return apiError(401, "bad_jwt", "invalid JWT");
      accessTokens.delete(token);
      for (const [refresh, owner] of refreshTokens) if (owner === email) refreshTokens.delete(refresh);
      return new Response(null, { status: 204 });
    },

    "POST /rest/v1/practice_sessions": async (request) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return json({ code: "PGRST301", message: "JWT expired" }, 401);
      const { exercise_id, key, tempo_bpm, repeats, assessment = null } = await body(request);
      const row = {
        id: ++practiceSessionId,
        user_id: users.get(email).id,
        practised_at: new Date().toISOString(),
        exercise_id,
        key,
        tempo_bpm,
        repeats,
        assessment,
      };
      practiceSessions.push(row);
      const representation = request.headers.get("prefer")?.includes("return=representation");
      return representation ? json([row], 201) : new Response(null, { status: 201 });
    },

    "GET /rest/v1/practice_sessions": async (request) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return json({ code: "PGRST301", message: "JWT expired" }, 401);
      const id = users.get(email).id;
      return json(practiceSessions.filter((row) => row.user_id === id));
    },

    "POST /rest/v1/lesson_reads": async (request) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return json({ code: "PGRST301", message: "JWT expired" }, 401);
      const { lesson_id } = await body(request);
      const user_id = users.get(email).id;
      if (lessonReads.some((row) => row.user_id === user_id && row.lesson_id === lesson_id)) {
        return request.headers.get("prefer")?.includes("resolution=ignore-duplicates")
          ? new Response(null, { status: 201 })
          : json({ code: "23505", message: "duplicate key value violates unique constraint" }, 409);
      }
      lessonReads.push({ user_id, lesson_id, read_at: new Date().toISOString() });
      return new Response(null, { status: 201 });
    },

    "GET /rest/v1/lesson_reads": async (request) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return json({ code: "PGRST301", message: "JWT expired" }, 401);
      const id = users.get(email).id;
      return json(lessonReads.filter((row) => row.user_id === id).map(({ lesson_id }) => ({ lesson_id })));
    },

    // public.sync_entitlements() and public.sync_purchases(), as unit/billing/ pins them.
    "POST /rest/v1/rpc/sync_entitlements": async (request) =>
      request.headers.get("apikey") === FAKE_SECRET_KEY
        ? json(syncEntitlements(await body(request)))
        : permissionDenied("sync_entitlements"),

    "POST /rest/v1/rpc/sync_purchases": async (request) => {
      if (request.headers.get("apikey") !== FAKE_SECRET_KEY) return permissionDenied("sync_purchases");
      const params = await body(request);
      const outcome = syncEntitlements(params);
      if (outcome !== "synced") return json(outcome);
      const user_id = params.p_user_id.toLowerCase();
      const environment = params.p_environment;
      const bought = params.p_purchases.map((row) => ({ user_id, environment, ...row }));
      const kept = accountPurchases.filter(
        (row) =>
          row.user_id !== user_id ||
          row.environment !== environment ||
          (row.status === "refunded" && !bought.some(({ entitlement_id }) => entitlement_id === row.entitlement_id)),
      );
      accountPurchases.splice(0, accountPurchases.length, ...kept, ...bought);
      return json(outcome);
    },

    "GET /rest/v1/account_purchases": async (request, url) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return json({ code: "PGRST301", message: "JWT expired" }, 401);
      const environment = url.searchParams.get("environment")?.replace(/^eq\./, "");
      return json(
        accountPurchases
          .filter((row) => row.user_id === users.get(email).id && [undefined, row.environment].includes(environment))
          .map(({ entitlement_id, status, ends_at }) => ({ entitlement_id, status, ends_at })),
      );
    },

    "GET /rest/v1/entitlements": async (request, url) => {
      const email = accessTokens.get(bearer(request));
      if (!email) return json({ code: "PGRST301", message: "JWT expired" }, 401);
      const wanted = (column) => url.searchParams.get(column)?.replace(/^eq\./, "");
      return json(
        entitlements
          .filter((row) => row.user_id === users.get(email).id)
          .filter((row) => ["environment", "entitlement_id"].every((c) => [undefined, row[c]].includes(wanted(c))))
          .map(({ user_id, expires_at }) => ({ user_id, expires_at })),
      );
    },

    "GET /__control/outbox": async (_request, url) => {
      const message = latestEmail(url.searchParams.get("email"));
      return message ? json(message) : json({ error: "no email sent" }, 404);
    },

    "POST /__control/sessions": async (request) => {
      const { email } = await body(request);
      if (!users.has(email)) createUser(email, "password", true);
      return json(issueSession(email));
    },

    "POST /__control/users": async (request) => {
      const { email, password } = await body(request);
      createUser(email, password, true);
      return new Response(null, { status: 204 });
    },

    // One user's only: the Playwright tests share this fake, and run at the same time.
    "POST /__control/expire-access-tokens": async (request) => {
      const { email } = await body(request);
      for (const [token, owner] of accessTokens) if (owner === email) accessTokens.delete(token);
      return new Response(null, { status: 204 });
    },
  };

  function latestEmail(email) {
    return outbox.filter((m) => m.email === email).at(-1);
  }

  async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname.startsWith(basePath) ? url.pathname.slice(basePath.length) : url.pathname;
    calls.push({ method: request.method, path, search: url.search, headers: request.headers });
    const route = routes[`${request.method} ${path}`];
    if (!route) return apiError(404, "not_found", `No fake for ${request.method} ${path}`);
    // The browser itself opens /authorize, without the API key; every server call carries it.
    const needsKey = (path.startsWith("/auth/v1/") && path !== "/auth/v1/authorize") || path.startsWith("/rest/v1/");
    if (needsKey && ![FAKE_ANON_KEY, FAKE_SECRET_KEY].includes(request.headers.get("apikey"))) {
      return json({ message: "No API key found in request" }, 401);
    }
    if (missingTables.some((table) => path === `/rest/v1/${table}`)) {
      return json({ code: "PGRST205", message: "Could not find the table in the schema cache" }, 404);
    }
    return route(request, url);
  }

  return {
    handle,
    calls,
    outbox,
    users,
    practiceSessions,
    entitlements,
    accountPurchases,
    latestEmail,
    // Same signature as the global fetch, answered by the fake.
    fetch: (input, init) => handle(new Request(input, init)),
    expireAccessTokens: () => accessTokens.clear(),
    // Seeds a confirmed email-and-password account.
    addUser: (email, password) => createUser(email, password, true),
  };
}
