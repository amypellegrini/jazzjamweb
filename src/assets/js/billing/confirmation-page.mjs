// The page a buyer lands on after paying for the Block Chords course
// (src/courses/block-chords/buy-confirmation.njk, amypellegrini/jazzjamweb#100).
//
// It confirms the purchase only once RevenueCat says the signed-in account has the course,
// however the visitor got here: the address alone proves nothing. The reverse holds too. The
// course can be a moment behind the payment, and a check can fail, so anything short of an
// answer never says that nothing was bought: the page says what it knows and looks again.
//
// The button into the course is course-progress.mjs, as on the course page.
import { COURSE_ENTITLEMENTS } from "./course-plans.mjs";
import { PurchaseUnavailableError, entitlements } from "./purchases.mjs";

// How long to wait before each look at the account, in seconds.
const LOOK_AFTER = [0, 2, 5, 15, 30, 60, 120];
// How long each look may take, in milliseconds. One that takes longer counts as no answer.
const LOOK_LIMIT = 10_000;

const views = [...document.querySelectorAll("[data-view]")];
function show(name) {
  for (const view of views) view.hidden = view.dataset.view !== name;
}

// "confirmed", "missing", "signed-out", or "unknown" when there is no answer.
async function look() {
  try {
    const held = await entitlements({ within: LOOK_LIMIT });
    return COURSE_ENTITLEMENTS.some((id) => held.includes(id)) ? "confirmed" : "missing";
  } catch (error) {
    if (error instanceof PurchaseUnavailableError && error.code === "signed_out") return "signed-out";
    console.error(error);
    return "unknown";
  }
}

async function open() {
  const opened = Date.now();
  for (const [index, seconds] of LOOK_AFTER.entries()) {
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    const found = await look();
    const settled = found === "confirmed" || found === "signed-out";
    // The first look is often just too early, so on its own it is no reason to worry a buyer,
    // unless they have been kept waiting for it.
    const waited = Date.now() - opened >= LOOK_LIMIT;
    if (settled || index > 0 || waited) show(found);
    if (settled) return;
  }
}

// Brought back as it was left, the page may be about an account that has signed out since.
addEventListener("pageshow", (event) => event.persisted && location.reload());

open();
