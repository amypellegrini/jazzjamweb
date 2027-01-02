// The Block Chords buy page (src/courses/block-chords/buy.njk): each plan's button opens
// the checkout for that plan (amypellegrini/jazzjamweb#98).
//
// The purchase itself is purchases.mjs: the RevenueCat Web SDK with Paddle as the payment
// provider, always as the signed-in student. This is only the page around it:
//
//   - Signed out, pressing a plan leads to sign-in and back here with ?plan=<id>, and the
//     checkout for that plan then opens by itself.
//   - An account that already has the course is shown that in place of the buttons, when
//     the page opens and again when a plan is pressed. That catches what has reached
//     RevenueCat, not a payment whose entitlement is still on its way.
//   - One purchase at a time. A checkout that fails once it has opened may have been paid
//     for, so the page never says otherwise: it keeps the buttons disabled and looks for
//     the course on the account.
//   - After a completed payment the page says so. Where a buyer should land next is
//     amypellegrini/jazzjamweb#100.
import { COURSE_ENTITLEMENTS, checkoutFor } from "./course-plans.mjs";
import {
  CANCELLED,
  PurchaseUnavailableError,
  PurchaseUnconfirmedError,
  entitlements,
  startPurchase,
} from "./purchases.mjs";

const RESUME = "plan";
// How long to wait before each look for a purchase that could not be confirmed, in seconds.
const RECHECK_AFTER = [0, 5, 15, 30, 60, 120];

const MESSAGES = {
  owned: "You already have this course on the account you are signed in with, so there is nothing more to buy.",
  purchased: "Thank you: your payment is complete, and the course is on your account.",
  unconfirmed:
    "We couldn't confirm your purchase, and your payment may have gone through, so please don't buy again. We are checking whether the course has reached your account, and this page will say when it does. If nothing changes in a few minutes, email support@jazzjam.app and we will sort it out.",
  failed:
    "We couldn't open the checkout, and you have not been charged. Try again in a few minutes, or email support@jazzjam.app for help.",
};

const buttons = [...document.querySelectorAll("[data-buy-plan]")];
const owned = document.querySelector("[data-buy-owned]");
const ownedText = document.querySelector("[data-buy-owned-text]");
const status = document.querySelector("[data-buy-status]");

const hasCourse = (held) => COURSE_ENTITLEMENTS.some((id) => held.includes(id));

// The account has the course: say so, and take the buttons away.
function showOwned(message) {
  ownedText.textContent = MESSAGES[message];
  owned.hidden = false;
  status.hidden = true;
  for (const button of buttons) button.hidden = true;
}

function showStatus(message) {
  status.textContent = MESSAGES[message];
  status.hidden = false;
}

// One purchase at a time: while one is being set up, open or unconfirmed, no plan can start
// another, whether pressed or resumed after signing in.
let busy = false;
function setBusy(value) {
  busy = value;
  for (const button of buttons) button.disabled = value;
}

// The student may have paid: look for the course on the account until it lands. The plan
// buttons are left disabled meanwhile, and afterwards if it never does.
async function awaitCourse() {
  for (const seconds of RECHECK_AFTER) {
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    try {
      if (hasCourse(await entitlements())) return showOwned("purchased");
    } catch {
      // Not an answer: ask again next time.
    }
  }
}

async function buy(planId) {
  const checkout = checkoutFor(planId);
  if (!checkout || busy) return;
  status.hidden = true;
  setBusy(true);
  try {
    await startPurchase({
      ...checkout,
      // Signed out: back to this plan after signing in.
      returnTo: `${location.pathname}?${RESUME}=${encodeURIComponent(planId)}#plans`,
      unlessEntitledTo: COURSE_ENTITLEMENTS,
    });
    showOwned("purchased");
  } catch (error) {
    if (error instanceof PurchaseUnconfirmedError) {
      console.error(error);
      showStatus("unconfirmed");
      return awaitCourse();
    }
    const refusal = error instanceof PurchaseUnavailableError ? error.code : null;
    // signed_out: startPurchase has sent the visitor to sign in, and there is nothing to say.
    if (refusal === "already_owned") showOwned("owned");
    else if (refusal !== "signed_out" && error?.errorCode !== CANCELLED) {
      console.error(error);
      showStatus("failed");
    }
  }
  setBusy(false);
}

for (const button of buttons) button.addEventListener("click", () => buy(button.dataset.buyPlan));

// The plan a visitor pressed before signing in, taken out of the address so that a reload
// or a shared link opens no checkout.
function planToResume() {
  const url = new URL(location.href);
  const planId = url.searchParams.get(RESUME);
  if (planId === null) return null;
  url.searchParams.delete(RESUME);
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  return planId;
}

async function open() {
  const resume = planToResume();
  // The checkout for this plan is about to open by itself, so the buttons wait for it. With
  // no plan to resume they stay live, and what a press started meanwhile is left alone.
  const resuming = checkoutFor(resume) !== null;
  if (resuming) setBusy(true);
  let held = [];
  try {
    held = await entitlements();
  } catch (error) {
    // Signed out, there is no account to open a checkout for: the plans stay as they are.
    // Any other failure leaves the resumed plan to buy(), which asks again and tells the
    // student if there is still no answer.
    if (error instanceof PurchaseUnavailableError && error.code === "signed_out") {
      if (resuming) setBusy(false);
      return;
    }
  }
  if (hasCourse(held)) return showOwned("owned");
  if (resuming) {
    setBusy(false);
    await buy(resume);
  }
}

open();
