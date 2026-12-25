// A lesson that needs a login (amypellegrini/jazzjamweb#198). What the site publishes at its
// address is only a teaser, so nothing among the static assets holds the rest of the lesson, however
// it is asked for. The whole page is handed to the Worker instead, which gives it to a student whose
// session Supabase has just vouched for; everyone else, and every doubt, gets the teaser.
import { currentUser, supabaseFor } from "./auth.mjs";
import { parseCookies } from "./cookies.mjs";

// The same address answers two ways, so neither answer may be kept: a stored teaser would greet
// the student who has just signed in, a stored lesson whoever comes after they sign out.
const NOT_STORED = "private, no-store";

export async function handleGatedLesson(request, env, { fetch, html }) {
  const supabase = supabaseFor(env, fetch);
  const { user, setCookies, unavailable } = supabase
    ? await currentUser(supabase, parseCookies(request.headers.get("cookie")))
    : { user: null, setCookies: [], unavailable: false };

  let response;
  if (user) {
    response = new Response(request.method === "HEAD" ? null : html, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  } else {
    // Without the visitor's own headers: a conditional request could be answered "not modified".
    const teaser = await env.ASSETS.fetch(new Request(request.url, { method: request.method }));
    // Not knowing who this is (an outage) is said in the status, as the practice API does.
    response = new Response(teaser.body, { status: unavailable ? 503 : teaser.status, headers: teaser.headers });
    response.headers.delete("etag");
    response.headers.delete("last-modified");
  }
  response.headers.set("cache-control", NOT_STORED);
  for (const cookie of setCookies) response.headers.append("set-cookie", cookie);
  return response;
}
