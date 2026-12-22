#!/bin/bash
# Sign-off demo for jazzjamweb#110, AC1. Runs in a throwaway detached worktree at the PR head.
# Simulates a push that edits ONE lesson's example (m7-dorian, shown only by
# minor-seventh-group-of-7), runs the workflow's own planner and render commands, then shows
# every file under src/assets that changed.
set -euo pipefail
cd "$(dirname "$0")/signoff-jazzjamweb-110"
HEAD_SHA=a365642229da827e46b4983d60a4969bb368d7e0
git reset -q --hard "$HEAD_SHA" && git clean -qfd -- src/assets

echo "== 1. The edit: last note of m7-dorian, C5 -> D5"
sed -i '' "s/^E\['m7-dorian'\] = (\"The D Dorian mode\", \[\[(2, None, \[n\], \[\], BLACK) for n in M7_GROUP\]\])/E['m7-dorian'] = (\"The D Dorian mode\", [[(2, None, [n], [], BLACK) for n in ['D4','E4','F4','G4','A4','B4','D5']]])/" scripts/sheet-music/block-chords.py
git --no-pager diff -U0 scripts/sheet-music/block-chords.py | grep '^[-+]E'
git add -A && DEMO=$(git -c user.name=demo -c user.email=demo@localhost commit-tree "$(git write-tree)" -p "$HEAD_SHA" -m "demo: edit m7-dorian") && git reset -q --soft "$DEMO"  # a commit, no hooks, never pushed

echo; echo "== 2. 'Decide what to render' (the workflow's planner on this push)"
PLAN=$(node scripts/render-assets/plan.mjs --base "$HEAD_SHA" --head HEAD)
echo "$PLAN"
EXAMPLES=$(echo "$PLAN" | sed -n 's/^examples=//p'); KEYBOARDS=$(echo "$PLAN" | sed -n 's/^keyboards=//p')

echo; echo "== 3. Render exactly what the plan names (MuseScore + keyboard.js)"
python3 scripts/sheet-music/block-chords.py $EXAMPLES >/dev/null 2>&1
node scripts/keyboards/keyboard.js block-chords $KEYBOARDS >/dev/null

echo; echo "== 4. Every file under src/assets that is now different from the PR head"
git status --short -- src/assets
TOTAL=$(git ls-files src/assets | wc -l | tr -d ' ')
CHANGED=$(git status --short -- src/assets | wc -l | tr -d ' ')
echo "changed: $CHANGED   byte-identical: $((TOTAL - CHANGED)) of $TOTAL tracked asset files"
