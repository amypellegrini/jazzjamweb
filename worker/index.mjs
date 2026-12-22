// The jazzjam.app Worker: the auth routes under /auth/, the signed-in student's
// data under /api/, what their browser needs to buy something under /billing/, the
// webhooks other services call under /webhooks/, and the Eleventy build (the static
// assets binding) for everything else.
import { handleAuth } from "./auth.mjs";
import { handleBilling } from "./billing.mjs";
import { handleApi } from "./practice.mjs";
import { redirectFor } from "./redirects.mjs";
import { handleRevenueCatWebhook } from "./revenuecat-webhook.mjs";

// onBillingEvent is what happens to a verified RevenueCat event; left out, it is
// logged (worker/revenuecat-webhook.mjs).
export async function handleRequest(request, env, { fetch = globalThis.fetch, onBillingEvent } = {}) {
  const url = new URL(request.url);
  const { pathname } = url;
  const redirect = redirectFor(url);
  if (redirect) return redirect;
  if (pathname.startsWith("/auth/")) return handleAuth(request, env, { fetch });
  if (pathname.startsWith("/api/")) return handleApi(request, env, { fetch });
  if (pathname.startsWith("/billing/")) return handleBilling(request, env, { fetch });
  if (pathname === "/webhooks/revenuecat") return handleRevenueCatWebhook(request, env, { onEvent: onBillingEvent });
  if (pathname.startsWith("/webhooks/")) return new Response("Not found", { status: 404 });
  return env.ASSETS.fetch(request);
}

export default {
  fetch: (request, env) => handleRequest(request, env),
};
