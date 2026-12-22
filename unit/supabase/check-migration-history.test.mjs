import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

// The deploy's pre-push guard (amypellegrini/jazzjamweb#169). The first two migrations were
// applied to production by hand in the SQL Editor, so production's migration history does not
// list them until someone runs `supabase migration repair`. Until then an automated
// `supabase db push` would try to apply them again. The guard reads
// `supabase migration list --remote --output-format json` on stdin and refuses (exit 1) while
// either version is missing from the remote history, so the Worker deploy never runs either.
const script = path.join(import.meta.dirname, "../../scripts/supabase/check-migration-history.mjs");

function guard(stdin) {
  return spawnSync(process.execPath, [script], { input: stdin, encoding: "utf8" });
}

// The shape the Supabase CLI (3.7.0) prints for `migration list --output-format json`.
function listing(rows) {
  return JSON.stringify({
    migrations: rows.map(([local, remote]) => ({ local, remote, time: "" })),
    message: "Migrations listed",
    target: { kind: "remote" },
  });
}

test("passes once production's history lists both hand-applied migrations", () => {
  const result = guard(
    listing([
      ["20261216120000", "20261216120000"],
      ["20261216140000", "20261216140000"],
      ["20261221000000", ""],
    ]),
  );
  assert.equal(result.status, 0, result.stderr);
});

test("refuses while production's history lists neither hand-applied migration, naming the repair", () => {
  const result = guard(
    listing([
      ["20261216120000", ""],
      ["20261216140000", ""],
    ]),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /supabase migration repair --status applied 20261216120000 20261216140000 --remote/);
});

test("refuses while only one of the two is recorded, naming only the missing one", () => {
  const result = guard(
    listing([
      ["20261216120000", "20261216120000"],
      ["20261216140000", ""],
    ]),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--status applied 20261216140000 --remote/);
  assert.doesNotMatch(result.stderr, /applied 20261216120000/);
});

test("refuses when the listing cannot be read, rather than letting the push go ahead", () => {
  for (const stdin of ["", "not json", JSON.stringify({ message: "no migrations key" })]) {
    const result = guard(stdin);
    assert.equal(result.status, 1, `input ${JSON.stringify(stdin)} should be refused`);
  }
});
