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
// read it, and is only ever sent again, by any page of this tab, as that student's.
const WAITING = "jazzjam:block-chords:waiting";

const stations = [...document.querySelectorAll(".track-station")];
const idOf = (station) => `block-chords/${station.dataset.lesson}`;
// The lesson that can be read here. A teaser (scripts/login-gate.mjs) is not one: it shows the
// progress, and records nothing.
const here = document.documentElement.hasAttribute("data-teaser")
  ? undefined
  : stations.find((station) => station.classList.contains("is-current"));
const button = document.querySelector("a.course-start");
const original = button && { href: button.getAttribute("href"), label: button.textContent };

let read = new Set();
let student = null; // whose progress the page shows: a student's key, or null while there is none
let keyless = null; // that student, when their session has no key for the page to read (see reader)

// The key of the student signed in right now, or null. The Worker keeps it in a cookie beside the
// session's own (worker/auth.mjs), so it is known before any answer, and follows a sign-in or
// sign-out in another tab. A session from before it did so has none until it is renewed, within the
// hour: then it is whoever the last answer named.
const key = () => document.cookie.match(/(?:^|; )jj_student=([0-9a-f]+)/)?.[1] ?? null;
const reader = () => key() ?? keyless;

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

// Who is signed in and what they have read; a null student when nobody is; null when it cannot be known.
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

// A lesson may wait for more than one student, each as their own.
const others = (lessonId, owner) =>
  waiting().filter((entry) => entry.lessonId !== lessonId || entry.student !== owner);
const forget = (lessonId, owner) => setWaiting(others(lessonId, owner));
const wait = (lessonId, owner) => setWaiting([...others(lessonId, owner), { lessonId, student: owner }]);

// Records a lesson its owner has read, and keeps it waiting until it is settled. That takes an answer
// on what they have read: until then it stays, for that answer may be from before it was stored.
async function store(lessonId, owner) {
  wait(lessonId, owner);
  const outcome = await record(lessonId, owner);
  if (outcome === "failed" || student !== owner) return;
  forget(lessonId, owner);
  if (outcome === "stored") show(lessonId);
}

function show(lessonId) {
  read.add(lessonId);
  render();
}

async function refresh() {
  const opened = here && here === stations.at(-1) ? idOf(here) : null;
  // Kept waiting from the start, in case neither answer comes, or the student leaves before one does.
  const opener = opened && reader();
  if (opener) wait(opened, opener);
  const opening = opened && record(opened, opener);
  const answer = await fetchRead();
  // Not known: what the page shows stays, be it as served or as last known.
  if (!answer) return;
  student = answer.student;
  keyless = key() ? null : student;
  read = new Set(answer.lessons);
  // What is stored need not wait, and nobody else's is kept: not signed out, nor for the next student.
  // The answer may be late, and about whoever was signed in before: what is waiting for the student
  // signed in by now stays, and is theirs whatever the answer says is read.
  const now = key();
  setWaiting(
    waiting().filter((entry) => (entry.student === student ? !read.has(entry.lessonId) : entry.student === now)),
  );
  render();
  // The records may be slow: each lesson shows once it is stored.
  for (const entry of waiting()) if (entry.lessonId !== opened) store(entry.lessonId, entry.student);
  if (!student || !opened || read.has(opened) || (opener && opener !== student)) return;
  const owner = student;
  const outcome = await opening;
  if (student !== owner) return;
  if (outcome === "stored") {
    forget(opened, owner);
    show(opened);
  } else if (outcome === "failed") wait(opened, owner);
}

// The outline's own script (src/_includes/block-chords/syllabus.njk) calls this whenever the link to
// the next lesson is used, and stood in for it until now.
if (here) {
  window.leaveLesson = () => {
    const owner = reader();
    // With nobody known to be signed in the Worker decides. It is then sent once only, as there is
    // nobody to keep it for.
    if (owner) store(idOf(here), owner);
    else record(idOf(here));
  };
}

// A page the browser kept and brings back (Back, Forward) still shows what was read when it was left.
addEventListener("pageshow", (event) => event.persisted && refresh());
refresh();
