# Billing setup for jazzjam.app: Paddle and RevenueCat Web

Purchases on jazzjam.app (issue #159) go through the RevenueCat Web SDK with Paddle as
the payment provider and merchant of record. This page records how a purchase is tied
to an account, how the site hears about it afterwards, how sandbox and live are kept
apart, and the one-time manual setup, none of which can be done from the repository.

It also records the two products sold this way: the
[Block Chords course](#the-block-chords-course-lifetime) (#97) and the
[all-access subscription](#the-all-access-subscription) (#138), how what a student
bought [gets onto their account](#what-a-student-owns-entitlements-on-the-account) (#89),
and [the buy page](#the-buy-page) that sells them (#98). Left to others: locking the paid
pages (#88, #96) and where a buyer lands after paying (#100). The buy page is the only
page that loads the purchase code.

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
- **Then the student's entitlements are brought up to date**, as the next section says. A
  second line, `entitlements_synced`, gives the account, the `outcome` and what is now
  `held`. If that fails the answer is a 500, so RevenueCat sends the event again.

To watch events arrive: `npx wrangler@4.158.0 tail jazzjamweb`, then make the purchase.

## What a student owns: entitlements on the account

`public.entitlements` in Supabase holds one row per entitlement an account holds
(`20261227120000_entitlements.sql`), copied from RevenueCat by `worker/entitlements.mjs`.

- **One way to write it.** The Worker asks RevenueCat what the customer holds now
  (`GET /v1/subscribers/{app user id}`, with the same public key the browser gets) and
  stores exactly that. An event only says whom to ask about, never what they own, so one
  delivered twice, late or out of order does no harm. This is what
  [RevenueCat recommends](https://www.revenuecat.com/docs/integrations/webhooks). Two
  answers stored in the wrong order are caught by `entitlement_syncs`, which keeps the time
  of the last one: an older answer is dropped (`"outcome":"stale"`).
- **When.** On every webhook event about a jazzjam.app account, and on every sign-in
  (password, Google or an email link), so a webhook that never arrived is made up for the
  next time the student signs in. A sign-in waits at most 3 seconds for this and never fails
  because of it. A student who stays signed in is otherwise re-read only at the end of a
  period paid for, as the next point says.
- **Renewals.** The stored end date is the end of the period paid for, and the renewal is
  charged at that moment, so the date passes a little before the `RENEWAL` event is in. A
  check that finds it passed asks RevenueCat again (3 seconds at most) and stores the
  answer. If RevenueCat has not heard of the renewal either, the subscription is held for
  up to an hour past the end date, unless RevenueCat already shows it cancelled, refunded
  or with a billing issue. If RevenueCat cannot be asked, the check answers `unavailable`.
- **What counts as held.** A lifetime purchase, or a subscription up to the end of the
  period paid for (or of RevenueCat's grace period while a failed payment is retried). Not
  after a refund, nor once RevenueCat says a period that ended was not renewed, even if no
  event said so.
- **Sandbox is kept apart.** Sandbox and production share this database, so each row says
  its `environment`, taken from the purchase itself. The live site reads only `production`
  rows; a Worker with `BILLING_ENVIRONMENT=sandbox` reads only `sandbox` ones. RevenueCat
  names only one purchase per entitlement, [the one that ends
  last](https://www.revenuecat.com/docs/api-v1/customer-info-model), so the Worker also looks
  for the entitlement's other products among the customer's purchases. An account can hold
  the same entitlement in both environments, and neither affects the other.
- **A new product must be listed in the Worker.** `PRODUCTS` in `worker/entitlements.mjs`
  has each entitlement's products, live and sandbox, because RevenueCat's answer does not
  say which products grant what. When one is attached to an entitlement, add its id there,
  and keep the old ones while anyone still holds them. One that is missing works until the
  same account also makes a purchase that ends later.
- **Who can write.** Only the project's secret key. A student can read their own rows and
  change nothing.
- **Asking.** `holdsEntitlement({ env, fetch, access }, "block_chords")` answers
  `{ held, unavailable }` for the account behind `access`, the token `currentUser()`
  returns. It is about that entitlement alone: a page that both the course and the
  subscription open asks about each.
- **RevenueCat makes a customer of every student who signs in**, since asking about an
  unknown id creates one. It is sent the user id and nothing else.

Until `SUPABASE_SECRET_KEY` is set (step 4 of [Manual setup](#manual-setup)), nothing is
stored: webhook events about accounts are answered 500, and each sign-in logs
`entitlements_sign_in_sync_failed` and carries on.

## The payment page: Paddle's default payment link

`https://jazzjam.app/account/payment/` (`src/account/payment.njk`) is where Paddle's
default payment link points. Paddle's "update your payment details" emails open it with
`?_ptxn=<transaction id>`, and Paddle.js, once initialised, opens the checkout for that
transaction by itself
(<https://developer.paddle.com/build/transactions/default-payment-link>).

- **It works signed out**, since people arrive from an email. It is the only page that
  loads Paddle.js, always from Paddle's CDN, and only when the link has a `_ptxn`.
- **The token.** `GET /billing/payment-config` (`worker/billing.mjs`) answers anyone with
  the environment's Paddle **client-side token**, which is public by design: it can open
  checkouts and preview prices, nothing more. `/billing/config`, which names the buyer,
  still needs a sign-in.
- **When it cannot open a checkout** (no `_ptxn`, no token, Paddle.js blocked), it says so
  and gives the support address. Paddle.js sends no event at all when its checkout is
  blocked or down, so after 20 seconds of silence the page says that too, and still
  follows the checkout if it opens later. It is `noindex`, and nothing on the site links to it.

A subscriber manages or cancels their subscription with Paddle, not in RevenueCat's
Customer Portal, which is not used with Paddle.

## The buy page

`https://jazzjam.app/courses/block-chords/buy/` (`src/courses/block-chords/buy.njk`) is
where the course is bought (#98). Each plan on it has a button, and
`src/assets/js/billing/buy-page.mjs` opens the checkout for that plan with
`startPurchase()`.

- **What a plan sells.** The plans (name, price, terms) are shared content, `web.plans`.
  What is behind each plan id is `src/assets/js/billing/course-plans.mjs`:

  | Plan id    | Offering       | Package        | Grants         |
  | ---------- | -------------- | -------------- | -------------- |
  | `lifetime` | `block_chords` | `$rc_lifetime` | `block_chords` |
  | `monthly`  | `all-access`   | `$rc_monthly`  | `all_access`   |

  A plan added to the shared content needs a row there, or a unit test fails.
- **Having the course is holding either entitlement.** The lifetime purchase grants
  `block_chords`; the subscription grants `all_access`, which covers every course, and
  never `block_chords`. Anything that asks "does this account have the course?", the
  paywall (#96) included, must accept either.
- **Signed out**, pressing a plan leads to the sign-in page and back to
  `/courses/block-chords/buy/?plan=<id>#plans`, where the checkout for that plan opens by
  itself. The `plan` is then taken out of the address, so a reload opens nothing, and it
  opens nothing for a visitor who is still signed out. The buttons wait until that checkout
  opens, and only one purchase runs on the page at a time.
- **An account that already has the course is not offered it again.** The page asks
  RevenueCat what the account holds (`entitlements()`) when it opens, and
  `startPurchase({ unlessEntitledTo })` asks again when a plan is pressed, so a page left
  open since before the purchase opens no checkout. The check knows only what has reached
  RevenueCat: a payment made moments ago, whose entitlement has not landed yet, does not
  stop a second one from another tab or after a reload. Either entitlement takes both buttons away: a lifetime owner is
  not offered the subscription, nor a subscriber the lifetime plan. If RevenueCat cannot
  say, no checkout opens. On the live site an entitlement that came from a sandbox purchase
  does not count.
- **A purchase that cannot be confirmed.** The SDK can fail after the card was charged: it
  polls RevenueCat for the outcome of the payment, and gives up on a network error or after
  enough tries, with the same error codes as a checkout that never started. It can also say
  nothing at all: once the payment has succeeded it takes the checkout off the page and asks
  for the customer once more, and if that request fails `purchase()` never settles. So a
  checkout that has gone from the page without an answer within 5 seconds counts as a failure
  too. Closing the checkout is always answered at once, and while a payment is being polled
  the checkout is still there. `tests/revenuecat-sdk.spec.ts` runs the SDK the site ships
  through all of these: read it when an SDK update makes it fail.

  Any failure once the checkout has opened, other than the student closing it, is a
  `PurchaseUnconfirmedError`: the page says the payment may have gone through and asks the
  buyer not to buy again, keeps the buttons disabled, and looks for the course on the
  account for a few minutes. It says "you have not been charged" only of a failure
  from before the checkout. To settle one that support is asked about, look the customer up
  in RevenueCat and Paddle.
- **The checkout is drawn inside the page**, in a `<div>` the SDK appends to `<body>`, with
  no shadow root. A site rule written against a bare element reaches it: the course pages'
  `footer { … }` rule once covered its order summary. Style classes, never bare elements,
  on any page that opens it. The type and headings in `block-chords/base.css` are the
  exception, and leave `.rcb-ui-root` out (`tests/checkout-styles.spec.ts`).
- **After paying**, the buyer is taken to the confirmation page by itself. `startPurchase()`
  asks the SDK to skip its own success page (`skipSuccessPage`), which would otherwise wait
  for them to press Continue. A purchase that could not be confirmed leads there too, once
  the course is found on the account.

## The confirmation page

`https://jazzjam.app/courses/block-chords/buy/confirmation/`
(`src/courses/block-chords/buy-confirmation.njk`, `noindex`) is where a buyer lands (#100). It
confirms the purchase, says how to get to the lessons, and has the course page's own button,
which continues at the first lesson not read (`src/assets/js/course-progress.mjs`).

- **It goes by what the account holds**, asked of RevenueCat with `entitlements()`, and never
  by how the visitor got there. So its address alone claims nothing: signed out it asks for a
  sign-in, and without the course it says the course is not on the account yet. An owner who
  comes back to it sees the confirmation again.
- **It never tells a buyer that they have not paid.** The course can take a moment to appear,
  and RevenueCat can be unreachable: the page says which, asks them not to buy again, and
  keeps looking for a few minutes. A look that is not answered within 10 seconds counts as
  RevenueCat being unreachable.

## Sandbox and live

Paddle's sandbox and live are separate Paddle accounts, and each is connected to
RevenueCat as its own app with its own public API key. Both keys start `pdl_`: nothing
about a key says which one it is. So the Worker goes by which setting a key is in:

| Setting                       | Kind   | What it is                                                        |
| ----------------------------- | ------ | ----------------------------------------------------------------- |
| `BILLING_ENVIRONMENT`         | var    | `production` in `wrangler.jsonc`; `sandbox` only in `.dev.vars`   |
| `REVENUECAT_API_KEY_LIVE`     | secret | Public API key of the RevenueCat app connected to **live** Paddle |
| `REVENUECAT_API_KEY_SANDBOX`  | secret | Public API key of the app connected to **sandbox** Paddle         |
| `REVENUECAT_WEBHOOK_SECRET`   | secret | The webhook's Authorization header value                          |
| `SUPABASE_SECRET_KEY`         | secret | The Supabase project's secret key, which stores entitlements      |
| `PADDLE_CLIENT_TOKEN_LIVE`    | secret | Client-side token (`live_…`) of the **live** Paddle account       |
| `PADDLE_CLIENT_TOKEN_SANDBOX` | secret | Client-side token (`test_…`) of the **sandbox** Paddle account    |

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
- Paddle's client-side tokens do say which environment they are for. Production reads only
  `PADDLE_CLIENT_TOKEN_LIVE` and serves only a `live_` token; sandbox reads only
  `PADDLE_CLIENT_TOKEN_SANDBOX` and serves only a `test_` one. Either is the prefix and
  exactly 27 letters and digits
  (<https://developer.paddle.com/paddlejs/client-side-tokens>). Anything else in either
  setting, a token cut short in a paste, a Paddle API key or a RevenueCat key included, is
  refused and logged the same way.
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
  therefore grants the same `block_chords` as a live one: check the environment, not
  just the entitlement.
- **A purchase must name the offering.** The current offering is still `default`, which
  is what a bare `startPurchase()` buys from. The course is:

  ```js
  await startPurchase({ offeringId: "block_chords", packageId: "$rc_lifetime" });
  ```

- **It never expires.** The entitlement has no end date and no renewal.
- **It is separate from the subscription.** `all_access` is its own entitlement. It
  holds two products, both "Monthly subscription" (#138): sandbox
  `pri_01mapfst0t5kbhgs83gshc9dhr` and live `pri_01mapjmmrdc7cfbqxadj07pb45`. Never
  attach a product to both entitlements: buying it would then grant both.

A browser agent did this setup and later re-read the ids, prices and entitlements in
both dashboards (25-12-2026). The first sandbox purchase (26-12-2026) granted
`block_chords` only, with no end date. That purchase and the owner's own check of the
dashboards are tracked on #97.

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
   suggestion) is not. Sandbox needs no approval. Both accounts use
   `https://jazzjam.app/account/payment/`, [the payment
   page](#the-payment-page-paddles-default-payment-link), because Paddle sends
   subscribers to this link to update their payment details.

   **Switch the live link only once the page is deployed and `PADDLE_CLIENT_TOKEN_LIVE`
   is set** (step 4): open the page on jazzjam.app first. Until then live stays on
   `https://jazzjam.app/courses/block-chords/buy/`, which loads no Paddle.js, so the
   switch must be made before subscriptions sell.

   > **Two keys start `pdl_`.** The Paddle API key (`pdl_sdbx_apikey_…` or
   > `pdl_live_apikey_…`) is a secret: it goes only into RevenueCat's **Set secret**
   > field for the Paddle app, and never into any env var or Worker secret.
   > `REVENUECAT_API_KEY_SANDBOX` and `REVENUECAT_API_KEY_LIVE` take only the
   > RevenueCat **public** API key of that Paddle app.
2. **Create the sandbox test product.** In sandbox Paddle only: one subscription
   product. In RevenueCat, add it to the sandbox app, attach it to a throwaway
   entitlement, and put it in an offering of its own, `sandbox-test`, which
   `startPurchase({ offeringId: "sandbox-test" })` names. An earlier version of this page
   said to mark that offering current. In a RevenueCat project shared with the mobile app
   that is unsafe: the app's paywall shows whichever offering is current. Check that the
   app's own offering is the current one. Never attach the test product to
   `block_chords`. The subscription students will buy is a separate matter: it belongs on
   `all_access` (#138).
3. **Create the webhook.** In RevenueCat, **Integrations → Webhooks**: URL
   `https://jazzjam.app/webhooks/revenuecat`, events for both sandbox and production,
   and an Authorization header value of your own making (a long random string, for
   example the output of `openssl rand -base64 32`).
4. **Set the Worker secrets**, in the Cloudflare dashboard (**Workers & Pages →
   jazzjamweb → Settings → Variables and Secrets**, type *Secret*) or with Wrangler:

   ```sh
   npx wrangler@4.158.0 secret put REVENUECAT_WEBHOOK_SECRET
   npx wrangler@4.158.0 secret put REVENUECAT_API_KEY_LIVE
   npx wrangler@4.158.0 secret put PADDLE_CLIENT_TOKEN_LIVE
   npx wrangler@4.158.0 secret put SUPABASE_SECRET_KEY
   ```

   `REVENUECAT_WEBHOOK_SECRET` is the header value from step 3, exactly.
   `REVENUECAT_API_KEY_LIVE` is the public API key of the **live** Paddle app.
   `PADDLE_CLIENT_TOKEN_LIVE` is a client-side token created in the **live** Paddle
   account (**My account → Settings → Authentication → Client-side tokens**), never an
   API key. `SUPABASE_SECRET_KEY` is a secret key (`sb_secret_…`) of the Supabase project,
   under **Project Settings → API Keys**; make one named for the Worker. It can read and
   change everything in the database, so it goes nowhere but here and `.dev.vars`. Do not
   set `REVENUECAT_API_KEY_SANDBOX` or `PADDLE_CLIENT_TOKEN_SANDBOX` on
   the deployed Worker: they have no use there.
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
   5. Update the ids in that section, and in `PRODUCTS` in `worker/entitlements.mjs`.

## The all-access subscription

One subscription that unlocks everything on jazzjam.app, current and future (#138). Set it
up in sandbox, [check it](#check-the-all-access-subscription), then repeat in live. The
names are the same in both:

| Where      | What        | Name                                                        |
| ---------- | ----------- | ----------------------------------------------------------- |
| Paddle     | Product     | `JazzJam All Access`, one monthly recurring price, no trial |
| RevenueCat | Entitlement | `all_access`, one for sandbox and live together             |
| RevenueCat | Offering    | `all-access`, **not** marked current                        |
| RevenueCat | Package     | `$rc_monthly`, holding the sandbox product and the live one |

1. **Paddle (sandbox).** Create the product and its price. The amount is that of the
   `monthly` plan under `web.plans` in the workbench's `content/shared.json`, the one the
   buy page shows; it is not repeated here.
2. **RevenueCat product.** Import the price into the Paddle app of the same environment. A
   Paddle *price* is what RevenueCat calls a product.
3. **Entitlement.** Create `all_access` in the RevenueCat project the mobile app is in, and
   attach the product. Being in that project is what lets the app's own products be
   attached to it later without recreating it.
4. **Offering.** Create `all-access` with the package `$rc_monthly` and add the product to
   it. Do not mark it current: the current offering is what the mobile app's paywall
   shows. The site asks for this one by name:
   `startPurchase({ offeringId: "all-access" })`.
5. **Client-side token and default payment link.** Sandbox and live are separate Paddle
   accounts, so each needs its own of both ([Manual setup](#manual-setup), steps 1 and 4;
   the sandbox token goes in `.dev.vars`).
6. **Live.** Repeat 1 and 2 in live Paddle and the live RevenueCat app. Attach the live
   product to the **same** `all_access` entitlement and the **same** `$rc_monthly` package:
   do not create a second of either.

**All-access and the lifetime Block Chords unlock are separate entitlements.** The lifetime
one (`block_chords`, #97) unlocks that course only. Never attach the all-access product to
it, nor the lifetime product to `all_access`.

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
   PADDLE_CLIENT_TOKEN_SANDBOX=test_…
   ```

2. `npm run build && npx wrangler@4.158.0 dev`, open <http://localhost:8787> and sign
   in.
3. Open <http://localhost:8787/courses/block-chords/buy/>, press a plan and pay with one
   of the test cards from Paddle's developer documentation. The sandbox test product has
   no button; start it from the browser console:

   ```js
   const { startPurchase } = await import("/assets/js/billing/purchases.mjs");
   await startPurchase({ offeringId: "sandbox-test" });
   ```

   The console also buys the Block Chords course, by its offering and package, and keeps
   the result for the [check below](#the-block-chords-course):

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

### Check the all-access subscription

Issue #138's manual verification, in sandbox, and the payment page with it:

1. See `JazzJam All Access` in sandbox Paddle, and in RevenueCat its imported product
   attached to `all_access` and to no other entitlement. The lifetime entitlement,
   `block_chords`, is beside it, without the all-access product.
2. As a sandbox test student (a jazzjam.app account that has bought nothing), signed in
   locally as above, run `await startPurchase({ offeringId: "all-access" })` and pay with
   a Paddle test card.
3. In RevenueCat (sandbox data on), find the customer by their Supabase user id:
   `all_access` is active, and `block_chords` is not.
4. Open a real update-payment-details link on the payment page. Only Paddle's API gives one
   with a `_ptxn`
   ([reference](https://developer.paddle.com/api-reference/subscriptions/get-subscription-update-payment-method-transaction)):
   the subscription's own `update_payment_method` management link opens Paddle's customer
   portal instead. All of this is in **sandbox** Paddle, never live:

   1. Check that **Checkout → Checkout settings → Default payment link** is
      `https://jazzjam.app/account/payment/`: Paddle builds the link from it.
   2. Copy the id (`sub_…`) of the subscription bought in step 2. It must be active.
   3. Under **My account → Settings → Authentication → API keys**, create a temporary API
      key with one permission, write on transactions (`transaction.write`), and the
      shortest expiry offered. It is a secret: never put it in `.dev.vars`, the Worker, an
      issue or a chat.
   4. In Git Bash or any other Bash shell, paste the key when `read` waits for it (nothing
      is shown), press Enter, then run the rest with the subscription's id:

      ```sh
      read -rs PADDLE_KEY
      ```

      ```sh
      curl -s -H "Authorization: Bearer $PADDLE_KEY" \
        https://sandbox-api.paddle.com/subscriptions/sub_…/update-payment-method-transaction |
        node -p 'const r = JSON.parse(fs.readFileSync(0)); r.data?.checkout?.url ?? r.error'
      unset PADDLE_KEY
      ```

      Paddle creates a zero-value transaction and this prints its `data.checkout.url`,
      `https://jazzjam.app/account/payment/?_ptxn=…`, or Paddle's error.
   5. **Revoke the API key** in the same place, whether or not that worked.
   6. The link opens jazzjam.app, which only has the live token, so change its
      `https://jazzjam.app` to `http://localhost:8787` and keep the `?_ptxn=…`. With the
      local Worker running, open it in a private window, so signed out: the checkout opens,
      and the page behind it says so. Finish it with a test card and the page says "That's
      all done".
5. In live, before switching the default payment link, open
   <https://jazzjam.app/billing/payment-config>: `environment` is `production` and `token`
   is `live_` followed by 27 letters and digits. `misconfigured` means the secret holds
   something else: paste the token again. <https://jazzjam.app/account/payment/> says there is no payment to open.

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
4. In `wrangler tail jazzjamweb`, expect a `NON_RENEWING_PURCHASE` line, not the
   `INITIAL_PURCHASE` a new subscription sends. This is from
   [RevenueCat's event types](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields),
   whose store tables do not list Paddle; it has not been observed here yet, so correct
   this step if the log says otherwise. The entitlement sync does not depend on it: it
   treats every event type alike.

### Entitlements on the account

Issue #89's manual verification. The tables reach Supabase only with the deploy, and a
migration is never applied by hand, so against the real project all of it comes **after the
merge**.

1. In the **Deploy** run, see the `migrate` job apply `20261227120000_entitlements.sql`, and
   `entitlements` in Supabase's **Table Editor**. Set `SUPABASE_SECRET_KEY` on the Worker.
2. Add `SUPABASE_SECRET_KEY` to `.dev.vars` and run the site locally in sandbox
   ([above](#sandbox-purchases-locally)), signed in as a test student who has bought nothing.
   Buy the course. The webhook goes to jazzjam.app: `wrangler tail jazzjamweb` shows
   `entitlements_synced` with `"environment":"sandbox"`, and the table a `block_chords` row,
   `sandbox`, for the student's id. If `held` is empty, the live key is not shown sandbox
   purchases: sign out and in on the local site, which asks with the sandbox key, and note it
   here.
3. Buy `all-access` too: a second row, `all_access`, with an `expires_at`.
4. Refund each from sandbox Paddle: its row goes, and the other stays. This has not been seen
   with a real refund yet; if a row stays, look at what RevenueCat lists for the customer.
5. Turn the webhook off in RevenueCat, buy again, and see no row. Sign out and in on the
   local site: the row appears. Turn the webhook back on.
6. On jazzjam.app, signed in as the same student, the sandbox rows count for nothing: there
   is no `production` row.
