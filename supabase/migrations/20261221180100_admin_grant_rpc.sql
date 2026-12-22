-- Depends on 20261221180000 (enum values admin_bonus / voucher committed).
-- Rollback: drop function public.credit_tfc_admin_grant;

create or replace function public.credit_tfc_admin_grant(
  p_user_id uuid,
  p_amount numeric,
  p_ledger_type text,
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
  v_type public.tfc_ledger_type;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount';
  end if;
  if p_ledger_type not in ('admin_bonus', 'voucher', 'adjustment') then
    raise exception 'invalid_ledger_type';
  end if;
  v_type := p_ledger_type::public.tfc_ledger_type;

  if exists (select 1 from public.tfc_ledger where idempotency_key = p_idempotency_key) then
    select * into v_wallet from public.tfc_wallets where user_id = p_user_id;
    return v_wallet;
  end if;

  insert into public.tfc_wallets (user_id) values (p_user_id)
  on conflict (user_id) do nothing;

  update public.tfc_wallets
     set available_tfc = available_tfc + p_amount,
         updated_at = now()
   where user_id = p_user_id
  returning * into v_wallet;

  insert into public.tfc_ledger
    (user_id, type, amount_tfc, balance_after, idempotency_key, metadata)
  values
    (p_user_id, v_type, p_amount, v_wallet.available_tfc, p_idempotency_key,
     coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('non_withdrawable', true));

  return v_wallet;
end;
$$;

revoke all on function public.credit_tfc_admin_grant(uuid, numeric, text, text, jsonb) from public;
grant execute on function public.credit_tfc_admin_grant(uuid, numeric, text, text, jsonb) to service_role;
