-- What the account page tells a student about each purchase made on jazzjam.app
-- (amypellegrini/jazzjamweb#90): one row per plan, by the entitlement it grants. Only for
-- showing: what an account may open is public.entitlements, which says nothing about a
-- cancellation and drops what was refunded. Both are copied from the same RevenueCat answer.
create table public.account_purchases (
  user_id uuid not null references auth.users (id) on delete cascade,
  environment text not null check (environment in ('production', 'sandbox')),
  entitlement_id text not null,
  status text not null check (
    status in ('active', 'cancelled', 'payment_failed', 'unpaid', 'refunded', 'refunded_not_cancelled')
  ),
  -- The date to show: when a subscription renews, or when access stops. null: no end, or not known.
  ends_at timestamptz,
  primary key (user_id, environment, entitlement_id)
);

alter table public.account_purchases enable row level security;

create policy "Students see their own purchases"
  on public.account_purchases for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.account_purchases from anon, authenticated;
grant select on public.account_purchases to authenticated;
grant select, insert, update, delete on public.account_purchases to service_role;

-- public.sync_entitlements(), and in the same transaction the account's purchases for that
-- environment, from p_purchases: a JSON array of { entitlement_id, status, ends_at }. Same
-- answers; anything but 'synced' changes nothing. A refund stays until the plan is bought again,
-- because RevenueCat stops listing a refunded one-time purchase and later answers are silent
-- about it. sync_entitlements() itself is unchanged: the Worker live during a deploy calls it.
create function public.sync_purchases(
  p_user_id uuid,
  p_environment text,
  p_as_of timestamptz,
  p_entitlements jsonb,
  p_purchases jsonb
) returns text
language plpgsql
set search_path = ''
as $$
declare
  outcome text := public.sync_entitlements(p_user_id, p_environment, p_as_of, p_entitlements);
begin
  if outcome <> 'synced' then
    return outcome;
  end if;

  delete from public.account_purchases as stored
  where stored.user_id = p_user_id
    and stored.environment = p_environment
    and (
      stored.status <> 'refunded'
      or stored.entitlement_id in (
        select bought.entitlement_id from jsonb_to_recordset(p_purchases) as bought (entitlement_id text)
      )
    );
  insert into public.account_purchases (user_id, environment, entitlement_id, status, ends_at)
  select p_user_id, p_environment, bought.entitlement_id, bought.status, bought.ends_at
  from jsonb_to_recordset(p_purchases)
    as bought (entitlement_id text, status text, ends_at timestamptz);
  return 'synced';
end;
$$;

-- Every role may call a new function unless told otherwise.
revoke execute on function public.sync_purchases(uuid, text, timestamptz, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.sync_purchases(uuid, text, timestamptz, jsonb, jsonb) to service_role;
