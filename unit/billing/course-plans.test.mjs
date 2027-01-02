import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COURSE_ENTITLEMENTS, PLAN_CHECKOUT, checkoutFor } from "../../src/assets/js/billing/course-plans.mjs";

const shared = JSON.parse(readFileSync(new URL("../../src/_data/shared.json", import.meta.url), "utf8"));

// The plans come from the workbench's shared content; what each one sells is set up in
// RevenueCat and recorded in docs/billing-setup.md. A plan added to the shared content with
// nothing to sell behind it would be a button that cannot buy.
test("every plan the buy page shows has something to sell", () => {
  assert.deepEqual(
    shared.web.plans.map((plan) => plan.id).sort(),
    Object.keys(PLAN_CHECKOUT).sort(),
  );
});

test("the Lifetime plan sells the course's own lifetime package", () => {
  assert.deepEqual(checkoutFor("lifetime"), { offeringId: "block_chords", packageId: "$rc_lifetime" });
});

test("the Monthly plan sells the all-access subscription", () => {
  assert.deepEqual(checkoutFor("monthly"), { offeringId: "all-access", packageId: "$rc_monthly" });
});

// The lifetime purchase grants block_chords, the subscription all_access; either one is
// the course.
test("the course is held through its own entitlement or through all-access", () => {
  assert.deepEqual(COURSE_ENTITLEMENTS, ["block_chords", "all_access"]);
});

test("a plan that is not sold has no checkout, whatever it is called", () => {
  for (const id of ["annual", "", undefined, null, "constructor", "toString", "__proto__"]) {
    assert.equal(checkoutFor(id), null);
  }
});
