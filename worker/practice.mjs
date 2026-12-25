// The signed-in student's progress. The practice-session API (amypellegrini/jazzjamweb#116):
// a finished drill run is posted here as JSON and stored in public.practice_sessions; GET
// returns the signed-in student's sessions and their standing in each exercise and key. The
// lesson-read API (#140): a lesson the student has read is posted here and stored in
// public.lesson_reads; GET returns the lessons they have read. Every Supabase call
// carries the student's own access token, so row-level security keeps each student to
// their own rows. Nothing is stored or read for a visitor who is not signed in.
import course from "../src/courses/block-chords/block-chords.11tydata.json" with { type: "json" };
import { crossSite, currentUser, json } from "./auth.mjs";
import { parseCookies } from "./cookies.mjs";
import { practiceStanding } from "./practice-standing.mjs";
import { createSupabaseAuth, createSupabaseData } from "./supabase.mjs";

const EXERCISES = new Set(course.exercises.map((exercise) => exercise.id));
// A lesson's id is its course and slug, like an exercise's.
const LESSONS = new Set(course.lessons.map((lesson) => `block-chords/${lesson.slug}`));
const KEYS = new Set(course.drills.keys);
const TEMPO = course.drills.tempo;
// The student's answer to "Were you able to play at least 4 reps at {tempo} bpm without
// committing mistakes?" (#118), asked only after a run of at least this many repeats.
const ASSESSMENTS = new Set(["done", "progress", "attempted"]);
const ASSESSED_REPEATS = 4;

const isWholeNumber = (value, min, max = Infinity) => Number.isInteger(value) && value >= min && value <= max;

// The row to insert, or null when the run isn't one the Drills box could have played.
function practiceSession(body) {
  if (!body || typeof body !== "object") return null;
  const { exerciseId, key, tempoBpm, repeats, assessment } = body;
  if (!EXERCISES.has(exerciseId) || !KEYS.has(key)) return null;
  if (!isWholeNumber(tempoBpm, TEMPO.min, TEMPO.max) || !isWholeNumber(repeats, 1)) return null;
  const session = { exercise_id: exerciseId, key, tempo_bpm: tempoBpm, repeats };
  if (assessment === undefined) return session;
  if (!ASSESSMENTS.has(assessment) || repeats < ASSESSED_REPEATS) return null;
  return { ...session, assessment };
}

// Names a student to the course's own pages without giving their id or email away: the same for
// every visit, and of no use anywhere else.
async function studentKey(user) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lesson-reads:${user.id}`));
  return [...new Uint8Array(digest).slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// How long ago the student last signed in, in milliseconds, or null when Supabase does not say.
// Renewing a session is not a sign-in and does not change it.
function signedInFor(user) {
  const at = Date.parse(user.last_sign_in_at);
  return Number.isNaN(at) ? null : Date.now() - at;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function withCookies(response, setCookies) {
  for (const cookie of setCookies) response.headers.append("set-cookie", cookie);
  return response;
}

const routes = {
  "POST /api/practice-sessions": async ({ request, data, access }) => {
    const session = practiceSession(await readJson(request));
    if (!session) return json({ error: "invalid_session" }, { status: 400 });
    const result = await data.insertPracticeSession(access, session);
    if (!result.ok) return json({ error: "unavailable" }, { status: 503 });
    return json({ session: result.data }, { status: 201 });
  },

  "GET /api/practice-sessions": async ({ data, access }) => {
    const result = await data.listPracticeSessions(access);
    if (!result.ok) return json({ error: "unavailable" }, { status: 503 });
    return json({ sessions: result.data, standing: practiceStanding(result.data) });
  },

  // `student`, when sent, is the key of the student who read the lesson. The page may be sending it
  // late, from a browser someone else has signed in to since: then it is not theirs to store.
  "POST /api/lesson-reads": async ({ request, data, access, user }) => {
    const { lessonId, student } = (await readJson(request)) ?? {};
    if (!LESSONS.has(lessonId)) return json({ error: "invalid_lesson" }, { status: 400 });
    if (student !== undefined && student !== (await studentKey(user))) {
      return json({ error: "other_student" }, { status: 409 });
    }
    const result = await data.insertLessonRead(access, lessonId);
    if (!result.ok) return json({ error: "unavailable" }, { status: 503 });
    return json({ lesson: lessonId }, { status: 201 });
  },

  "GET /api/lesson-reads": async ({ data, access, user }) => {
    const result = await data.listLessonReads(access);
    if (!result.ok) return json({ error: "unavailable" }, { status: 503 });
    return json({
      student: await studentKey(user),
      signedInFor: signedInFor(user),
      lessons: result.data.map((row) => row.lesson_id),
    });
  },
};

export async function handleApi(request, env, { fetch }) {
  const url = new URL(request.url);
  const route = routes[`${request.method} ${url.pathname}`];
  if (!route) return new Response("Not found", { status: 404 });
  if (request.method === "POST" && crossSite(request, url)) return new Response("Forbidden", { status: 403 });
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ error: "unavailable" }, { status: 503 });
  const config = { url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY, fetch };
  const { user, access, setCookies, unavailable } = await currentUser(
    createSupabaseAuth(config),
    parseCookies(request.headers.get("cookie")),
  );
  // Supabase could not say who this is: an outage, not someone signed out.
  if (unavailable) return withCookies(json({ error: "unavailable" }, { status: 503 }), setCookies);
  if (!user) return withCookies(json({ error: "signed_out" }, { status: 401 }), setCookies);
  const response = await route({ request, data: createSupabaseData(config), access, user });
  return withCookies(response, setCookies);
}
