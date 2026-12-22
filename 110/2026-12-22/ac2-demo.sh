#!/bin/bash
# Sign-off demo for jazzjamweb#110, AC2. Shows, from the PR head, that nothing in Render Assets
# can render or narrate the retired block chords article.
set -euo pipefail
cd "$(dirname "$0")/signoff-jazzjamweb-110"
HEAD_SHA=a365642229da827e46b4983d60a4969bb368d7e0
WF=.github/workflows/render-assets.yml
git reset -q --hard "$HEAD_SHA"

echo "== 1. Push triggers (main had src/articles/** here; the PR removes it)"
sed -n '/^  push:/,/^  workflow_dispatch:/p' "$WF"
echo "-- diff of the trigger + narration lines against main:"
git --no-pager diff origin/main.."$HEAD_SHA" -- "$WF" | grep -E '^[-+].*(articles|ARTICLE|narrate\.py)' || true

echo; echo "== 2. Every narrate.py and block-chords.py call left in the workflow"
grep -n -E 'narrate\.py|block-chords\.py' "$WF"

echo; echo "== 3. A push that edits ONLY the article: planner output"
echo "<!-- demo -->" >> src/articles/block-chords/index.html
git add -A && DEMO=$(git -c user.name=demo -c user.email=demo@localhost commit-tree "$(git write-tree)" -p "$HEAD_SHA" -m "demo: article-only edit") && git reset -q --soft "$DEMO"  # a commit, no hooks, never pushed
node scripts/render-assets/plan.mjs --base "$HEAD_SHA" --head HEAD
git reset -q --hard "$HEAD_SHA"

echo; echo "== 4. A manual run with lessons=all: the narration list (lesson slugs only)"
node scripts/render-assets/plan.mjs --lessons all | sed -n 's/^narration=//p' | tr ' ' '\n'
