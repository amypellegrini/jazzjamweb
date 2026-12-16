// A local Postgres (PGlite, in-process WASM) dressed as a Supabase project, so the
// migrations in supabase/migrations/ can be applied and their row-level security
// exercised in `npm test`, with no Supabase project or network.
//
// It reproduces the parts of a real project the practice-session policies rely on:
//   - the `anon` and `authenticated` roles PostgREST switches to per request,
//   - Supabase's default privileges, which grant every new table in `public` to
//     both roles (so a migration must revoke what it doesn't want them to have),
//   - `auth.users`, and `auth.uid()` read from the request's JWT claims, the way
//     PostgREST exposes them.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS = path.join(import.meta.dirname, "../../supabase/migrations");

const SUPABASE_BASELINE = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`;

export async function createSupabaseStandIn() {
  const db = new PGlite();
  await db.exec(SUPABASE_BASELINE);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
  }

  async function addUser(email) {
    const id = randomUUID();
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
    return id;
  }

  // Runs sql the way PostgREST runs a request: as the request's role, with its JWT
  // claims set, inside a transaction. userId null is a visitor with no session.
  async function as(userId, sql, params = []) {
    const role = userId ? "authenticated" : "anon";
    const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      await tx.exec(`set local role ${role}`);
      return tx.query(sql, params);
    });
  }

  return { db, addUser, as };
}
