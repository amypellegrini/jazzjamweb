// The drill of an exercise: what its Drills box plays, shows and is called. Every exercise of the
// catalogue has one (amypellegrini/jazzjamweb#142), worked out from the course data
// (src/courses/block-chords/block-chords.11tydata.json), so a new exercise needs nothing more:
//
//   score   the exercise's own score, the name in its id: `block-chords/<score>`
//   home    the key it is written in, and the one its box opens on
//   chord   what a key plays, `{key}` standing for the key's name
//   names   each of `drills.keys` as this chord writes it: C♯m7 and F♯m7, never D♭m7 or G♭m7
//   title   the lesson's title in `drills.title`, a direction in parentheses kept last
//   intro   the course-wide `drills.intro`
//
// home, chord and names come from the exercise's part (`parts[].drill`). An exercise's own `drill`
// overrides any of these. A key button is the root of the chord it plays (D gives Dm7, G gives G7);
// for a 2 5 1 it is the major key it resolves to (owner, 23-12-2026). The key itself, one of
// `drills.keys`, is what the files are named by and what a student's progress is stored under, so a
// name is only ever how it is written.
//
// scripts/sheet-music/block-chords.py reads the same fields (`drill_of`) to transpose the scores;
// unit/drills/drill-of.test.mjs holds the two together.

const glyphs = (name) => name.replace("b", "♭").replace("#", "♯");

/** The score an exercise is drilled from: the name in its id. */
export const drillScore = (exercise) => exercise.drill?.score ?? exercise.id.split("/").pop();

export function drillOf(exercise, { lessons, parts, drills }) {
  const lesson = lessons.find((l) => l.slug === exercise.lesson);
  const part = parts.find((p) => p.number === lesson?.part);
  const drill = { ...part?.drill, ...exercise.drill };
  if (!drill.home || !drill.chord)
    throw new Error(`${exercise.id}: Part ${lesson?.part} does not say what its drills play (parts[].drill: home, chord)`);
  const [, title, direction = ""] = lesson.title.match(/^(.*?)(\s*\([^()]*\))?$/);
  return {
    title: drills.title.replace("{lesson}", title) + direction,
    intro: drills.intro,
    ...drill,
    score: drillScore(exercise),
    names: Object.fromEntries(drills.keys.map((key) => [key, glyphs(drill.names?.[key] ?? key)])),
  };
}
