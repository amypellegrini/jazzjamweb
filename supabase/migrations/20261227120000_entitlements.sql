-- What each account has paid for (amypellegrini/jazzjamweb#89): one row per entitlement the
-- student holds, by its RevenueCat identifier ('block_chords' for the lifetime course,
-- 'all_access' for the subscription; docs/billing-setup.md). RevenueCat is the record of
-- purchases and this is a copy of its answer, which the Worker takes on every webhook event and
-- on every sign-in. An entitlement with no row, or past its expires_at, is not held.
--
-- environment keeps Paddle's sandbox purchases apart from real ones: both reach this database,
-- and only 'production' rows count on jazzjam.app. Identifiers are not checked here, so a new
-- entitlement in RevenueCat never needs a migration.
create table public.entitlements (
  user_id uuid not null references auth.users (id) on delete cascade,
  environment text not null check (environment in ('production', 'sandbox')),
  entitlement_id text not null,
  product_id text,
  expires_at timestamptz, -- null: it never expires
  primary key (user_id, environment, entitlement_id)
);

-- When RevenueCat gave the answer each account's rows were copied from. Two events close
-- together are answered at the same time and can be stored in either order; this is what stops
-- the older answer from undoing the newer one. Kept even when the account holds nothing.
create table public.entitlement_syncs (
  user_id uuid not null references auth.users (id) on delete cascade,
  environment text not null check (environment in ('production', 'sandbox')),
  as_of timestamptz not null,
  primary key (user_id, environment)
);

-- A student reads their own entitlements and changes none. The sync times are nobody's to read.
alter table public.entitlements enable row level security;
alter table public.entitlement_syncs enable row level security;

create policy "Students see their own entitlements"
  on public.entitlements for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.entitlements from anon, authenticated;
revoke all on public.entitlement_syncs from anon, authenticated;
grant select on public.entitlements to authenticated;

-- Written out, since Supabase is dropping its automatic grants to service_role too.
grant select, insert, update, delete on public.entitlements to service_role;
grant select, insert, update, delete on public.entitlement_syncs to service_role;

-- Makes an account's rows for one environment exactly p_entitlements, a JSON array of
-- { entitlement_id, product_id, expires_at }, in one transaction. Answers 'synced'; 'stale' when
-- a newer answer is already stored; 'unknown_user' when the id has no account, such as one
-- deleted since the purchase. Only the Worker calls it, with the project's secret key.
create function public.sync_entitlements(
  p_user_id uuid,
  p_environment text,
  p_as_of timestamptz,
  p_entitlements jsonb
) returns text
language plpgsql
set search_path = ''
as $$
begin
  -- Also takes the row's lock, so two syncs of one account go one after the other.
  insert into public.entitlement_syncs as latest (user_id, environment, as_of)
  values (p_user_id, p_environment, p_as_of)
  on conflict (user_id, environment) do update set as_of = excluded.as_of
    where latest.as_of <= excluded.as_of;
  if not found then
    return 'stale';
  end if;

  delete from public.entitlements where user_id = p_user_id and environment = p_environment;
  insert into public.entitlements (user_id, environment, entitlement_id, product_id, expires_at)
  select p_user_id, p_environment, held.entitlement_id, held.product_id, held.expires_at
  from jsonb_to_recordset(p_entitlements)
    as held (entitlement_id text, product_id text, expires_at timestamptz);
  return 'synced';
exception
  when foreign_key_violation then
    return 'unknown_user';
end;
$$;

-- Every role may call a new function unless told otherwise.
revoke execute on function public.sync_entitlements(uuid, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.sync_entitlements(uuid, text, timestamptz, jsonb) to service_role;
