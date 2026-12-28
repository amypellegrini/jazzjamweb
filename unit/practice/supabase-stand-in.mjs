// A local Postgres (PGlite, in-process WASM) dressed as a Supabase project, so the
// migrations in supabase/migrations/ can be applied and their row-level security
// exercised in `npm test`, with no Supabase project or network.
//
// It reproduces the parts of a real project the practice-session policies rely on:
//   - the `anon` and `authenticated` roles PostgREST switches to per request, and
//     `service_role`, which it switches to for the project's secret key and which skips
//     row-level security,
//   - Supabase's default privileges, which grant every new table and function in `public`
//     to all three (so a migration must revoke what it doesn't want them to have),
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
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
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
  function as(userId, sql, params = []) {
    return request(userId ? { sub: userId, role: "authenticated" } : { role: "anon" }, sql, params);
  }

  // The same for a request carrying the project's secret key, as the Worker's own do.
  function asService(sql, params = []) {
    return request({ role: "service_role" }, sql, params);
  }

  async function request(claims, sql, params) {
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await tx.exec(`set local role ${claims.role}`);
      return tx.query(sql, params);
    });
  }

  return { db, addUser, as, asService };
}
