// Where the student is in the course (amypellegrini/jazzjamweb#140). A lesson is "not started" or
// "read". It becomes read when the student uses the link to the next lesson, and the last lesson,
// which has no next one, when it opens. The outline's stops show it, and the course page's button
// continues at the first lesson not yet read.
//
// It is kept in the signed-in student's account, through the lesson-read API (worker/practice.mjs).
// That answers 401 to anyone signed out, 503 in an outage and 404 where no Worker runs: the page
// then stays as it was served, with the original button, and every link works as a plain link.

const API = "/api/lesson-reads";
// The lessons read but not yet known to be stored: the record may still be on its way when the next
// page asks what has been read, or may have failed. Each keeps the key the API gives the student who
// read it, and is only ever sent again, by any page of this tab, as that student's. One left before
// the page knew who that was keeps the time instead (see isTheirs).
const WAITING = "jazzjam:block-chords:waiting";

const stations = [...document.querySelectorAll(".track-station")];
const idOf = (station) => `block-chords/${station.dataset.lesson}`;
const here = stations.find((station) => station.classList.contains("is-current"));
const button = document.querySelector("a.course-start");
const original = button && { href: button.getAttribute("href"), label: button.textContent };

let read = new Set();
let student; // the signed-in student's key, null when nobody is signed in, undefined while not known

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

// Who is signed in, for how long, and what they have read; a null student when nobody is; null when it
// cannot be known.
async function fetchRead() {
  try {
    const response = await fetch(API, { headers: { accept: "application/json" } });
    // Read whatever the answer: an unread body keeps the request open.
    const body = await response.json();
    if (response.status === 401) return { student: null, lessons: [] };
    return response.ok && Array.isArray(body?.lessons) ? body : null;
  } catch {
    return null;
  }
}

// "stored", "refused" for good (signed out, or someone else is signed in), or "failed" for now.
// keepalive lets the request outlive the page being left.
async function record(lessonId, owner) {
  try {
    const response = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ lessonId, student: owner ?? undefined }),
      keepalive: true,
    });
    await response.text(); // an unread body keeps the request open
    if (response.ok) return "stored";
    return [400, 401, 403, 409].includes(response.status) ? "refused" : "failed";
  } catch {
    return "failed";
  }
}

// Storage may be blocked (private windows, blocked site data): the first record is then the only one.
function waiting() {
  try {
    const list = JSON.parse(sessionStorage.getItem(WAITING));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function setWaiting(list) {
  try {
    if (list.length) sessionStorage.setItem(WAITING, JSON.stringify(list));
    else sessionStorage.removeItem(WAITING);
  } catch {}
}

const forget = (lessonId) => setWaiting(waiting().filter((entry) => entry.lessonId !== lessonId));
const wait = (lessonId) =>
  setWaiting([...waiting().filter((entry) => entry.lessonId !== lessonId), { lessonId, student, leftAt: Date.now() }]);

// Whether a waiting lesson was read by the student in this answer. With no key kept, it was if they
// had already signed in when it was left: a browser holds one session, so anyone else's would have
// had to replace it since, with a later sign-in. Durations are compared, never the two clocks.
function isTheirs(entry, answer) {
  if (entry.student) return entry.student === answer.student;
  const since = Date.now() - entry.leftAt;
  return Boolean(answer.student) && since >= 0 && since < answer.signedInFor;
}

// Records a lesson the signed-in student has read, and keeps it waiting until it is settled.
async function store(lessonId) {
  const owner = student;
  wait(lessonId);
  const outcome = await record(lessonId, owner);
  if (outcome === "failed" || student !== owner) return;
  forget(lessonId);
  if (outcome === "stored") show(lessonId);
}

function show(lessonId) {
  read.add(lessonId);
  render();
}

async function refresh() {
  const opened = here && here === stations.at(-1) ? idOf(here) : null;
  const opening = opened && record(opened);
  const answer = await fetchRead();
  // Not known: what the page shows stays, be it as served or as last known.
  if (!answer) return;
  student = answer.student;
  read = new Set(answer.lessons);
  // What is stored need not wait, and nobody else's is kept: not signed out, nor for the next student.
  setWaiting(waiting().filter((entry) => isTheirs(entry, answer) && !read.has(entry.lessonId)));
  render();
  // The records may be slow: each lesson shows once it is stored.
  for (const entry of waiting()) store(entry.lessonId);
  if (!student || !opened || read.has(opened)) return;
  const owner = student;
  const outcome = await opening;
  if (student !== owner) return;
  if (outcome === "stored") show(opened);
  else if (outcome === "failed") wait(opened);
}

if (here) {
  const moveOn = async () => {
    const lessonId = idOf(here);
    if (student) return store(lessonId);
    // Without a known student the Worker decides whose it is. Where nobody was signed in, they may
    // have signed in from another tab since: it is sent once only. Where the page has not heard yet,
    // it also waits, for the next answer to tell whether it is that student's.
    if (student === undefined) wait(lessonId);
    if ((await record(lessonId)) === "refused") forget(lessonId);
  };
  const next = document.querySelector('.lesson-nav a[rel="next"]');
  next?.addEventListener("click", moveOn);
  // The middle button opens the next lesson in a new tab.
  next?.addEventListener("auxclick", (event) => event.button === 1 && moveOn());
}

// A page the browser kept and brings back (Back, Forward) still shows what was read when it was left.
addEventListener("pageshow", (event) => event.persisted && refresh());
refresh();
