#!/usr/bin/env bash
# jazzjamweb#169 sign-off, AC4: the PR check's exact command (supabase db start) on a tree with a broken migration.
set -u; SB=<scratch>/bin/supabase; cd <scratch>/ac4-broken
echo "== migrations in this throwaway copy:"; ls supabase/migrations
echo "== running: supabase db start"
$SB db start 2>&1 | tail -4; echo "== exit code: ${PIPESTATUS[0]}  (non-zero = the CI 'migrations' check goes red)"
$SB stop --no-backup >/dev/null 2>&1
