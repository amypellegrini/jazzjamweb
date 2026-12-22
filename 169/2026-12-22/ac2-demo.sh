#!/usr/bin/env bash
# jazzjamweb#169 sign-off, AC2: a migration that fails to apply makes the migrate step fail (non-zero exit).
set -u; SB=<scratch>/bin/supabase; cd <scratch>/ac2-push
$SB db start >/dev/null 2>&1 && echo "== throwaway db up with the two existing migrations"
cp <scratch>/ac2-push-broken.sql supabase/migrations/20261222100000_signoff_broken.sql
echo "== added a broken migration (alters a table that does not exist); running: supabase db push --yes"
$SB db push --yes 2>&1 | grep -v '^Warning'; echo "== push exit code: ${PIPESTATUS[0]}"
echo "== migration history (remote column empty = not recorded as applied):"; $SB migration list 2>&1 | grep -v '^Warning'
$SB stop --no-backup >/dev/null 2>&1; rm -f supabase/migrations/20261222100000_signoff_broken.sql; echo "== throwaway db stopped"
