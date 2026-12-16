// Purchases on jazzjam.app, through the RevenueCat Web SDK with Paddle as the
// payment provider (docs/billing-setup.md).
//
// Every purchase belongs to a signed-in student: the SDK is configured with the
// app user id the Worker reads from the student's session (GET /billing/config,
// worker/billing.mjs), which is their Supabase user id. Signed out, the Worker
// hands over nothing, the SDK is never loaded, and startPurchase sends the visitor
// to sign in instead. RevenueCat is never left to make up an anonymous id, so no
// payment ends up without an owner.
//
// Nothing on the site calls this yet: the buy button is amypellegrini/jazzjamweb#98.
//
//   import { startPurchase } from "/assets/js/billing/purchases.mjs";
//   await startPurchase();                                 // current offering, first package
//   await startPurchase({ offeringId: "…", packageId: "…" });

// The SDK as published to npm, copied into the build by .eleventy.js.
export const SDK_URL = "/assets/vendor/revenuecat/purchases.es.js";

const CONFIG_URL = "/billing/config";
const SIGN_IN = "/account/sign-in/";

// Why a purchase could not go ahead. code is one of:
//   signed_out     nobody is signed in
//   unavailable    purchases are not set up, or the Worker could not be reached or
//                  could not check who is signed in; never a reason to sign in again
//   misconfigured  the site's keys are wrong for its environment
//   not_offered    RevenueCat has no such offering or package
export class PurchaseUnavailableError extends Error {
  constructor(code) {
    super(`Purchase unavailable: ${code}`);
    this.name = "PurchaseUnavailableError";
    this.code = code;
  }
}

const REFUSALS = new Set(["signed_out", "unavailable", "misconfigured"]);

export function createBilling({ fetch, loadSdk, location }) {
  let ready = null;

  async function config() {
    let response;
    let body;
    try {
      response = await fetch(CONFIG_URL, { credentials: "same-origin", headers: { accept: "application/json" } });
      body = await response.json();
    } catch {
      throw new PurchaseUnavailableError("unavailable");
    }
    if (!response.ok) throw new PurchaseUnavailableError(REFUSALS.has(body?.error) ? body.error : "unavailable");
    const usable = ["apiKey", "appUserId"].every((name) => typeof body?.[name] === "string" && body[name]);
    if (!usable) throw new PurchaseUnavailableError("unavailable");
    return body;
  }

  async function configure() {
    const { apiKey, appUserId, email, environment } = await config();
    const { Purchases } = await loadSdk();
    const instance = Purchases.configure({ apiKey, appUserId });
    // Belt and braces: whatever the SDK did with it, the buyer must be this student.
    if (instance.isAnonymous() || instance.getAppUserId() !== appUserId) {
      throw new PurchaseUnavailableError("unavailable");
    }
    // The Worker keeps sandbox keys out of production; this catches the keys the
    // SDK itself can tell are sandbox ones.
    if (environment === "production" && instance.isSandbox()) throw new PurchaseUnavailableError("misconfigured");
    return { instance, email };
  }

  // The configured SDK and the student's email, set up once per page. A refusal is
  // not kept, so asking again after signing in starts afresh.
  function session() {
    ready ??= configure().catch((error) => {
      ready = null;
      throw error;
    });
    return ready;
  }

  // The RevenueCat SDK, configured as the signed-in student.
  async function purchases() {
    return (await session()).instance;
  }

  // Opens the checkout for one package: the current offering's first one unless
  // told otherwise. Resolves with the SDK's purchase result.
  async function startPurchase({ offeringId, packageId } = {}) {
    let current;
    try {
      current = await session();
    } catch (error) {
      if (error instanceof PurchaseUnavailableError && error.code === "signed_out") {
        const here = location.pathname + location.search;
        location.assign(`${SIGN_IN}?next=${encodeURIComponent(here)}`);
      }
      throw error;
    }
    const { instance, email } = current;
    const offerings = await instance.getOfferings();
    const offering = offeringId ? offerings.all?.[offeringId] : offerings.current;
    const packages = offering?.availablePackages ?? [];
    const rcPackage = packageId ? packages.find((item) => item.identifier === packageId) : packages[0];
    if (!rcPackage) throw new PurchaseUnavailableError("not_offered");
    return instance.purchase(email ? { rcPackage, customerEmail: email } : { rcPackage });
  }

  return { purchases, startPurchase };
}

// The page's own: the browser's fetch and address bar, and the SDK loaded only
// once a signed-in student is about to need it.
const billing = createBilling({
  fetch: (...args) => globalThis.fetch(...args),
  loadSdk: () => import(SDK_URL),
  location: {
    get pathname() {
      return globalThis.location.pathname;
    },
    get search() {
      return globalThis.location.search;
    },
    assign: (to) => globalThis.location.assign(to),
  },
});

export const purchases = billing.purchases;
export const startPurchase = billing.startPurchase;
