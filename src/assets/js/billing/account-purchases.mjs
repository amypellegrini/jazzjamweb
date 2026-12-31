// The purchases on the account page (src/account/index.njk, amypellegrini/jazzjamweb#90): fills
// them in from the Worker's GET /api/purchases. The page has a hidden row per plan, with its name;
// this shows the ones the student has and says where each stands. Anything it cannot make sense
// of is a failure to load: a student must never be told they own nothing because of a glitch.
const section = document.querySelector("[data-purchases]");
const rows = [...section.querySelectorAll("[data-entitlement]")];

const day = (date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(date));

const STATUS = {
  active: (endsAt) => (endsAt ? `Renews on ${day(endsAt)}` : "No end date"),
  cancelled: (endsAt) => `Cancelled, ends on ${day(endsAt)}`,
  payment_failed: () => "The last payment failed. The subscription ends unless it goes through",
  // The period is over, and nobody can tell whether the payment is still being tried.
  unpaid: () => "The last payment failed. The subscription has ended, or ends unless it goes through",
  refunded: () => "Refunded",
  refunded_not_cancelled: (endsAt) =>
    `Refunded, but not cancelled. It ${endsAt ? `still renews on ${day(endsAt)}` : "may still renew"}`,
};

async function load() {
  const response = await fetch("/api/purchases", {
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`/api/purchases answered ${response.status}`);
  const { purchases } = await response.json();
  return purchases.map(({ entitlement, status, endsAt }) => {
    const row = rows.find((candidate) => candidate.dataset.entitlement === entitlement);
    if (!row) throw new Error(`no row for ${entitlement}`);
    return { row, text: STATUS[status](endsAt) };
  });
}

function view(name) {
  for (const part of section.querySelectorAll("[data-view]")) part.hidden = part.dataset.view !== name;
}

async function show() {
  view("loading");
  try {
    const purchases = await load();
    for (const row of rows) {
      const purchase = purchases.find((candidate) => candidate.row === row);
      row.hidden = !purchase;
      row.querySelector("[data-purchase-status]").textContent = purchase?.text ?? "";
    }
    view(purchases.length ? "some" : "none");
  } catch (error) {
    console.error(error);
    view("failed");
  }
}

show();
// Back with the back button, from the buy page say: the browser may restore the page as it was left.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) show();
});
