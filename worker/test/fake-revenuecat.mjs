// An in-memory stand-in for the one RevenueCat REST call the Worker makes, GET
// /v1/subscribers/{app user id}, in the shape of RevenueCat's Customer Info
// (https://www.revenuecat.com/docs/api-v1/customer-info-model). buy, refund and expire change
// what it answers, as a purchase, a refund or a lapse does at RevenueCat.
export const REVENUECAT_ORIGIN = "https://api.revenuecat.com";
export const FAKE_REVENUECAT_KEY = "pdl_FakePublicKey";

// The real products (docs/billing-setup.md): each entitlement has one in live Paddle and one in
// sandbox Paddle.
export const COURSE = {
  entitlement: "block_chords",
  product: "pri_01mapjdfbhmw8htjkpx5pptttq",
  sandboxProduct: "pri_01mapge5vd8pvm93nz55mc3pbf",
};
export const SUBSCRIPTION = {
  entitlement: "all_access",
  product: "pri_01mapjmmrdc7cfbqxadj07pb45",
  sandboxProduct: "pri_01mapfst0t5kbhgs83gshc9dhr",
};

const DAY = 24 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

export function createFakeRevenueCat() {
  const customers = new Map(); // app user id -> subscriber
  const calls = [];
  const fake = {
    calls,
    respond: null, // (request) => Response, in place of the customer
    now: null, // the time it says it is; the real one when null

    customer(id) {
      if (!customers.has(id)) customers.set(id, { entitlements: {}, subscriptions: {}, non_subscriptions: {} });
      return customers.get(id);
    },

    // A subscription when it has days to run, a one-time purchase when it has none. An entitlement
    // names only one purchase, the one with the furthest-out end date.
    buy(id, { entitlement, product: live, sandboxProduct }, { days = null, sandbox = false } = {}) {
      const product = sandbox ? sandboxProduct : live;
      const purchase_date = iso(Date.now() - DAY);
      const expires_date = days === null ? null : iso(Date.now() + days * DAY);
      const subscriber = fake.customer(id);
      const named = subscriber.entitlements[entitlement];
      const ends = (date) => (date === null ? Infinity : Date.parse(date));
      if (!named || named.product_identifier === product || ends(named.expires_date) <= ends(expires_date)) {
        subscriber.entitlements[entitlement] = {
          expires_date,
          grace_period_expires_date: null,
          product_identifier: product,
          purchase_date,
        };
      }
      if (days === null) {
        subscriber.non_subscriptions[product] = [{ id: "txn", is_sandbox: sandbox, purchase_date, store: "paddle" }];
      } else {
        subscriber.subscriptions[product] = {
          billing_issues_detected_at: null,
          expires_date,
          grace_period_expires_date: null,
          is_sandbox: sandbox,
          purchase_date,
          refunded_at: null,
          store: "paddle",
          unsubscribe_detected_at: null,
        };
      }
    },

    // The one-time purchase and its entitlement are gone after a refund.
    refundOneTime(id, { entitlement, product }) {
      delete fake.customer(id).entitlements[entitlement];
      delete fake.customer(id).non_subscriptions[product];
    },

    async fetch(input, init) {
      const request = new Request(input, init);
      calls.push(request);
      if (fake.respond) return fake.respond(request);
      if (request.headers.get("authorization") !== `Bearer ${FAKE_REVENUECAT_KEY}`) {
        return Response.json({ code: 7225, message: "Invalid API Key." }, { status: 401 });
      }
      const id = decodeURIComponent(new URL(request.url).pathname.replace("/v1/subscribers/", ""));
      const known = customers.has(id);
      const now = fake.now ?? Date.now();
      return Response.json(
        { request_date: iso(now), request_date_ms: now, subscriber: fake.customer(id) },
        { status: known ? 200 : 201 },
      );
    },
  };
  return fake;
}
