// A thin client for the Supabase Auth (GoTrue) REST API, the endpoints supabase-js
// calls under the hood. Every call resolves to { ok: true, data } or
// { ok: false, status, error }, where error is one of the codes the account pages
// know how to explain (see src/assets/js/account-forms.js).
const ERROR_CODES = {
  invalid_credentials: "invalid_credentials",
  invalid_grant: "invalid_credentials",
  user_already_exists: "email_taken",
  email_exists: "email_taken",
  weak_password: "weak_password",
  same_password: "same_password",
  email_not_confirmed: "email_not_confirmed",
  email_address_invalid: "invalid_email",
  over_email_send_rate_limit: "rate_limited",
  over_request_rate_limit: "rate_limited",
  otp_expired: "link_expired",
  bad_code_verifier: "oauth_failed",
  flow_state_not_found: "oauth_failed",
  flow_state_expired: "oauth_failed",
};

// Supabase answers validation_failed to any malformed request, and only its message says
// what was wrong. A password is also refused this way when it is over 72 bytes.
function validationCode(message) {
  if (/^password cannot be longer/i.test(message)) return "password_too_long";
  return /\bemail\b/i.test(message) ? "invalid_email" : "unknown";
}

function errorCode(status, data) {
  const raw = data?.error_code ?? data?.error;
  if (raw === "validation_failed") return validationCode(data.msg ?? "");
  if (raw && ERROR_CODES[raw]) return ERROR_CODES[raw];
  if (status === 429) return "rate_limited";
  return "unknown";
}

// One Supabase HTTP API (Auth at /auth/v1, Data at /rest/v1) as a call function.
function apiClient({ url, anonKey, fetch, prefix }) {
  const base = `${url.replace(/\/+$/, "")}${prefix}`;

  function endpoint(path, query = {}) {
    const target = new URL(base + path);
    for (const [key, value] of Object.entries(query)) if (value != null) target.searchParams.set(key, value);
    return target;
  }

  async function call(path, { method = "POST", body, token, query, headers: extra = {} } = {}) {
    // The key goes in apikey only: Supabase's newer publishable keys are not JWTs,
    // so Authorization carries nothing but a signed-in user's own access token.
    const headers = { apikey: anonKey, ...extra };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    let response;
    try {
      response = await fetch(endpoint(path, query), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return { ok: false, status: 0, error: "unavailable" };
    }
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return response.ok ? { ok: true, data } : { ok: false, status: response.status, error: errorCode(response.status, data) };
  }

  return { endpoint, call };
}

export function createSupabaseAuth({ url, anonKey, fetch = globalThis.fetch }) {
  const { endpoint, call } = apiClient({ url, anonKey, fetch, prefix: "/auth/v1" });

  return {
    signUp: ({ email, password, redirectTo }) =>
      call("/signup", { query: { redirect_to: redirectTo }, body: { email, password } }),
    signInWithPassword: ({ email, password }) =>
      call("/token", { query: { grant_type: "password" }, body: { email, password } }),
    exchangeCode: ({ code, verifier }) =>
      call("/token", { query: { grant_type: "pkce" }, body: { auth_code: code, code_verifier: verifier } }),
    // Where the browser goes to sign in with a provider; Supabase comes back to
    // redirectTo with ?code= (or ?error=).
    authorizeUrl: ({ provider, redirectTo, codeChallenge }) =>
      endpoint("/authorize", {
        provider,
        redirect_to: redirectTo,
        code_challenge: codeChallenge,
        code_challenge_method: "s256",
      }).toString(),
    verifyEmailLink: ({ tokenHash, type }) => call("/verify", { body: { token_hash: tokenHash, type } }),
    recover: ({ email, redirectTo }) => call("/recover", { query: { redirect_to: redirectTo }, body: { email } }),
    updateUser: (accessToken, attributes) => call("/user", { method: "PUT", token: accessToken, body: attributes }),
    signOut: (accessToken) => call("/logout", { token: accessToken, query: { scope: "local" } }),
    getUser: (accessToken) => call("/user", { method: "GET", token: accessToken }),
    refreshSession: (refreshToken) =>
      call("/token", { query: { grant_type: "refresh_token" }, body: { refresh_token: refreshToken } }),
  };
}

// The Data API, always as the signed-in student: their access token is what the
// tables' row-level security checks, so the Worker can only ever reach their own rows.
const PRACTICE_SESSION_COLUMNS = "id,practised_at,exercise_id,key,tempo_bpm,repeats,assessment";

export function createSupabaseData({ url, anonKey, fetch = globalThis.fetch }) {
  const { call } = apiClient({ url, anonKey, fetch, prefix: "/rest/v1" });
  return {
    // The row as stored, with the time Postgres gave it; user_id is filled in by the
    // database from the token (it defaults to auth.uid()).
    insertPracticeSession: async (accessToken, session) => {
      const result = await call("/practice_sessions", {
        token: accessToken,
        query: { select: PRACTICE_SESSION_COLUMNS },
        headers: { prefer: "return=representation" },
        body: session,
      });
      return result.ok ? { ok: true, data: result.data[0] } : result;
    },
    listPracticeSessions: (accessToken) =>
      call("/practice_sessions", {
        method: "GET",
        token: accessToken,
        query: { select: PRACTICE_SESSION_COLUMNS, order: "practised_at.asc" },
      }),
    // Reading a lesson again keeps the row it already has.
    insertLessonRead: (accessToken, lessonId) =>
      call("/lesson_reads", {
        token: accessToken,
        query: { on_conflict: "user_id,lesson_id" },
        headers: { prefer: "resolution=ignore-duplicates,return=minimal" },
        body: { lesson_id: lessonId },
      }),
    listLessonReads: (accessToken) =>
      call("/lesson_reads", { method: "GET", token: accessToken, query: { select: "lesson_id" } }),
    findEntitlement: (accessToken, { entitlementId, environment }) =>
      call("/entitlements", {
        method: "GET",
        token: accessToken,
        query: { select: "user_id,expires_at", entitlement_id: `eq.${entitlementId}`, environment: `eq.${environment}` },
      }),
  };
}

// The Data API with the project's secret key, which skips row-level security: only for what no
// student may do themselves, and never for a call on their behalf.
export function createSupabaseAdmin({ url, secretKey, fetch = globalThis.fetch }) {
  const { call } = apiClient({ url, anonKey: secretKey, fetch, prefix: "/rest/v1" });
  // The legacy service_role key is a JWT, and only counts when it is also the bearer.
  const token = secretKey.startsWith("eyJ") ? secretKey : undefined;
  return {
    // Resolves with "synced", "stale" or "unknown_user" (supabase/migrations/20261227120000_entitlements.sql).
    syncEntitlements: ({ userId, environment, asOf, held }) =>
      call("/rpc/sync_entitlements", {
        token,
        body: { p_user_id: userId, p_environment: environment, p_as_of: asOf, p_entitlements: held },
      }),
  };
}
