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
//   - One purchase at a time. A checkout that fails once it has opened, or goes without the
//     SDK saying how it ended, may have been paid for, so the page never says otherwise: it keeps the buttons disabled and looks for
//     the course on the account.
//   - After a completed payment the buyer is taken to the confirmation page
//     (confirmation-page.mjs, amypellegrini/jazzjamweb#100), with nothing to press.
import { COURSE_ENTITLEMENTS, checkoutFor } from "./course-plans.mjs";
import {
  CANCELLED,
  PurchaseUnavailableError,
  PurchaseUnconfirmedError,
  entitlements,
  startPurchase,
} from "./purchases.mjs";

const CONFIRMATION = "/courses/block-chords/buy/confirmation/";
const RESUME = "plan";
// How long to wait before each look for a purchase that could not be confirmed, in seconds.
const RECHECK_AFTER = [0, 5, 15, 30, 60, 120];
// How long each of those looks may take, in milliseconds.
const LOOK_LIMIT = 10_000;

const MESSAGES = {
  unconfirmed:
    "We couldn't confirm your purchase, and your payment may have gone through, so please don't buy again. We are checking whether the course has reached your account, and will take you to your confirmation when it has. If nothing changes in a few minutes, email support@jazzjam.app and we will sort it out.",
  failed:
    "We couldn't open the checkout, and you have not been charged. Try again in a few minutes, or email support@jazzjam.app for help.",
};

const buttons = [...document.querySelectorAll("[data-buy-plan]")];
const owned = document.querySelector("[data-buy-owned]");
const status = document.querySelector("[data-buy-status]");

const hasCourse = (held) => COURSE_ENTITLEMENTS.some((id) => held.includes(id));

// The account has the course: say so, and take the buttons away.
function showOwned() {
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

// The course is paid for. The confirmation page takes this one's place in the history, so that
// Back does not lead to a purchase that is over. The buttons stay disabled until it opens.
let leaving = false;
function confirmPurchase() {
  leaving = true;
  location.replace(CONFIRMATION);
}

// The SDK adds a history entry of its own for the checkout, so Back can still reach this page,
// and the browser may bring it back as it was left, with its buttons disabled: start afresh.
addEventListener("pageshow", (event) => event.persisted && leaving && location.reload());

// The student may have paid: look for the course on the account until it lands. The plan
// buttons are left disabled meanwhile, and afterwards if it never does.
async function awaitCourse() {
  for (const seconds of RECHECK_AFTER) {
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    try {
      if (hasCourse(await entitlements({ within: LOOK_LIMIT }))) return confirmPurchase();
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
    return confirmPurchase();
  } catch (error) {
    if (error instanceof PurchaseUnconfirmedError) {
      console.error(error);
      showStatus("unconfirmed");
      return awaitCourse();
    }
    const refusal = error instanceof PurchaseUnavailableError ? error.code : null;
    // signed_out: startPurchase has sent the visitor to sign in, and there is nothing to say.
    if (refusal === "already_owned") showOwned();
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
  if (hasCourse(held)) return showOwned();
  if (resuming) {
    setBusy(false);
    await buy(resume);
  }
}

open();
