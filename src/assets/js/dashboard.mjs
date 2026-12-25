// The dashboard (src/courses/block-chords/dashboard.njk): shows each drill as started or not,
// from the signed-in student's standing. A drill is started once any of its keys has been
// practised; its keys then show what the drill itself shows (drills/key-status.mjs).
import { keyStatuses, loadStanding, showKeyStatus } from "./drills/key-status.mjs";

const page = document.querySelector(".dashboard");
const startedDrills = [...page.querySelectorAll(".dashboard-started > li")];
const notStartedDrills = [...page.querySelectorAll(".dashboard-names > li")];

const isStarted = (standing, drill) => Object.keys(standing[drill.dataset.exercise] ?? {}).length > 0;

function showDrills(standing) {
  for (const drill of startedDrills) {
    drill.hidden = !isStarted(standing, drill);
    const statuses = keyStatuses(standing[drill.dataset.exercise]);
    for (const key of drill.querySelectorAll("[data-key]")) {
      const name = key.querySelector(".drills-key-name").textContent;
      showKeyStatus(key, drill.dataset.chord.replace("{key}", name), statuses[key.dataset.key]);
    }
  }
  for (const drill of notStartedDrills) drill.hidden = isStarted(standing, drill);
  const some = startedDrills.some((drill) => !drill.hidden);
  page.querySelector("[data-some-started]").hidden = !some;
  page.querySelector("[data-none-started]").hidden = some;
  page.querySelector("[data-some-not-started]").hidden = notStartedDrills.every((drill) => drill.hidden);
}

async function show() {
  const { who, standing } = await loadStanding();
  if (who === "signed-in") showDrills(standing);
  for (const view of page.querySelectorAll("[data-view]")) view.hidden = view.dataset.view !== who;
}

show();
// Back from a drill with the back button: the browser may restore the page as it was left.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) show();
});
