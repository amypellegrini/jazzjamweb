// The auth routes the site's account pages and header talk to. The browser never
// sees a Supabase token: they live in HttpOnly cookies set here, and pages learn
// who is signed in from GET /auth/session. Forms post here and get a 303 back to
// a page, with ?error=<code> or ?notice=<code> for src/assets/js/account-forms.js
// to put into words.
import { clearCookie, decode, parseCookies, serializeCookie } from "./cookies.mjs";
import { createPkcePair } from "./pkce.mjs";
import { createSupabaseAuth } from "./supabase.mjs";

export const COOKIES = { access: "jj_at", refresh: "jj_rt", pkce: "jj_pkce", next: "jj_next", student: "jj_student" };

// Long enough to get through Google's consent screen.
const PKCE_MAX_AGE = 600;

// How long a browser that signed up remembers the page it came from, while the student
// goes to find the confirmation email.
const NEXT_MAX_AGE = 60 * 60 * 24;

// How long a signed-in browser stays signed in without coming back. Every visit
// that refreshes the session starts the clock again.
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

const PAGES = {
  account: "/account/",
  signIn: "/account/sign-in/",
  signUp: "/account/sign-up/",
  forgotPassword: "/account/forgot-password/",
  resetPassword: "/account/reset-password/",
};

// The Supabase email-link types /auth/confirm accepts (docs/supabase-setup.md has
// the email templates that produce the links), and the page each one lands on.
const EMAIL_LINK_LANDING = {
  email: PAGES.account,
  signup: PAGES.account,
  recovery: PAGES.resetPassword,
};

export function json(body, init = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...init.headers },
  });
}

function redirect(to, cookies = []) {
  const response = new Response(null, { status: 303, headers: { location: to, "cache-control": "no-store" } });
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  return response;
}

