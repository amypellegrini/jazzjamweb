// Where the student is in the course (amypellegrini/jazzjamweb#140). A lesson is "not started" or
// "read". It becomes read when the student uses the link to the next lesson, and the last lesson,
// which has no next one, when it opens. The outline's stops show it, and the course page's button
// continues at the first lesson not yet read.
//
// It is kept in the signed-in student's account, through the lesson-read API (worker/practice.mjs).
// That answers 401 to anyone signed out, 503 in an outage and 404 where no Worker runs: the page
// then stays as it was served, with the original button, and every link works as a plain link.

const API = "/api/lesson-reads";
// The lesson just left, handed to the next page: its record may still be on its way when that page
// asks what has been read, or may have been lost. Kept only for the moment the move takes.
const LEFT = "jazzjam:block-chords:just-left";
const LEFT_FOR_MS = 60_000;

const stations = [...document.querySelectorAll(".track-station")];
const idOf = (station) => `block-chords/${station.dataset.lesson}`;
const here = stations.find((station) => station.classList.contains("is-current"));
const button = document.querySelector("a.course-start");
const original = button && { href: button.getAttribute("href"), label: button.textContent };

let read = new Set();
let signedOut = false;

function render() {
  for (const station of stations) {
    const isRead = read.has(idOf(station));
    station.classList.toggle("is-completed", isRead);
    const stop = station.querySelector(".track-stop");
    if (isRead) {
      stop.setAttribute("role", "img");
      stop.setAttribute("aria-label", "Read");
    } else {
      stop.removeAttribute("role");
      stop.removeAttribute("aria-label");
    }
  }
  for (const part of document.querySelectorAll(".course-part:not(.is-coming-soon)")) {
    const own = [...part.querySelectorAll(".track-station")];
    part.classList.toggle("is-completed", own.length > 0 && own.every((station) => read.has(idOf(station))));
  }
  if (!button) return;
  // Nothing read, or everything: there is nowhere to continue from, so the button starts the course.
  const unread = stations.find((station) => !read.has(idOf(station)));
  const going = unread && stations.some((station) => read.has(idOf(station)));
  button.href = going ? unread.querySelector("a").getAttribute("href") : original.href;
  button.textContent = going ? "Continue where you left off" : original.label;
}

// The lessons read, or null when that cannot be known.
async function fetchRead() {
  try {
    const response = await fetch(API, { headers: { accept: "application/json" } });
    signedOut = response.status === 401;
    // Read whatever the answer: an unread body keeps the request open.
    const body = await response.json();
    return response.ok && Array.isArray(body?.lessons) ? new Set(body.lessons) : null;
  } catch {
    return null;
  }
}

// Whether the lesson was stored. keepalive lets the request outlive the page being left.
async function record(lessonId) {
  try {
    const response = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lessonId }),
      keepalive: true,
    });
    await response.text(); // an unread body keeps the request open
    return response.ok;
  } catch {
    return false;
  }
}

// Storage may be blocked (private windows, blocked site data): the first record is then the only one.
function leave(lessonId) {
  try {
    sessionStorage.setItem(LEFT, JSON.stringify({ lessonId, at: Date.now() }));
  } catch {}
}

function takeLeft() {
  try {
    const left = JSON.parse(sessionStorage.getItem(LEFT));
    sessionStorage.removeItem(LEFT);
    return left && Date.now() - left.at < LEFT_FOR_MS ? left.lessonId : null;
  } catch {
    return null;
  }
}

async function refresh() {
  const left = takeLeft();
  const opened = here && here === stations.at(-1) ? idOf(here) : null;
  const [answer, openedStored] = await Promise.all([fetchRead(), opened && record(opened)]);
  read = answer ?? new Set();
  if (answer) {
    if (openedStored) read.add(opened);
    if (left && !read.has(left) && (await record(left))) read.add(left);
  }
  render();
}

if (here) {
  const moveOn = () => {
    if (signedOut) return;
    leave(idOf(here));
    record(idOf(here));
  };
  const next = document.querySelector('.lesson-nav a[rel="next"]');
  next?.addEventListener("click", moveOn);
  // The middle button opens the next lesson in a new tab.
  next?.addEventListener("auxclick", (event) => event.button === 1 && moveOn());
}

// A page the browser kept and brings back (Back, Forward) still shows what was read when it was left.
addEventListener("pageshow", (event) => event.persisted && refresh());
refresh();
