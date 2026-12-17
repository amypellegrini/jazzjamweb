// Purchases on jazzjam.app, through the RevenueCat Web SDK with Paddle as the
// payment provider (docs/billing-setup.md).
//
// Every purchase belongs to a signed-in student: the SDK is configured with the
// app user id the Worker reads from the student's session (GET /billing/config,
// worker/billing.mjs), which is their Supabase user id. The Worker is asked again
// before every purchase, so a page left open across a change of account buys for
// whoever is signed in now, not whoever opened it. Signed out, the Worker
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
  // The SDK as last configured on this page, and for whom: { instance, apiKey,
  // appUserId }. Only ever reused for the same student, never trusted on its own:
  // who is signed in can change under an open page (a sign-out and another sign-in
  // from a second tab), so the Worker is asked again every time.
  let configured = null;
  let queue = Promise.resolve();

  // One at a time, so two calls landing together cannot configure the SDK twice
  // or cross over each other's accounts.
  function inTurn(task) {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  }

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

  async function configure({ apiKey, appUserId, environment }) {
    const { Purchases } = await loadSdk();
    // Configuring again replaces the SDK's instance, which is how the page moves
    // from one student to the next.
    const instance = Purchases.configure({ apiKey, appUserId });
    // Belt and braces: whatever the SDK did with it, the buyer must be this student.
    if (instance.isAnonymous() || instance.getAppUserId() !== appUserId) {
      throw new PurchaseUnavailableError("unavailable");
    }
    // The Worker keeps sandbox keys out of production; this catches the keys the
    // SDK itself can tell are sandbox ones.
    if (environment === "production" && instance.isSandbox()) throw new PurchaseUnavailableError("misconfigured");
    return { instance, apiKey, appUserId };
  }

  // Asks the Worker who is signed in now, and answers with the SDK configured as
  // exactly that student: the one already here if it is theirs, a fresh one if not.
  // Any refusal drops the SDK left on the page, so it cannot be bought with later.
  function session() {
    return inTurn(async () => {
      let answer;
      try {
        answer = await config();
      } catch (error) {
        configured = null;
        throw error;
      }
      if (configured?.appUserId !== answer.appUserId || configured?.apiKey !== answer.apiKey) {
        configured = null;
        configured = await configure(answer);
      }
      return { instance: configured.instance, appUserId: answer.appUserId, email: answer.email };
    });
  }

  // The RevenueCat SDK, configured as the student who is signed in at the moment of
  // the call (the Worker is asked each time; the same student gets the same
  // instance). That is all it promises: the instance is not re-checked afterwards,
  // so do not keep it to buy with later. To buy, call startPurchase, which checks
  // again itself.
  async function purchases() {
    return (await session()).instance;
  }

  // Opens the checkout for one package: the current offering's first one unless
  // told otherwise. Resolves with the SDK's purchase result. Who is signed in is
  // checked on every call, and the checkout is only ever opened as the student the
  // Worker just named.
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
    const { instance, appUserId, email } = current;
    const offerings = await instance.getOfferings();
    const offering = offeringId ? offerings.all?.[offeringId] : offerings.current;
    const packages = offering?.availablePackages ?? [];
    const rcPackage = packageId ? packages.find((item) => item.identifier === packageId) : packages[0];
    if (!rcPackage) throw new PurchaseUnavailableError("not_offered");
    // The last look before money moves: the SDK must still be this student's.
    if (instance.isAnonymous() || instance.getAppUserId() !== appUserId) {
      throw new PurchaseUnavailableError("unavailable");
    }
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
