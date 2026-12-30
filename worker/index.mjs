// The jazzjam.app Worker: the auth routes under /auth/, the signed-in student's
// data under /api/, what their browser needs to buy something under /billing/, the
// webhooks other services call under /webhooks/, the lessons not open to everyone, and the
// Eleventy build (the static assets binding) for everything else. worker/main.mjs is what
// is deployed: this, with those lessons handed to it.
import { handleAuth } from "./auth.mjs";
import { handleBilling } from "./billing.mjs";
import { syncBillingEvent, syncOnSignIn } from "./entitlements.mjs";
import { handleGatedLesson } from "./gated-lesson.mjs";
import { handleApi } from "./practice.mjs";
import { redirectFor } from "./redirects.mjs";
import { handleRevenueCatWebhook } from "./revenuecat-webhook.mjs";

// onBillingEvent is what happens to a verified RevenueCat event; left out, the student's
// entitlements are brought up to date (worker/entitlements.mjs). gatedLessons has, by its
// address, each lesson not open to everyone: its whole page when it needs a login, { html, access }
// when it has to be bought (worker/gated-lesson.mjs). Without it such a lesson is only its teaser.
export async function handleRequest(
  request,
  env,
  { fetch = globalThis.fetch, onBillingEvent, gatedLessons = {} } = {},
) {
  const url = new URL(request.url);
  const { pathname } = url;
  const redirect = redirectFor(url);
  if (redirect) return redirect;
  if (pathname.startsWith("/auth/"))
    return handleAuth(request, env, { fetch, onSignedIn: (user) => syncOnSignIn(user, env, { fetch }) });
  if (pathname.startsWith("/api/")) return handleApi(request, env, { fetch });
  if (pathname.startsWith("/billing/")) return handleBilling(request, env, { fetch });
  if (pathname === "/webhooks/revenuecat")
    return handleRevenueCatWebhook(request, env, {
      onEvent: onBillingEvent ?? ((event) => syncBillingEvent(event, env, { fetch })),
    });
  if (pathname.startsWith("/webhooks/")) return new Response("Not found", { status: 404 });
  if (Object.hasOwn(gatedLessons, pathname) && ["GET", "HEAD"].includes(request.method))
    return handleGatedLesson(request, env, { fetch, lesson: gatedLessons[pathname] });
  return env.ASSETS.fetch(request);
}