const CONFIRM_COPY = {
  email: { title: "Confirm your email", button: "Confirm my email" },
  signup: { title: "Confirm your email", button: "Confirm my email" },
  recovery: { title: "Choose a new password", button: "Continue to choose a new password" },
};

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// Self-contained on purpose: no analytics or third-party script ever sees the
// token in this page's address, and a same-origin referrer policy keeps it off any
// other site (no-referrer would send Origin: null and fail the cross-site check).
function confirmPage({ tokenHash, type }) {
  const copy = CONFIRM_COPY[type];
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${copy.title} - Jazz Jam Studio</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f7f9; color: #1d2430;
    font-family: system-ui, -apple-system, sans-serif; }
  main { max-width: 26rem; padding: 2rem 1.5rem; text-align: center; }
  button { font: inherit; font-weight: 600; padding: 0.8rem 1.4rem; min-height: 44px; border: 0; border-radius: 8px;
    background: #1d4ed8; color: #fff; cursor: pointer; }
  @media (prefers-color-scheme: dark) { body { background: #12161d; color: #e6e9ef; } }
</style>
</head>
<body>
<main>
<h1>${copy.title}</h1>
<form method="post" action="/auth/confirm">
<input type="hidden" name="token_hash" value="${escapeHtml(tokenHash)}" />
<input type="hidden" name="type" value="${escapeHtml(type)}" />
<button type="submit">${copy.button}</button>
</form>
</main>
</body>
</html>
`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "same-origin",
      "content-security-policy": "frame-ancestors 'none'",
      "x-robots-tag": "noindex",
    },
  });
}

function withQuery(path, params) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value));
  return query.size ? `${path}?${query}` : path;
}

// Only a path on this site: never another origin, nor a protocol-relative URL.
// Control characters are refused outright: browsers strip tabs and newlines when
// they read a Location header, so "/\t/evil.example" would arrive as
// "//evil.example", and a CR or LF would break the header itself.
const SAME_SITE_BASE = "https://same-site.invalid";
export function safeNext(value, fallback = PAGES.account) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(value)
  ) {
    return fallback;
  }
  const resolved = new URL(value, SAME_SITE_BASE);
  // Dot segments can collapse "/.//host" into "//host", which a browser reads as another site.
  if (resolved.origin !== SAME_SITE_BASE || resolved.pathname.startsWith("//")) return fallback;
  return resolved.pathname + resolved.search + resolved.hash;
}

// Names a student to the course's own pages without giving their id or email away: the same for
// every visit, and of no use anywhere else.
export async function studentKey(user) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lesson-reads:${user.id}`));
  return [...new Uint8Array(digest).slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The session's two tokens and, for the page to read, the key of the student they belong to
// (src/assets/js/course-progress.mjs). The three are only ever set, and cleared, together.
async function sessionCookies(session) {
  return [
    session.user?.id
      ? serializeCookie(COOKIES.student, await studentKey(session.user), { maxAge: SESSION_MAX_AGE, httpOnly: false })
      : clearCookie(COOKIES.student),
    serializeCookie(COOKIES.access, session.access_token, { maxAge: SESSION_MAX_AGE }),
    serializeCookie(COOKIES.refresh, session.refresh_token, { maxAge: SESSION_MAX_AGE }),
  ];
}

// A form post from another site (login CSRF) is refused before it reaches Supabase.
export function crossSite(request, url) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return true;
  const origin = request.headers.get("origin");
  return Boolean(origin) && origin !== url.origin;
}

async function form(request) {
  try {
    const data = await request.formData();
    return Object.fromEntries([...data].map(([key, value]) => [key, typeof value === "string" ? value : ""]));
  } catch {
    return {};
  }
}

function clearSessionCookies() {
  return [clearCookie(COOKIES.access), clearCookie(COOKIES.refresh), clearCookie(COOKIES.student)];
}

// The signed-in user behind the request's cookies (user null when there is none),
// with the access token that proved it. An access token lasts an hour; after that
// the refresh token gets a new pair, which is what keeps a student signed in
// across browser restarts. Cookies to send back ride along in setCookies.
//
// user null has two causes, told apart by unavailable: false when there is no
// session, or Supabase turned its tokens down; true when the request carried tokens
// and Supabase could not be asked (no answer, a 5xx, or a 429 rate limit), so nobody
// knows whether the student is signed in.
const TOKEN_REJECTED = new Set([400, 401, 403]);
export async function currentUser(supabase, cookies) {
  const access = cookies[COOKIES.access];
  const refresh = cookies[COOKIES.refresh];
  // The answer that settled it: the refresh token's when there is one, since it
  // outlives the access token and has the last word.
  let failure = null;
  if (access) {
    const result = await supabase.getUser(access);
    if (result.ok) {
      // A key that is not this student's goes. A missing one waits for the session's renewal: set on
      // its own it could arrive after someone else has signed in, and name the wrong student.
      const key = cookies[COOKIES.student];
      const stray = key && key !== (await studentKey(result.data));
      return { user: result.data, access, setCookies: stray ? [clearCookie(COOKIES.student)] : [], unavailable: false };
    }
    failure = result;
  }
  // With no session, a key left behind is nobody's.
  if (!access && !refresh && cookies[COOKIES.student]) {
    return { user: null, access: null, setCookies: [clearCookie(COOKIES.student)], unavailable: false };
  }
  if (refresh) {
    const result = await supabase.refreshSession(refresh);
    if (result.ok) {
      return {
        user: result.data.user,
        access: result.data.access_token,
        setCookies: await sessionCookies(result.data),
        unavailable: false,
      };
    }
    failure = result;
  }
  // Only Supabase turning the token down ends the session; an outage (no answer,
  // or a 5xx) or a rate limit (429) leaves the cookies for the next visit to try again.
  const rejected = failure !== null && TOKEN_REJECTED.has(failure.status);
  return {
    user: null,
    access: null,
    setCookies: rejected ? clearSessionCookies() : [],
    unavailable: failure !== null && !rejected,
  };
}

const routes = {
  "GET /auth/session": async ({ supabase, cookies }) => {
    if (!supabase) return json({ signedIn: false });
    const { user, setCookies } = await currentUser(supabase, cookies);
    const response = json(user ? { signedIn: true, user: { email: user.email } } : { signedIn: false });
    for (const cookie of setCookies) response.headers.append("set-cookie", cookie);
    return response;
  },

  "POST /auth/sign-up": async ({ request, url, supabase, signedIn }) => {
    const { email, password, next } = await form(request);
    if (!supabase) return redirect(withQuery(PAGES.signUp, { error: "unavailable" }));
    const result = await supabase.signUp({ email, password, redirectTo: `${url.origin}/auth/confirm` });
    if (!result.ok) return redirect(withQuery(PAGES.signUp, { error: result.error, next }));
    // With "Confirm email" on (Supabase's default) there is no session until the
    // emailed link comes back to /auth/confirm. The link cannot say where the student
    // was (its address has to match Supabase's redirect allow-list), so a cookie does.
    if (!result.data?.access_token) {
      const back = safeNext(next, "");
      return redirect(withQuery(PAGES.signUp, { notice: "check_email", next: back }), [
        back ? serializeCookie(COOKIES.next, back, { maxAge: NEXT_MAX_AGE }) : clearCookie(COOKIES.next),
      ]);
    }
    return redirect(safeNext(next), await signedIn(result.data));
  },

  "POST /auth/sign-in": async ({ request, supabase, signedIn }) => {
    const { email, password, next } = await form(request);
    if (!supabase) return redirect(withQuery(PAGES.signIn, { error: "unavailable" }));
    const result = await supabase.signInWithPassword({ email, password });
    if (!result.ok) return redirect(withQuery(PAGES.signIn, { error: result.error, next }));
    return redirect(safeNext(next), await signedIn(result.data));
  },

  "GET /auth/google": async ({ url, supabase }) => {
    if (!supabase) return redirect(withQuery(PAGES.signIn, { error: "unavailable" }));
    const { verifier, challenge } = await createPkcePair();
    const next = safeNext(url.searchParams.get("next"));
    const to = supabase.authorizeUrl({
      provider: "google",
      redirectTo: `${url.origin}/auth/callback`,
      codeChallenge: challenge,
    });
    const response = new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store" } });
    const value = `${verifier}|${encodeURIComponent(next)}`;
    response.headers.append("set-cookie", serializeCookie(COOKIES.pkce, value, { maxAge: PKCE_MAX_AGE }));
    return response;
  },

  "GET /auth/callback": async ({ url, supabase, cookies, signedIn }) => {
    const clearPkce = clearCookie(COOKIES.pkce);
    const [verifier, encodedNext] = (cookies[COOKIES.pkce] ?? "").split("|");
    const code = url.searchParams.get("code");
    const next = safeNext(decode(encodedNext ?? ""), "");
    if (!supabase || !code || !verifier) {
      return redirect(withQuery(PAGES.signIn, { error: supabase ? "oauth_failed" : "unavailable", next }), [clearPkce]);
    }
    const result = await supabase.exchangeCode({ code, verifier });
    if (!result.ok) return redirect(withQuery(PAGES.signIn, { error: "oauth_failed", next }), [clearPkce]);
    return redirect(next || PAGES.account, [clearPkce, ...(await signedIn(result.data))]);
  },

  // Opening the link only shows a button: mail scanners (Outlook Safe Links and the
  // like) fetch links before the student does, and a GET that verified the one-time
  // token would leave the student a "link expired" page. The click posts it back.
  "GET /auth/confirm": async ({ url }) => {
    const tokenHash = url.searchParams.get("token_hash");
    const type = url.searchParams.get("type");
    if (!tokenHash || !Object.hasOwn(EMAIL_LINK_LANDING, type)) {
      return redirect(withQuery(PAGES.signIn, { error: "link_expired" }));
    }
    return confirmPage({ tokenHash, type });
  },

  "POST /auth/confirm": async ({ request, supabase, cookies, signedIn }) => {
    const { token_hash: tokenHash, type } = await form(request);
    if (!supabase) return redirect(withQuery(PAGES.signIn, { error: "unavailable" }));
    // Back to the page the student signed up from; a password reset has a page of its own.
    const next = type === "recovery" ? "" : safeNext(cookies[COOKIES.next], "");
    const expired = redirect(withQuery(PAGES.signIn, { error: "link_expired", next }));
    if (!tokenHash || !Object.hasOwn(EMAIL_LINK_LANDING, type)) return expired;
    const result = await supabase.verifyEmailLink({ tokenHash, type });
    if (!result.ok) return expired;
    if (!next) return redirect(EMAIL_LINK_LANDING[type], await signedIn(result.data));
    return redirect(next, [clearCookie(COOKIES.next), ...(await signedIn(result.data))]);
  },

  "POST /auth/sign-out": async ({ request, supabase, cookies }) => {
    const { next } = await form(request);
    // Revoke the session at Supabase too, so a copied cookie stops working (with a
    // fresh access token if the old one has expired). Best effort: the browser's
    // cookies go either way.
    if (supabase) {
      const { access } = await currentUser(supabase, cookies);
      if (access) await supabase.signOut(access);
    }
    return redirect(safeNext(next, "/"), clearSessionCookies());
  },

  // Always the same answer, so the form can't be used to find out who has an account.
  "POST /auth/forgot-password": async ({ request, url, supabase }) => {
    const { email } = await form(request);
    if (!supabase) return redirect(withQuery(PAGES.forgotPassword, { error: "unavailable" }));
    const result = await supabase.recover({ email, redirectTo: `${url.origin}/auth/confirm` });
    if (!result.ok && result.error === "rate_limited") {
      return redirect(withQuery(PAGES.forgotPassword, { error: "rate_limited" }));
    }
    return redirect(withQuery(PAGES.forgotPassword, { notice: "reset_sent" }));
  },

  "POST /auth/update-password": async ({ request, supabase, cookies }) => {
    const { password } = await form(request);
    if (!supabase) return redirect(withQuery(PAGES.resetPassword, { error: "unavailable" }));
    // Supabase answers an update that names no password with a success that changes nothing.
    if (!password) return redirect(withQuery(PAGES.resetPassword, { error: "password_required" }));
    const { user, access, setCookies } = await currentUser(supabase, cookies);
    if (!user) return redirect(withQuery(PAGES.forgotPassword, { error: "link_expired" }), setCookies);
    const result = await supabase.updateUser(access, { password });
    if (!result.ok) return redirect(withQuery(PAGES.resetPassword, { error: result.error }), setCookies);
    return redirect(withQuery(PAGES.account, { notice: "password_updated" }), setCookies);
  },
};

// The Supabase client for this Worker's project, or null until it is configured.
export function supabaseFor(env, fetch) {
  return env.SUPABASE_URL && env.SUPABASE_ANON_KEY
    ? createSupabaseAuth({ url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, fetch })
    : null;
}

// onSignedIn is called with the student's Supabase user each time one signs in, by whichever
// route, and waited for before they are sent on. Renewing a session is not signing in.
export async function handleAuth(request, env, { fetch, onSignedIn = async () => {} }) {
  const url = new URL(request.url);
  const route = routes[`${request.method} ${url.pathname}`];
  if (!route) return new Response("Not found", { status: 404 });
  if (request.method === "POST" && crossSite(request, url)) return new Response("Forbidden", { status: 403 });
  // The cookies of a session that has just begun.
  const signedIn = async (session) => {
    await onSignedIn(session.user);
    return sessionCookies(session);
  };
  const cookies = parseCookies(request.headers.get("cookie"));
  return route({ request, url, env, supabase: supabaseFor(env, fetch), cookies, signedIn });
}
