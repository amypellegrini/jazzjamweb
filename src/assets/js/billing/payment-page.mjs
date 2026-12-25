// The payment page (src/account/payment.njk), where Paddle's default payment link leads
// (docs/billing-setup.md). Paddle adds ?_ptxn=<transaction id>, and Paddle.js opens the
// checkout for it by itself once initialised, so this only loads and initialises it, and
// says what is happening. It is the only page that loads Paddle.js, and only for a link
// that carries a transaction.

// Paddle asks for its script to be loaded from its CDN, never from a copy.
const PADDLE_JS = "https://cdn.paddle.com/paddle/v2/paddle.js";
const CONFIG_URL = "/billing/payment-config";

const MESSAGES = {
  no_transaction: "There's no payment to open here. To get to your checkout, use the link in the email from Paddle.",
  opening: "Opening Paddle's secure checkout…",
  open: "Paddle's secure checkout is open.",
  closed: "The checkout was closed before it was finished. Reload this page to open it again.",
  completed: "That's all done, thank you. You can close this page.",
  failed: "We couldn't open the checkout. Try the link in your email again in a few minutes.",
};

const box = document.querySelector("[data-payment-status]");
// The message on the page, by its name in MESSAGES.
let shown = null;

function show(name) {
  shown = name;
  box.textContent = MESSAGES[name];
  box.dataset.kind = name === "failed" ? "error" : "notice";
}

function onPaddleEvent({ name }) {
  // Closing the checkout after paying is not giving up on it.
  if (shown === "completed") return;
  if (name === "checkout.loaded") show("open");
  // Nor is closing the box Paddle shows its error in: the error is still the news.
  else if (name === "checkout.closed" && shown !== "failed") show("closed");
  else if (name === "checkout.error") show("failed");
  else if (name === "checkout.completed") show("completed");
}

async function config() {
  const response = await fetch(CONFIG_URL, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`payment config answered ${response.status}`);
  return response.json();
}

function loadPaddle() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PADDLE_JS;
    script.onload = () => resolve(window.Paddle);
    script.onerror = () => reject(new Error("Paddle.js did not load"));
    document.head.append(script);
  });
}

async function open() {
  if (!new URLSearchParams(location.search).get("_ptxn")) return show("no_transaction");
  show("opening");
  try {
    const { token, environment } = await config();
    const Paddle = await loadPaddle();
    // Must come before Initialize; without it Paddle.js talks to live.
    if (environment === "sandbox") Paddle.Environment.set("sandbox");
    Paddle.Initialize({ token, eventCallback: onPaddleEvent });
  } catch (error) {
    console.error(error);
    show("failed");
  }
}

open();
