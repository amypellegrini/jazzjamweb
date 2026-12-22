#!/usr/bin/env node
// Pre-push guard for the deploy's migrate job (amypellegrini/jazzjamweb#169).
//
// The first two migrations were applied to production by hand, in the Supabase SQL Editor,
// before the deploy applied migrations itself. Production's migration history does not list
// them until `supabase migration repair --status applied` records them, and until then
// `supabase db push` would apply them a second time. This guard reads
//
//   supabase migration list --remote --output-format json
//
// on stdin and exits 1, naming the repair command, while either version is missing from the
// remote history. Anything it cannot read is refused too: the guard fails closed.
import { readFileSync } from "node:fs";

export const HAND_APPLIED = ["20261216120000", "20261216140000"];

// The hand-applied versions production's history does not list yet.
export function unrecordedHandApplied(listing) {
  if (!Array.isArray(listing?.migrations)) {
    throw new Error("the listing has no `migrations` array");
  }
  const recorded = new Set(listing.migrations.map((m) => m.remote).filter(Boolean));
  return HAND_APPLIED.filter((version) => !recorded.has(version));
}

function main() {
  let missing;
  try {
    missing = unrecordedHandApplied(JSON.parse(readFileSync(0, "utf8")));
  } catch (error) {
    console.error(
      `Could not read the remote migration history (${error.message}); refusing to push migrations.`,
    );
    process.exit(1);
  }
  if (missing.length > 0) {
    console.error(
      [
        `Production's migration history does not list ${missing.join(", ")} (applied by hand in the SQL Editor).`,
        "Pushing now would apply them a second time, so no migration is pushed and the Worker is not deployed.",
        "Record them first (docs/supabase-setup.md, \"Migrations reach production with the deploy\"):",
        "",
        `  supabase migration repair --status applied ${missing.join(" ")} --remote=<project-ref>`,
      ].join("\n"),
    );
    process.exit(1);
  }
  console.log(`Production's migration history lists the hand-applied ${HAND_APPLIED.join(" and ")}.`);
}

main();
