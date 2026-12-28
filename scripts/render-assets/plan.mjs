#!/usr/bin/env node
// Decides what the Render Assets workflow renders, lesson by lesson, so a push that edits one
// lesson changes that lesson's assets and no other's. The retired block chords article drives
// nothing: only the course's lessons are rendered, and an example no lesson shows is left alone.
//
//   node scripts/render-assets/plan.mjs --base <sha> --head <sha>   what a push changed
//   node scripts/render-assets/plan.mjs --lessons all|<slug>,...     a run by hand
//        [--no-sheet] [--no-narration]
//
// Prints `name=space separated values` lines (appended to $GITHUB_OUTPUT when it is set):
//   lessons    the lessons rendered in any way
//   examples   example keys for scripts/sheet-music/block-chords.py
//   drills     drill scores for the same script (`drill:<score>`)
//   keyboards  example keys and drills (`drill:<score>`) for scripts/keyboards/keyboard.js
//   narration  slugs of the lessons, and the introduction, to narrate from their built page
//
// On a push, an example or drill is rendered only when it is out of date: its MusicXML as the
// generator builds it now differs from the committed one, or a rendered file is missing
// (`block-chords.py stale`). MuseScore's output is not byte-for-byte repeatable, so rendering an
// up-to-date example again would still rewrite its files. A run by hand renders what it names.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { drillScore } from "../drills/drill-of.mjs";

const COURSE_DIR = "src/courses/block-chords";
const DATA = `${COURSE_DIR}/block-chords.11tydata.json`;
// The course's introduction: no lesson, so not in the course data, but narrated like one. The
// example, exercise and drill it shows are a lesson's own, rendered with that lesson.
const INTRO = "how-to-use-this-course";
const STYLE = /^scripts\/sheet-music\/.*\.mss$/;
const GENERATOR = /^scripts\/sheet-music\//;
const KEYBOARDS = /^scripts\/keyboards\//;
const NARRATOR = /^scripts\/narration\//;

/** The example keys a lesson page shows, in page order, each once. */
export function lessonExamples(html) {
  const keys = [...html.matchAll(/\/assets\/articles\/block-chords\/([a-z0-9-]+)\./g)].map((m) => m[1]);
  return [...new Set(keys)];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Lessons whose own course data (their entry, or an exercise in them) changed. */
function lessonsWithChangedData(before, after) {
  const entry = (course, slug) => (course.lessons || []).find((l) => l.slug === slug);
  const exercises = (course, slug) => (course.exercises || []).filter((e) => e.lesson === slug);
  return (after.lessons || [])
    .map((l) => l.slug)
    .filter((slug) => !same(entry(before, slug), entry(after, slug)) || !same(exercises(before, slug), exercises(after, slug)));
}

/** Whether anything shared by every lesson (the drill keys, the parts) changed. */
function sharedDataChanged(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].some((k) => k !== "lessons" && k !== "exercises" && !same(before[k], after[k]));
}

export function plan({ changed = [], courseBefore, courseAfter, pages, stale, only = null, sheet = true, narration = true }) {
  const all = courseAfter.lessons.map((l) => l.slug);
  const narratable = pages[INTRO] ? [INTRO, ...all] : all;
  const examplesOf = (slugs) => [...new Set(slugs.flatMap((s) => lessonExamples(pages[s] || "")))];
  const drillsOf = (slugs) =>
    courseAfter.exercises.filter((e) => slugs.includes(e.lesson)).map(drillScore);
  const keyboardsOf = (examples, drills) => [...examples, ...drills.map((score) => `drill:${score}`)];
  const inOrder = (slugs) => narratable.filter((s) => slugs.has(s));

  if (only) {
    const slugs = only.includes("all") ? narratable : only;
    for (const s of slugs) if (!narratable.includes(s)) throw new Error(`no lesson "${s}" in ${DATA}`);
    const lessons = inOrder(new Set(slugs));
    const examples = sheet ? examplesOf(lessons.filter((s) => s !== INTRO)) : [];
    const drills = sheet ? drillsOf(lessons) : [];
    return {
      lessons,
      examples,
      keyboards: keyboardsOf(examples, drills),
      drills,
      narration: narration ? lessons : [],
    };
  }

  const edited = new Set(
    changed
      .map((f) => f.match(new RegExp(`^${COURSE_DIR}/([^/]+)\\.html$`))?.[1])
      .filter((s) => s && narratable.includes(s)),
  );
  const dataChanged = changed.includes(DATA);
  if (dataChanged) for (const s of lessonsWithChangedData(courseBefore, courseAfter)) edited.add(s);

  const anyChange = (re) => changed.some((f) => re.test(f));
  const restyled = anyChange(STYLE);
  // A generator change can touch any example: the stale check finds which.
  const sheetScope =
    anyChange(GENERATOR) || (dataChanged && sharedDataChanged(courseBefore, courseAfter)) ? all : inOrder(edited).filter((s) => s !== INTRO);

  const staleExamples = new Set(stale.examples);
  const staleDrills = new Set(stale.drills);
  const examples = restyled ? examplesOf(all) : examplesOf(sheetScope).filter((k) => staleExamples.has(k));
  const drills = restyled ? drillsOf(all) : drillsOf(sheetScope).filter((k) => staleDrills.has(k));
  const keyboards = anyChange(KEYBOARDS) ? keyboardsOf(examplesOf(all), drillsOf(all)) : keyboardsOf(examples, drills);
  const narrated = anyChange(NARRATOR) ? narratable : inOrder(edited);

  const touched = new Set(narrated);
  for (const s of all) {
    const shown = lessonExamples(pages[s] || "");
    if (shown.some((k) => examples.includes(k) || keyboards.includes(k))) touched.add(s);
    if (drillsOf([s]).some((k) => drills.includes(k) || keyboards.includes(`drill:${k}`))) touched.add(s);
  }
  return { lessons: inOrder(touched), examples, keyboards, drills, narration: narrated };
}

// ---- the command line --------------------------------------------------------------------

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function courseAt(rev) {
  try {
    return JSON.parse(git("show", `${rev}:${DATA}`));
  } catch {
    return { lessons: [], exercises: [] };
  }
}

function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i < 0 ? null : argv[i + 1];
  };
  const courseAfter = JSON.parse(fs.readFileSync(DATA, "utf8"));
  const pages = Object.fromEntries(
    [INTRO, ...courseAfter.lessons.map((l) => l.slug)].map((slug) => {
      const file = path.join(COURSE_DIR, `${slug}.html`);
      return [slug, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""];
    }),
  );
  const lessonsArg = arg("--lessons");
  let input;
  if (lessonsArg !== null) {
    const only = lessonsArg.split(/[\s,]+/).filter(Boolean);
    input = { only: only.length ? only : ["all"], sheet: !argv.includes("--no-sheet"), narration: !argv.includes("--no-narration") };
  } else {
    const base = arg("--base");
    const head = arg("--head") || "HEAD";
    if (!base) throw new Error("--base <sha> or --lessons <slugs> is required");
    input = {
      changed: git("diff", "--name-only", base, head).split("\n").filter(Boolean),
      courseBefore: courseAt(base),
    };
  }
  const stale = JSON.parse(
    execFileSync("python3", ["scripts/sheet-music/block-chords.py", "stale"], { encoding: "utf8" }),
  );
  const result = plan({ courseBefore: courseAfter, ...input, courseAfter, pages, stale });
  const lines = Object.entries(result).map(([k, v]) => `${k}=${v.join(" ")}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
