# Billing setup for jazzjam.app: Paddle and RevenueCat Web

Purchases on jazzjam.app (issue #159) go through the RevenueCat Web SDK with Paddle as
the payment provider and merchant of record. This page records how a purchase is tied
to an account, how the site hears about it afterwards, how sandbox and live are kept
apart, and the one-time manual setup, none of which can be done from the repository.

It also records the first product sold this way, the
[Block Chords course](#the-block-chords-course-lifetime) (#97). Left to others: the
subscription and its all-access entitlement (#138), storing what a student owns on
their account (#89), and anything a student sees (#98, #99). No page loads the
purchase code yet.

## Decision: the RevenueCat app user id is the Supabase user id

A RevenueCat purchase belongs to an *app user id*. On jazzjam.app that id is the
signed-in student's Supabase user id (the `id` of their Supabase Auth user, a UUID),
and nothing else.

- **The Worker names the buyer, not the browser.** `GET /billing/config`
  (`worker/billing.mjs`) reads the student from their session cookies and answers with
  the RevenueCat public key and `appUserId`. The purchase code
  (`src/assets/js/billing/purchases.mjs`) configures the SDK with exactly that. The
  browser has no other source for the id, because `/auth/session` only gives the email.
- **The id, not the email.** The id never changes; an email can. It is also the key the
  entitlement sync (#89) writes against, and the id the app and the MCP server will see
  for the same person once they sign in with the same Supabase project
  (amypellegrini/musicpracticepro#824), so one purchase can follow the student across
  all three without a mapping table.
- **Never anonymous.** RevenueCat makes up an `$RCAnonymousID:…` when it is configured
  without an id, and a purchase under one has no account to land on. The site never
  does that: signed out, the Worker answers 401, the SDK is not even fetched, and
  `startPurchase()` sends the visitor to sign in and back. The module also refuses an
  SDK that reports itself anonymous or as anyone else.
- **Checked again before every purchase.** A page can outlive the session it was
  opened in: one student signs out and another signs in from a second tab. So
  `startPurchase()` asks the Worker who is signed in each time, reconfigures the SDK
  when the answer has changed, and only opens a checkout as the student the Worker
  just named.
- **No Paddle custom data.** The SDK starts the Paddle checkout through RevenueCat,
  which already knows the app user id, so the site passes nothing extra to Paddle.

What this cannot stop: the RevenueCat key is public by nature, so someone determined
can configure the SDK by hand with an id of their choosing. They can only pay for an
account, never take from one, and the webhook flags any event under an anonymous id
(`"anonymous": true`, logged as a warning).

## How the site hears about purchases: the webhook

RevenueCat posts every purchase, renewal, cancellation, refund and expiry to
`POST https://jazzjam.app/webhooks/revenuecat` (`worker/revenuecat-webhook.mjs`).

- **Verification.** RevenueCat sends the *Authorization header value* set on the
  webhook in its dashboard with every request. The Worker holds the same value as the
  `REVENUECAT_WEBHOOK_SECRET` secret and compares the two in constant time before
  reading the body. No match is a 401; no secret configured is a 503 for everyone, so
  an unconfigured Worker accepts nothing.
- **Answer.** A verified event gets a 200. RevenueCat sends an event again, up to five
  times over about 80 minutes, on any other answer.
- **Log.** Each event is logged as one JSON line: `message` (`revenuecat_webhook`),
  `type`, `appUserId`, `environment`, `id`, `productId`, `cancelReason`, `anonymous`.
  A refund is a `CANCELLATION` whose `cancelReason` is `CUSTOMER_SUPPORT`. Event types
  the Worker has never heard of are logged and acknowledged like any other.
- **Nothing is stored.** That is #89. It plugs in as `onBillingEvent` in
  `worker/index.mjs`, in place of the logging default, and must: handle each event `id`
  once (RevenueCat can deliver twice); never let an event whose `environment` is
  `SANDBOX` unlock anything on the live site (sandbox events reach this same
  endpoint); and match the student on `appUserId`, which is the Supabase user id.

To watch events arrive: `npx wrangler@4.158.0 tail jazzjamweb`, then make the purchase.

## Sandbox and live

Paddle's sandbox and live are separate Paddle accounts, and each is connected to
RevenueCat as its own app with its own public API key. Both keys start `pdl_`: nothing
about a key says which one it is. So the Worker goes by which setting a key is in:

| Setting                      | Kind   | What it is                                                        |
| ---------------------------- | ------ | ----------------------------------------------------------------- |
| `BILLING_ENVIRONMENT`        | var    | `production` in `wrangler.jsonc`; `sandbox` only in `.dev.vars`   |
| `REVENUECAT_API_KEY_LIVE`    | secret | Public API key of the RevenueCat app connected to **live** Paddle |
| `REVENUECAT_API_KEY_SANDBOX` | secret | Public API key of the app connected to **sandbox** Paddle         |
| `REVENUECAT_WEBHOOK_SECRET`  | secret | The webhook's Authorization header value                          |

- The deployed Worker is production. It reads `REVENUECAT_API_KEY_LIVE` and never
  `REVENUECAT_API_KEY_SANDBOX`, so a sandbox key cannot be served by jazzjam.app even
  if one is set there. Anything other than exactly `sandbox` in `BILLING_ENVIRONMENT`
  counts as production.
- Production also refuses a live setting that holds the same key as the sandbox
  setting, or a key RevenueCat marks as test-only (`rcb_sb_`, `strp_sb_`, `test_`).
  Either environment refuses a key that looks like a Paddle API key (`_apikey_`) or a
  RevenueCat secret key (`sk_`), so neither can be handed to a browser.
  It answers 503 `misconfigured` and logs which setting is at fault, never the key.
- The sandbox environment is the mirror image: it reads only the sandbox setting.
- **What no test can catch:** the sandbox `pdl_` key pasted into
  `REVENUECAT_API_KEY_LIVE` while the sandbox setting is empty. That is the "check
  production uses the live keys" step below.

The sandbox test product (a subscription, so renewals can be exercised) exists only in
sandbox Paddle and the sandbox RevenueCat app. It is never created in live.

## The Block Chords course (lifetime)

One payment unlocks the Block Chords course for good (#97). It covers this course only,
never later ones. The product exists in both Paddle accounts, as "Block Chords course
(lifetime)":

|                | Sandbox                          | Live                             |
| -------------- | -------------------------------- | -------------------------------- |
| Paddle product | `pro_01mapgcngkkb01by5csa7j4anf` | `pro_01mapjcfkcsr5fve8vm5914gwp` |
| Paddle price   | `pri_01mapge5vd8pvm93nz55mc3pbf` | `pri_01mapjdfbhmw8htjkpx5pptttq` |

- **The price** is one-time, with no trial, a quantity of exactly 1 and no country
  overrides. Tax is added at checkout; the tax category is SaaS. The amount is the
  Lifetime plan's in the workbench's `content/shared.json`, and is not repeated here.
- **RevenueCat's product identifier is the Paddle price id** (`pri_…`), not the product
  id.
- **Entitlement `block_chords`** holds the sandbox and live products and nothing else.
- **Offering `block_chords`** has one package, `$rc_lifetime`, with both products.
- **Sandbox and live share the entitlement and the offering.** A sandbox purchase
  therefore grants the same `block_chords` as a live one, and only the environment
  tells them apart.
- **A purchase must name the offering.** The current offering is still `default`, which
  is what a bare `startPurchase()` buys from. The course is:

  ```js
  await startPurchase({ offeringId: "block_chords", packageId: "$rc_lifetime" });
  ```

- **It never expires.** The entitlement has no end date and no renewal.
- **It is separate from the subscription.** `all_access` is its own entitlement, which so
  far holds only the sandbox monthly subscription. Never attach a product to both:
  buying it would then grant both.

No purchase of it has been made yet, in sandbox or live.

## Manual setup

In order. None of it is in the repository.

1. **Connect Paddle to RevenueCat, twice.** In the RevenueCat project, add a Paddle
   Billing app for the sandbox Paddle account and another for the live one, following
   <https://www.revenuecat.com/docs/web/integrations/paddle>. Each needs a Paddle API
   key that does not expire. Paddle must approve jazzjam.app as a domain for live;
   sandbox needs no approval. Turn off Paddle's abandoned-cart emails (**Checkout →
   Checkout settings → Recovery → Checkout recovery**): their recovery link cannot
   reopen a checkout RevenueCat started.

   **Set a default payment link in each Paddle account** (**Checkout → Checkout
   settings → Default payment link**). Paddle creates no transaction without one, so
   no checkout works until it is set. RevenueCat's own checkouts ignore its value.
   In live its domain must be approved: jazzjam.app is, `pay.rev.cat` (RevenueCat's
   suggestion) is not, so live uses `https://jazzjam.app/courses/block-chords/buy/`.
   Sandbox needs no approval. Paddle also sends subscribers to this link to update
   their payment details, and expects the page to load Paddle.js, which no
   jazzjam.app page does yet. That must be settled before subscriptions sell (#138).

   > **Two keys start `pdl_`.** The Paddle API key (`pdl_sdbx_apikey_…` or
   > `pdl_live_apikey_…`) is a secret: it goes only into RevenueCat's **Set secret**
   > field for the Paddle app, and never into any env var or Worker secret.
   > `REVENUECAT_API_KEY_SANDBOX` and `REVENUECAT_API_KEY_LIVE` take only the
   > RevenueCat **public** API key of that Paddle app.
2. **Create the sandbox test product.** In sandbox Paddle only: one subscription
   product. In RevenueCat, add it to the sandbox app, attach it to a throwaway
   entitlement, and put it in an offering marked current, so `startPurchase()` finds
   it.
3. **Create the webhook.** In RevenueCat, **Integrations → Webhooks**: URL
   `https://jazzjam.app/webhooks/revenuecat`, events for both sandbox and production,
   and an Authorization header value of your own making (a long random string, for
   example the output of `openssl rand -base64 32`).
4. **Set the Worker secrets**, in the Cloudflare dashboard (**Workers & Pages →
   jazzjamweb → Settings → Variables and Secrets**, type *Secret*) or with Wrangler:

   ```sh
   npx wrangler@4.158.0 secret put REVENUECAT_WEBHOOK_SECRET
   npx wrangler@4.158.0 secret put REVENUECAT_API_KEY_LIVE
   ```

   `REVENUECAT_WEBHOOK_SECRET` is the header value from step 3, exactly.
   `REVENUECAT_API_KEY_LIVE` is the public API key of the **live** Paddle app. Do not
   set `REVENUECAT_API_KEY_SANDBOX` on the deployed Worker: it has no use there.
5. **Send a test event** from the webhook's page in RevenueCat and see it logged
   (`wrangler tail`) with `"type":"TEST"`.
6. **Create the Block Chords course product.** Already done; these are the steps to
   recreate it, with the values from [its section](#the-block-chords-course-lifetime).
   1. In Paddle, sandbox then live: create the product, then its one-time price. Paddle
      requires an internal description on the price; customers do not see it.
   2. In RevenueCat, import each product into the app for its Paddle account.
   3. Create the entitlement `block_chords` and attach both products to it. Attach
      neither to any other entitlement.
   4. Create the offering `block_chords` with one package, `$rc_lifetime`, holding both
      products. Leave `default` as the current offering.
   5. Update the ids in that section.

## Sandbox purchases, locally

jazzjam.app never serves the sandbox key, so sandbox purchases are made against the
Worker running locally, signed in to the real Supabase project. The purchase is then
recorded in RevenueCat under your real Supabase user id, and RevenueCat's webhook
still goes to jazzjam.app, where the event is logged with `"environment":"SANDBOX"`.

1. Add to `.dev.vars` (gitignored; see [supabase-setup.md](supabase-setup.md) for the
   Supabase values):

   ```sh
   BILLING_ENVIRONMENT=sandbox
   REVENUECAT_API_KEY_SANDBOX=pdl_…
   ```

2. `npm run build && npx wrangler@4.158.0 dev`, open <http://localhost:8787> and sign
   in.
3. There is no buy button yet (#98). Start the purchase from the browser console:

   ```js
   const { startPurchase } = await import("/assets/js/billing/purchases.mjs");
   await startPurchase();
   ```

   and pay with one of the test cards from Paddle's developer documentation. That buys
   from the current offering. For the Block Chords course, name it, and keep the result
   for the [check below](#the-block-chords-course):

   ```js
   const { startPurchase } = await import("/assets/js/billing/purchases.mjs");
   const result = await startPurchase({ offeringId: "block_chords", packageId: "$rc_lifetime" });
   ```

## Check it works

The manual verification of #159:

1. Signed in locally as above, make a sandbox purchase with a Paddle test card.
2. In RevenueCat (sandbox data on), find the customer whose id is your Supabase user id
   (Supabase dashboard → **Authentication → Users**), and see the purchase on it. In
   `wrangler tail jazzjamweb`, see the `INITIAL_PURCHASE` line with the same
   `appUserId`.
3. Refund the purchase from sandbox Paddle and see a `CANCELLATION` line with
   `"cancelReason":"CUSTOMER_SUPPORT"`. For a renewal, wait for the sandbox
   subscription to renew and see a `RENEWAL` line. Paddle's simulated webhooks do not
   count: RevenueCat ignores them.
4. Signed out, run the console snippet: you are sent to the sign-in page and no
   checkout opens.
5. Signed in on <https://jazzjam.app>, open
   <https://jazzjam.app/billing/config>: `environment` is `production`, and `apiKey`
   is the public key of the RevenueCat app connected to **live** Paddle, compared
   against the RevenueCat dashboard.

### The Block Chords course

1. In both dashboards, sandbox then live, see the product, and in RevenueCat that
   `block_chords` holds the two products and `all_access` holds neither.
2. Make the sandbox purchase of the course as above, then in the same console:

   ```js
   const { block_chords, all_access } = result.customerInfo.entitlements.active;
   console.log(block_chords.expirationDate, all_access);
   ```

   `expirationDate` is `null`: no expiry. `all_access` is `undefined`, unless this
   student also bought the subscription. Ignore `willRenew`: the SDK documents it as
   always true for lifetime access.
3. In RevenueCat (sandbox data on), see `block_chords` on the customer with no expiry
   date.
