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
// The course buy page calls it (src/assets/js/billing/buy-page.mjs,
// amypellegrini/jazzjamweb#98).
//
//   import { startPurchase, entitlements } from "/assets/js/billing/purchases.mjs";
//   await startPurchase();                                 // current offering, first package
//   await startPurchase({ offeringId: "…", packageId: "…" });
//   await startPurchase({ …, returnTo: "/path?after=sign-in", unlessEntitledTo: ["…"] });
//   await entitlements();                                  // ["block_chords", …]
//   await entitlements({ within: 10_000 });                // refused if that takes longer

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
//   already_owned  the student already holds an entitlement the purchase would give
export class PurchaseUnavailableError extends Error {
  constructor(code) {
    super(`Purchase unavailable: ${code}`);
    this.name = "PurchaseUnavailableError";
    this.code = code;
  }
}

// The checkout had opened when the purchase failed, so the student may have been charged.
// After a payment the SDK polls RevenueCat for its outcome, and rejects if that breaks or
// takes too long, with the same error codes it uses for a checkout that never got going.
// It can also never answer at all (LAST_REQUEST, below).
// cause is the SDK's own error, or says that there was none.
export class PurchaseUnconfirmedError extends Error {
  constructor(cause) {
    super(`Purchase unconfirmed: ${cause?.message ?? cause}`, { cause });
    this.name = "PurchaseUnconfirmedError";
  }
}

// RevenueCat's ErrorCode.UserCancelledError: the student closed the checkout.
export const CANCELLED = 1;

// How long the SDK is given to finish once a paid checkout has gone, in milliseconds. It
// takes the checkout off the page as soon as RevenueCat reports the payment, then asks for
// the customer once more, and if that request fails purchase() never settles
// (createCheckoutOnFinishedHandler in @revenuecat/purchases-js 1.83.0).
const LAST_REQUEST = 5000;

const REFUSALS = new Set(["signed_out", "unavailable", "misconfigured"]);

