#!/usr/bin/env bash
# jazzjamweb#169 sign-off, AC1: the deploy's push applies a new merged migration with no manual step.
# Runs the migrate job's push command (supabase db push --yes) against a LOCAL throwaway db. Production is never touched.
set -u; SB=<scratch>/bin/supabase; cd <scratch>/ac2-push
$SB db start >/dev/null 2>&1 && echo "== throwaway db up with the two existing migrations"
printf -- '-- sign-off demo only\ncreate table if not exists public.signoff_additive (id int);\n' > supabase/migrations/20261222110000_signoff_additive.sql
echo "== added an additive migration (20261222110000_signoff_additive.sql); running: supabase db push --yes"
$SB db push --yes 2>&1 | grep -v '^Warning'; echo "== push exit code: ${PIPESTATUS[0]}"
echo "== running the same push again (second deploy):"
$SB db push --yes 2>&1 | grep -v '^Warning'; echo "== push exit code: ${PIPESTATUS[0]}"
echo "== migration history:"; $SB migration list 2>&1 | grep -v '^Warning'
$SB stop --no-backup >/dev/null 2>&1; rm -f supabase/migrations/20261222110000_signoff_additive.sql; echo "== throwaway db stopped"
