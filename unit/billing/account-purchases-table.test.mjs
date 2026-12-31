import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createSupabaseStandIn } from "../practice/supabase-stand-in.mjs";

// What the account page says about each purchase (amypellegrini/jazzjamweb#90): a row of
// public.account_purchases per plan, stored by public.sync_purchases() together with the
// entitlements, against the real migrations.
const T1 = "2026-12-30T10:00:00.000Z";
const T2 = "2026-12-30T10:00:05.000Z";
const T3 = "2026-12-30T10:00:10.000Z";
const NEXT_MONTH = "2027-01-30T10:00:00.000Z";
const HELD = [{ entitlement_id: "block_chords", product_id: "pri_course", expires_at: null }];
const COURSE = { entitlement_id: "block_chords", status: "active", ends_at: null };
const REFUNDED = { entitlement_id: "block_chords", status: "refunded", ends_at: null };
const MONTHLY = { entitlement_id: "all_access", status: "active", ends_at: NEXT_MONTH };
// By the names the Worker sends (worker/supabase.mjs), as PostgREST calls it.
const SYNC = `select public.sync_purchases(
  p_user_id => $1, p_environment => $2, p_as_of => $3, p_entitlements => $4, p_purchases => $5) as outcome`;

async function setup() {
  const standIn = await createSupabaseStandIn();
  const ann = await standIn.addUser("ann@example.com");
  const bob = await standIn.addUser("bob@example.com");
  const sync = async (user, purchases, { held = [], environment = "production", asOf = T1 } = {}) =>
    (await standIn.asService(SYNC, [user, environment, asOf, JSON.stringify(held), JSON.stringify(purchases)])).rows[0]
      .outcome;
  const shown = async (user, environment = "production") =>
    (
      await standIn.as(
        user,
        "select entitlement_id, status, ends_at from public.account_purchases where environment = $1 order by 1",
        [environment],
      )
    ).rows;
  return { ...standIn, ann, bob, sync, shown };
}

test("one sync stores the entitlements and what the account page says about them", async () => {
  const { ann, sync, shown, as } = await setup();

  assert.equal(await sync(ann, [COURSE, MONTHLY], { held: HELD }), "synced");

  assert.deepEqual(await shown(ann), [{ ...MONTHLY, ends_at: new Date(NEXT_MONTH) }, COURSE]);
  const { rows } = await as(ann, "select entitlement_id from public.entitlements");
  assert.deepEqual(rows, [{ entitlement_id: "block_chords" }]);
});

test("a later sync replaces what was stored, and removes what is no longer there", async () => {
  const { ann, sync, shown } = await setup();
  await sync(ann, [COURSE, MONTHLY]);

  await sync(ann, [{ ...MONTHLY, status: "cancelled" }], { asOf: T2 });

  assert.deepEqual(await shown(ann), [{ ...MONTHLY, status: "cancelled", ends_at: new Date(NEXT_MONTH) }]);
});

test("a refund stays until the plan is bought again, though later syncs do not mention it", async () => {
  const { ann, sync, shown } = await setup();
  await sync(ann, [COURSE]);
  await sync(ann, [REFUNDED], { asOf: T2 });
  await sync(ann, [], { asOf: T2 });
  assert.deepEqual(await shown(ann), [REFUNDED]);

  await sync(ann, [COURSE], { asOf: T3 });
  assert.deepEqual(await shown(ann), [COURSE]);
});

test("a refund that was not cancelled gives way to whatever RevenueCat says next", async () => {
  const { ann, sync, shown } = await setup();
  const renewing = { ...MONTHLY, status: "refunded_not_cancelled" };
  await sync(ann, [renewing]);
  assert.deepEqual(await shown(ann), [{ ...renewing, ends_at: new Date(NEXT_MONTH) }]);

  await sync(ann, [], { asOf: T2 });
  assert.deepEqual(await shown(ann), []);
});

test("a payment that failed can be stored with no date, and goes once RevenueCat stops saying so", async () => {
  const { ann, sync, shown } = await setup();
  for (const status of ["payment_failed", "unpaid"]) {
    await sync(ann, [{ ...MONTHLY, status, ends_at: null }]);
    assert.deepEqual(await shown(ann), [{ ...MONTHLY, status, ends_at: null }]);
  }
  await sync(ann, [], { asOf: T2 });
  assert.deepEqual(await shown(ann), []);
});

test("an older answer that lands late changes nothing", async () => {
  const { ann, sync, shown } = await setup();
  await sync(ann, [REFUNDED], { asOf: T2 });

  assert.equal(await sync(ann, [COURSE], { asOf: T1 }), "stale");

  assert.deepEqual(await shown(ann), [REFUNDED]);
});

test("sandbox and production are kept apart, refunds included", async () => {
  const { ann, sync, shown } = await setup();
  await sync(ann, [COURSE]);
  await sync(ann, [REFUNDED], { environment: "sandbox" });
  await sync(ann, [MONTHLY], { environment: "sandbox", asOf: T2 });

  assert.deepEqual(await shown(ann), [COURSE]);
  assert.deepEqual(
    (await shown(ann, "sandbox")).map((row) => row.status),
    ["active", "refunded"],
  );
});

test("an id with no account behind it stores nothing", async () => {
  const { sync, db } = await setup();
  assert.equal(await sync(randomUUID(), [COURSE]), "unknown_user");
  assert.deepEqual((await db.query("select * from public.account_purchases")).rows, []);
});

test("a student reads only their own purchases, and changes none", async () => {
  const { ann, bob, sync, shown, as } = await setup();
  await sync(ann, [COURSE]);
  await sync(bob, [MONTHLY]);

  assert.deepEqual(await shown(ann), [COURSE]);
  await assert.rejects(as(null, "select * from public.account_purchases"), /permission denied/);
  for (const user of [ann, null]) {
    for (const [sql, params] of [
      ["insert into public.account_purchases values ($1, 'production', 'x', 'active', null)", [ann]],
      ["update public.account_purchases set status = 'active' where user_id = $1", [ann]],
      ["delete from public.account_purchases where user_id = $1", [ann]],
      [SYNC, [ann, "production", T2, "[]", "[]"]],
    ]) {
      await assert.rejects(as(user, sql, params), /permission denied/, sql);
    }
  }
});

test("deleting an account deletes its purchases with it", async () => {
  const { ann, sync, db } = await setup();
  await sync(ann, [COURSE]);
  await db.query("delete from auth.users where id = $1", [ann]);
  assert.deepEqual((await db.query("select * from public.account_purchases")).rows, []);
});
