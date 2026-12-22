-- Captain wallet model v2: £1=100 TFC, packs 10/20/49/99/299, tier + demo TFC.
-- Backup gate PASS required before apply.

alter table public.tfc_wallets
  add column if not exists tier text
    check (tier is null or tier in ('starter','pro','elite'));

alter table public.tfc_wallets
  add column if not exists demo_available_tfc numeric(14,2) not null default 0
    check (demo_available_tfc >= 0);

alter table public.tfc_purchases
  add column if not exists tier text
    check (tier is null or tier in ('starter','pro','elite'));

alter table public.tfc_purchases drop constraint if exists tfc_purchases_pack_gbp_check;
alter table public.tfc_purchases drop constraint if exists tfc_purchases_tfc_amount_check;

-- Allow legacy prototype packs (10/20/30/50 @ 1:1) plus Captain model packs.
alter table public.tfc_purchases
  add constraint tfc_purchases_pack_gbp_check
  check (pack_gbp in (10, 20, 30, 50, 49, 99, 299));

alter table public.tfc_purchases
  add constraint tfc_purchases_tfc_amount_check
  check (tfc_amount in (10, 20, 30, 50, 1000, 2000, 4900, 9900, 29900));

drop view if exists public.v_tfc_wallet;
create view public.v_tfc_wallet as
select
  user_id,
  available_tfc,
  held_tfc,
  demo_available_tfc,
  tier,
  currency,
  updated_at
from public.tfc_wallets;

create or replace function public.credit_tfc_purchase(
  p_user_id uuid,
  p_amount numeric,
  p_stripe_event_id text,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
)
returns public.tfc_wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wallet public.tfc_wallets;
  v_tier text;
begin
  if exists (select 1 from public.tfc_ledger where idempotency_key = p_idempotency_key) then
    select * into v_wallet from public.tfc_wallets where user_id = p_user_id;
    return v_wallet;
  end if;

  v_tier := nullif(trim(both from coalesce(p_metadata->>'tier', '')), '');
  if v_tier is not null and v_tier not in ('starter','pro','elite') then
    v_tier := null;
  end if;

  insert into public.tfc_wallets (user_id) values (p_user_id)
  on conflict (user_id) do nothing;

  update public.tfc_wallets
     set available_tfc = available_tfc + p_amount,
         tier = coalesce(v_tier, tier),
         updated_at = now()
   where user_id = p_user_id
  returning * into v_wallet;

  insert into public.tfc_ledger
    (user_id, type, amount_tfc, balance_after, stripe_event_id, idempotency_key, metadata)
  values
    (p_user_id, 'purchase', p_amount, v_wallet.available_tfc, p_stripe_event_id, p_idempotency_key,
     coalesce(p_metadata, '{}'::jsonb));

  perform public.captain_write_timeline(p_user_id, 'tfc_purchase',
    format('TFC credited: %s', p_amount),
    jsonb_build_object('amount', p_amount, 'tier', v_tier));

  return v_wallet;
end;
$$;
