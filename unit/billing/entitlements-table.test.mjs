import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createSupabaseStandIn } from "../practice/supabase-stand-in.mjs";

// What each account has paid for (amypellegrini/jazzjamweb#89): a row of public.entitlements per
// entitlement held. The Worker writes them all at once from what RevenueCat says, through
// public.sync_entitlements(); a student only ever reads their own. These tests apply the real
// migration to a Supabase stand-in and act as the roles PostgREST uses.
const T1 = "2026-12-27T10:00:00.000Z";
const T2 = "2026-12-27T10:00:05.000Z";
const NEXT_MONTH = "2027-01-27T10:00:00.000Z";
const COURSE = { entitlement_id: "block_chords", product_id: "pri_course", expires_at: null };
const SUBSCRIPTION = { entitlement_id: "all_access", product_id: "pri_monthly", expires_at: NEXT_MONTH };
// By the names the Worker sends (worker/supabase.mjs), as PostgREST calls it.
const SYNC = `select public.sync_entitlements(
  p_user_id => $1, p_environment => $2, p_as_of => $3, p_entitlements => $4) as outcome`;

async function setup() {
  const standIn = await createSupabaseStandIn();
  const ann = await standIn.addUser("ann@example.com");
  const bob = await standIn.addUser("bob@example.com");
  const sync = async (user, held, { environment = "production", asOf = T1 } = {}) =>
    (await standIn.asService(SYNC, [user, environment, asOf, JSON.stringify(held)])).rows[0].outcome;
  const held = async (user, environment = "production") =>
    (
      await standIn.as(
        user,
        "select entitlement_id, product_id, expires_at from public.entitlements where environment = $1 order by 1",
        [environment],
      )
    ).rows;
  const names = async (...args) => (await held(...args)).map((row) => row.entitlement_id);
  return { ...standIn, ann, bob, sync, held, names };
}

test("the lifetime course and the subscription are stored as separate entitlements", async () => {
  const { ann, sync, held } = await setup();

  assert.equal(await sync(ann, [COURSE, SUBSCRIPTION]), "synced");

  assert.deepEqual(await held(ann), [
    { ...SUBSCRIPTION, expires_at: new Date(NEXT_MONTH) },
    { ...COURSE, expires_at: null },
  ]);
});

test("a later sync replaces what is stored: a renewal moves the end date, a refund removes the row", async () => {
  const { ann, sync, held } = await setup();
  await sync(ann, [COURSE, SUBSCRIPTION]);
  const renewed = "2027-02-27T10:00:00.000Z";

  await sync(ann, [{ ...SUBSCRIPTION, expires_at: renewed }], { asOf: T2 });

  assert.deepEqual(await held(ann), [{ ...SUBSCRIPTION, expires_at: new Date(renewed) }]);
});

test("syncing the same answer twice changes nothing", async () => {
  const { ann, sync, held } = await setup();
  await sync(ann, [COURSE]);
  const first = await held(ann);

  assert.equal(await sync(ann, [COURSE]), "synced");

  assert.deepEqual(await held(ann), first);
});

test("an older answer that lands late never undoes a newer one, even one that left nothing", async () => {
  const { ann, sync, names } = await setup();
  await sync(ann, [], { asOf: T2 });

  assert.equal(await sync(ann, [COURSE], { asOf: T1 }), "stale");

  assert.deepEqual(await names(ann), []);
});

test("sandbox and production are kept apart: syncing one leaves the other alone", async () => {
  const { ann, sync, names } = await setup();
  await sync(ann, [COURSE]);

  await sync(ann, [SUBSCRIPTION], { environment: "sandbox", asOf: T2 });
  assert.deepEqual(await names(ann), ["block_chords"]);
  assert.deepEqual(await names(ann, "sandbox"), ["all_access"]);

  await sync(ann, [], { environment: "production", asOf: T1 });
  assert.deepEqual(await names(ann, "sandbox"), ["all_access"]);
  await assert.rejects(sync(ann, [], { environment: "elsewhere" }), /check constraint/);
});

test("an id with no account behind it is reported, not an error, and stores nothing", async () => {
  const { sync, db } = await setup();

  assert.equal(await sync(randomUUID(), [COURSE]), "unknown_user");

  for (const table of ["entitlements", "entitlement_syncs"]) {
    assert.deepEqual((await db.query(`select * from public.${table}`)).rows, []);
  }
});

test("a student sees only their own entitlements, and a visitor none", async () => {
  const { ann, bob, sync, names, as } = await setup();
  await sync(ann, [COURSE]);
  await sync(bob, [SUBSCRIPTION]);

  assert.deepEqual(await names(ann), ["block_chords"]);
  assert.deepEqual(await names(bob), ["all_access"]);
  await assert.rejects(as(null, "select * from public.entitlements"), /permission denied/);
});

test("nobody can grant themselves an entitlement: only the Worker's secret key writes", async () => {
  const { ann, sync, names, as } = await setup();
  await sync(ann, [SUBSCRIPTION]);

  for (const user of [ann, null]) {
    for (const [sql, params] of [
      ["insert into public.entitlements (user_id, environment, entitlement_id) values ($1, 'production', 'x')", [ann]],
      ["update public.entitlements set expires_at = null where user_id = $1", [ann]],
      ["delete from public.entitlements where user_id = $1", [ann]],
      [SYNC, [ann, "production", T2, JSON.stringify([COURSE])]],
      ["select * from public.entitlement_syncs where user_id = $1", [ann]],
      ["delete from public.entitlement_syncs where user_id = $1", [ann]],
    ]) {
      await assert.rejects(as(user, sql, params), /permission denied/, sql);
    }
  }
  assert.deepEqual(await names(ann), ["all_access"]);
});

test("deleting an account deletes its entitlements with it", async () => {
  const { ann, bob, sync, db } = await setup();
  await sync(ann, [COURSE]);
  await sync(bob, [COURSE]);

  await db.query("delete from auth.users where id = $1", [ann]);

  for (const table of ["entitlements", "entitlement_syncs"]) {
    assert.deepEqual((await db.query(`select user_id from public.${table}`)).rows, [{ user_id: bob }]);
  }
});
