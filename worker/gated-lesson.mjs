// A lesson that is not open to everyone: it needs a login (amypellegrini/jazzjamweb#198), or the
// course bought (amypellegrini/jazzjamweb#88). What the site publishes at its address is only a
// teaser, so nothing among the static assets holds the rest of the lesson, however it is asked
// for. The whole page is handed to the Worker instead, which gives it to a student whose session
// Supabase has just vouched for and, where the course has to be bought, whose account has it;
// everyone else, and every doubt, gets the teaser.
import { COURSE_ENTITLEMENTS } from "../src/assets/js/billing/course-plans.mjs";
import { COOKIES, currentUser, supabaseFor } from "./auth.mjs";
import { parseCookies } from "./cookies.mjs";
import { holdsAnyEntitlement, STUDENT_TIMEOUT } from "./entitlements.mjs";

// The same address answers in more than one way, so no answer may be kept: a stored teaser would
// greet the student who has just signed in or bought the course, a stored lesson whoever comes
// after they sign out.
const NOT_STORED = "private, no-store";

// The teaser of a lesson that has to be bought asks the reader to buy the course, and carries, in
// a comment, what to say in place of that when nobody can tell whether they already have
// (src/_includes/block-chords/buy-prompt.njk has both).
const BUY_OR_TRY_AGAIN = /<!-- prompt: buy -->[\s\S]*?<!-- prompt: try again([\s\S]*?)-->/;
export const askToTryAgain = (teaser) => teaser.replace(BUY_OR_TRY_AGAIN, (_, tryAgain) => tryAgain.trim());

// fetch, until the time is up: then a call still waiting for its answer, or for the rest of it, fails
// as it does when the connection drops, and no other is sent. A call with a limit of its own keeps
// that one too.
function within(ms, fetch) {
  const limit = AbortSignal.timeout(ms);
  return async (input, init) => {
    limit.throwIfAborted();
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
  };
}

// Who is asking, and whether they may read the lesson. unavailable is true when that cannot be
// known right now.
//
// For a lesson that has to be bought, one limit covers every call this takes, so that a reader never
// waits longer than it however many there are. One that only needs a login has no limit: its teaser
// would ask a student who is signed in to sign in.
//
// The limit can cut off the renewal of a session that Supabase went on to complete. That does not
// sign the student out: their cookies are left alone, and Supabase gives the new tokens to whoever
// brings back the ones they replaced (https://supabase.com/docs/guides/auth/sessions).
async function admit(request, env, { fetch: unlimited, needsLoginOnly }) {
  const fetch = needsLoginOnly ? unlimited : within(STUDENT_TIMEOUT, unlimited);
  const cookies = parseCookies(request.headers.get("cookie"));
  const supabase = supabaseFor(env, fetch);
  if (!supabase) {
    const hasSession = Boolean(cookies[COOKIES.access] || cookies[COOKIES.refresh]);
    return { admitted: false, setCookies: [], unavailable: hasSession && !needsLoginOnly };
  }
  const { user, access, setCookies, unavailable } = await currentUser(supabase, cookies);
  if (!user || needsLoginOnly) return { admitted: Boolean(user), setCookies, unavailable };
  const course = await holdsAnyEntitlement({ env, fetch, access }, COURSE_ENTITLEMENTS);
  return { admitted: course.held, setCookies, unavailable: course.unavailable };
}

// lesson is the whole page of a lesson that needs a login, or { html, access } for one that needs
// more: access is "purchase", which anything but "login" is taken for.
export async function handleGatedLesson(request, env, { fetch, lesson }) {
  const { html, access } = typeof lesson === "string" ? { html: lesson, access: "login" } : lesson;
  const needsLoginOnly = access === "login";
  const { admitted, setCookies, unavailable } = await admit(request, env, { fetch, needsLoginOnly });

  let response;
  if (admitted) {
    response = new Response(request.method === "HEAD" ? null : html, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  } else {
    // Without the visitor's own headers: a conditional request could be answered "not modified".
    const teaser = await env.ASSETS.fetch(new Request(request.url, { method: request.method }));
    const tryAgain = unavailable && !needsLoginOnly && request.method !== "HEAD";
    // Not knowing who this is, or what they have bought (an outage), is said in the status, as the
    // practice API does.
    response = new Response(tryAgain ? askToTryAgain(await teaser.text()) : teaser.body, {
      status: unavailable ? 503 : teaser.status,
      headers: teaser.headers,
    });
    if (tryAgain) response.headers.delete("content-length"); // the published teaser's
    response.headers.delete("etag");
    response.headers.delete("last-modified");
  }
  response.headers.set("cache-control", NOT_STORED);
  for (const cookie of setCookies) response.headers.append("set-cookie", cookie);
  return response;
}
