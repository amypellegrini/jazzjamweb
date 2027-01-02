// What each plan on the Block Chords buy page sells, and what holding the course means.
//
// The plans themselves (name, price, terms) are shared content: `web.plans` in the
// generated src/_data/shared.json. What is behind each one is set up in RevenueCat and
// Paddle and recorded in docs/billing-setup.md; this file is where the two meet, by plan
// id. unit/billing/course-plans.test.mjs fails when a plan has nothing to sell.

// Offering and package, as startPurchase() takes them (purchases.mjs).
export const PLAN_CHECKOUT = {
  // One payment, the course for good: grants the `block_chords` entitlement.
  lifetime: { offeringId: "block_chords", packageId: "$rc_lifetime" },
  // The all-access subscription: grants `all_access`, which covers every course.
  monthly: { offeringId: "all-access", packageId: "$rc_monthly" },
};

// An account has the course when it holds either: the course's own entitlement, from the
// lifetime purchase, or all-access, from the subscription. The two are separate in
// RevenueCat on purpose, and no product grants both.
export const COURSE_ENTITLEMENTS = ["block_chords", "all_access"];

// The checkout for a plan id, or null when the page does not sell it. The id can come from
// the address bar, so only the plans named above count, never an inherited property.
export function checkoutFor(planId) {
  return typeof planId === "string" && Object.hasOwn(PLAN_CHECKOUT, planId) ? PLAN_CHECKOUT[planId] : null;
}