// watchCheckout(gone) calls gone() when the SDK's checkout leaves the page, and returns how
// to stop watching.
export function createBilling({ fetch, loadSdk, location, watchCheckout = () => () => {} }) {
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

  async function config(signal) {
    let response;
    let body;
    try {
      response = await fetch(CONFIG_URL, {
        credentials: "same-origin",
        headers: { accept: "application/json" },
        signal,
      });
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
  // signal gives up on a Worker that does not answer, which would hold up every later call.
  function session(signal) {
    return inTurn(async () => {
      let answer;
      try {
        answer = await config(signal);
      } catch (error) {
        configured = null;
        throw error;
      }
      if (configured?.appUserId !== answer.appUserId || configured?.apiKey !== answer.apiKey) {
        configured = null;
        configured = await configure(answer);
      }
      return {
        instance: configured.instance,
        appUserId: answer.appUserId,
        email: answer.email,
        environment: answer.environment,
      };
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

  // The ids of the entitlements RevenueCat says this student holds now. Sandbox and
  // live purchases grant the same entitlements (docs/billing-setup.md), so on the live
  // site one that came from a sandbox purchase is left out.
  async function held({ instance, environment }) {
    const { entitlements } = await instance.getCustomerInfo();
    return Object.entries(entitlements?.active ?? {})
      .filter(([, entitlement]) => environment !== "production" || !entitlement?.isSandbox)
      .map(([id]) => id);
  }

  // What the signed-in student holds, as a list of entitlement ids. Signed out it is
  // refused like purchases(), and nobody is sent anywhere. within is how long to wait for the
  // answer, in milliseconds: past it, the answer is refused as unavailable.
  async function entitlements({ within } = {}) {
    const late = new AbortController();
    const answer = session(late.signal).then(held);
    if (!within) return answer;
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new PurchaseUnavailableError("unavailable"));
        late.abort();
      }, within);
    });
    try {
      return await Promise.race([answer, expired]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Opens the checkout for one package: the current offering's first one unless
  // told otherwise. Resolves with the SDK's purchase result as soon as the payment is
  // complete: the SDK's own success page, which waits for the student to press Continue,
  // is skipped, so saying that it worked is up to the page that called. Who is signed in is
  // checked on every call, and the checkout is only ever opened as the student the
  // Worker just named.
  //
  // returnTo is where a signed-out visitor comes back to after signing in: this page,
  // unless told otherwise. unlessEntitledTo lists entitlements that make the purchase
  // pointless: a student holding any of them is refused (already_owned), and so is
  // one RevenueCat cannot answer for, since not knowing is not a no.
  //
  // Closing the checkout rejects with the SDK's own error (errorCode CANCELLED), and any
  // other failure once it has opened with PurchaseUnconfirmedError. So does a checkout that
  // has gone from the page without the SDK saying how it ended. Whatever else this
  // rejects with came before the checkout, when nothing can have been charged.
  async function startPurchase({ offeringId, packageId, returnTo, unlessEntitledTo = [] } = {}) {
    let current;
    try {
      current = await session();
    } catch (error) {
      if (error instanceof PurchaseUnavailableError && error.code === "signed_out") {
        const back = returnTo ?? location.pathname + location.search;
        location.assign(`${SIGN_IN}?next=${encodeURIComponent(back)}`);
      }
      throw error;
    }
    const { instance, appUserId, email } = current;
    const offerings = await instance.getOfferings();
    const offering = offeringId ? offerings.all?.[offeringId] : offerings.current;
    const packages = offering?.availablePackages ?? [];
    const rcPackage = packageId ? packages.find((item) => item.identifier === packageId) : packages[0];
    if (!rcPackage) throw new PurchaseUnavailableError("not_offered");
    if (unlessEntitledTo.length) {
      const has = await held(current);
      if (unlessEntitledTo.some((id) => has.includes(id))) throw new PurchaseUnavailableError("already_owned");
    }
    // The last look before money moves: the SDK must still be this student's.
    if (instance.isAnonymous() || instance.getAppUserId() !== appUserId) {
      throw new PurchaseUnavailableError("unavailable");
    }
    // The SDK takes the checkout away in two cases. The student closed it: it reports that
    // in the same breath, before any timer can run. Or they have paid: it reports that after
    // its last request, or never, and still calls it a cancellation if they press Back.
    let paid = false;
    let timer;
    let stopWatching;
    const abandoned = new Promise((_, reject) => {
      stopWatching = watchCheckout(() => {
        timer = setTimeout(() => {
          paid = true;
          timer = setTimeout(() => reject(new Error("The checkout closed and the SDK never answered")), LAST_REQUEST);
        }, 0);
      });
    });
    try {
      return await Promise.race([
        instance.purchase({ rcPackage, ...(email && { customerEmail: email }), skipSuccessPage: true }),
        abandoned,
      ]);
    } catch (error) {
      throw error?.errorCode === CANCELLED && !paid ? error : new PurchaseUnconfirmedError(error);
    } finally {
      stopWatching();
      clearTimeout(timer);
    }
  }

  return { purchases, entitlements, startPurchase };
}

// The SDK draws its checkout in a <div class="rcb-ui-root"> it appends to <body>. To take it
// away it empties that <div> and leaves it there; while the checkout is up it is never empty.
function watchCheckout(gone) {
  const observer = new MutationObserver((changes) => {
    const emptied = changes.some(
      ({ target, removedNodes }) =>
        removedNodes.length > 0 && target.matches(".rcb-ui-root") && !target.hasChildNodes(),
    );
    if (!emptied) return;
    observer.disconnect();
    gone();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

// The page's own: the browser's fetch and address bar, and the SDK loaded only
// once a signed-in student is about to need it.
const billing = createBilling({
  fetch: (...args) => globalThis.fetch(...args),
  loadSdk: () => import(SDK_URL),
  watchCheckout,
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
export const entitlements = billing.entitlements;
export const startPurchase = billing.startPurchase;
