// GET /billing/config: what the browser needs to start a purchase with the
// RevenueCat Web SDK (src/assets/js/billing/purchases.mjs), and only for a student
// who is signed in. The answer names the buyer: appUserId is the student's Supabase
// user id, read here from their session, so the browser never chooses whose
// purchase it is and a signed-out visitor is given nothing to buy with.
//
// GET /billing/payment-config: what the payment page (src/account/payment.njk) needs to
// load Paddle.js, for anyone, because Paddle's emails bring people there signed out.
// docs/billing-setup.md has the reasoning and the settings.
import { currentUser, supabaseFor } from "./auth.mjs";
import { parseCookies } from "./cookies.mjs";

// Each environment reads its own setting and never the other's. That, and not the
// look of the key, is what keeps a sandbox key out of production: RevenueCat's
// Paddle keys start pdl_ in sandbox and live alike.
const KEY_SETTING = { production: "REVENUECAT_API_KEY_LIVE", sandbox: "REVENUECAT_API_KEY_SANDBOX" };

// The prefixes RevenueCat does mark as test-only (Web Billing sandbox, Stripe
// sandbox, Test Store). Paddle is the provider here, but one of these in the live
// setting can only be a mistake.
const TEST_KEY = /^(rcb_sb_|strp_sb_|test_)/;

// Keys that must never reach a browser, in either environment. Paddle's own API keys
// (pdl_sdbx_apikey_…, pdl_live_apikey_…) start pdl_ just like RevenueCat's public
// Paddle keys, so a pasted Paddle key looks plausible; it belongs only in RevenueCat's
// Paddle app settings. sk_ is a RevenueCat secret key.
const PADDLE_API_KEY = /_apikey_/;
const REVENUECAT_SECRET_KEY = /^sk_/;

// Production unless the Worker says "sandbox" in so many words: a typo or a missing
// setting must land on the side that refuses sandbox keys.
export function billingEnvironment(env) {
  return env.BILLING_ENVIRONMENT === "sandbox" ? "sandbox" : "production";
}

// { key } for the environment's own key, or { error } with the code to answer with.
// A refusal names the setting at fault in the log, never the key.
export function revenueCatKey(env) {
  const environment = billingEnvironment(env);
  const other = environment === "production" ? "sandbox" : "production";
  const key = env[KEY_SETTING[environment]];
  if (!key) return { environment, error: "unavailable" };
  let problem = null;
  if (PADDLE_API_KEY.test(key)) problem = "looks like a Paddle API key";
  else if (REVENUECAT_SECRET_KEY.test(key)) problem = "looks like a RevenueCat secret key";
  else if (key === env[KEY_SETTING[other]]) problem = `holds the same key as ${KEY_SETTING[other]}`;
  else if (environment === "production" && TEST_KEY.test(key)) problem = "holds a sandbox or test key";
  if (problem) {
    console.error(`billing: ${KEY_SETTING[environment]} ${problem}; purchases are off until it is corrected`);
    return { environment, error: "misconfigured" };
  }
  return { environment, key };
}

// Paddle's client-side tokens, for Paddle.js. They are public, and unlike the keys above
// they say which environment they belong to, so each setting takes only its own kind.
// Paddle API keys, RevenueCat keys, the other environment's token and one cut short in a
// paste all fail the match, which is the format Paddle documents:
// https://developer.paddle.com/paddlejs/client-side-tokens
const TOKEN_SETTING = { production: "PADDLE_CLIENT_TOKEN_LIVE", sandbox: "PADDLE_CLIENT_TOKEN_SANDBOX" };
const CLIENT_TOKEN = { production: /^live_[a-zA-Z0-9]{27}$/, sandbox: /^test_[a-zA-Z0-9]{27}$/ };

// { token } for the environment's own token, or { error }, as revenueCatKey does.
export function paddleClientToken(env) {
  const environment = billingEnvironment(env);
  const setting = TOKEN_SETTING[environment];
  const token = env[setting];
  if (!token) return { environment, error: "unavailable" };
  if (!CLIENT_TOKEN[environment].test(token)) {
    console.error(`billing: ${setting} is not a ${environment} Paddle client-side token; the payment page is off until it is corrected`);
    return { environment, error: "misconfigured" };
  }
  return { environment, token };
}

function json(body, status = 200, cookies = []) {
  const response = new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  return response;
}

export async function handleBilling(request, env, { fetch }) {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" && pathname === "/billing/payment-config") {
    const { environment, token, error } = paddleClientToken(env);
    return error ? json({ error }, 503) : json({ token, environment });
  }
  if (request.method !== "GET" || pathname !== "/billing/config") return new Response("Not found", { status: 404 });

  const supabase = supabaseFor(env, fetch);
  if (!supabase) return json({ error: "unavailable" }, 503);
  const { user, setCookies, unavailable } = await currentUser(supabase, parseCookies(request.headers.get("cookie")));
  // Supabase could not be asked: the student may well be signed in, so this is not
  // the 401 that sends them to the sign-in page, and their cookies are left alone.
  if (unavailable) return json({ error: "unavailable" }, 503);
  if (!user?.id) return json({ error: "signed_out" }, 401, setCookies);

  const { environment, key, error } = revenueCatKey(env);
  if (error) return json({ error }, 503, setCookies);
  return json({ apiKey: key, appUserId: user.id, email: user.email ?? null, environment }, 200, setCookies);
}
