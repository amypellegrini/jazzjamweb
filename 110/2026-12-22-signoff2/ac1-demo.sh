#!/bin/bash
# Sign-off demo for jazzjamweb#110, AC1, on PR #171 head 4c0239f. Runs in a throwaway detached
# worktree. Simulates a push that edits ONE Part 4 lesson's example (progression-diminished, shown
# only by two-five-one-diminished-passing-tones), runs the workflow's own planner and render
# commands, then lists every file under src/assets that changed.
set -euo pipefail
cd "$(dirname "$0")/signoff-jazzjamweb-110"
HEAD_SHA=4c0239f696126e979198d532f1d4101002b2c8a6
git reset -q --hard "$HEAD_SHA" && git clean -qfd -- src/assets

echo "== 1. The edit: first left-hand note of progression-diminished, D4 -> E4"
python3 - <<'PY'
p = "scripts/sheet-music/block-chords.py"
s = open(p).read()
anchor = "E['exercise-progression-diminished'] = "
i = s.index("\n", s.index(anchor)) + 1
line = "E['progression-diminished'][1][0][0] = (1, 'Dm7', ['D5', 'C5', 'A4', 'F4'], ['E4'], {'rh': None, 'lh': None})  # demo: LH D4 -> E4\n"
open(p, "w").write(s[:i] + line + s[i:])
PY
git --no-pager diff -U0 scripts/sheet-music/block-chords.py | grep '^+E'
git add -A && DEMO=$(git -c user.name=demo -c user.email=demo@localhost commit-tree "$(git write-tree)" -p "$HEAD_SHA" -m "demo: edit progression-diminished") && git reset -q --soft "$DEMO"  # a commit, no hooks, never pushed

echo; echo "== 2. 'Decide what to render' (the workflow's planner on this push)"
PLAN=$(node scripts/render-assets/plan.mjs --base "$HEAD_SHA" --head HEAD)
echo "$PLAN"
EXAMPLES=$(echo "$PLAN" | sed -n 's/^examples=//p'); KEYBOARDS=$(echo "$PLAN" | sed -n 's/^keyboards=//p')
echo "lesson page(s) showing it: $(grep -l progression-diminished src/courses/block-chords/*.html src/articles/block-chords/index.html | xargs -n1 basename | tr '\n' ' ')"

echo; echo "== 3. Render exactly what the plan names (MuseScore + keyboard.js)"
python3 scripts/sheet-music/block-chords.py $EXAMPLES >/dev/null 2>&1
node scripts/keyboards/keyboard.js block-chords $KEYBOARDS >/dev/null

echo; echo "== 4. Every file under src/assets that is now different from the PR head"
git status --short -- src/assets
TOTAL=$(git ls-files src/assets | wc -l | tr -d ' ')
CHANGED=$(git status --short -- src/assets | wc -l | tr -d ' ')
echo "changed: $CHANGED   byte-identical: $((TOTAL - CHANGED)) of $TOTAL tracked asset files"
