-- TradeFlow Admin Command OS
-- Backup gate PASS assumed. Rollback: drop new tables/functions/types added below
-- (do not drop shared tfc_*/captain_*). To rollback enum values is irreversible —
-- leave admin_bonus/voucher values if already used.

-- ---------- ledger types for bonus / voucher ----------
alter type public.tfc_ledger_type add value if not exists 'admin_bonus';
alter type public.tfc_ledger_type add value if not exists 'voucher';

-- ---------- support tickets ----------
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'general'
    check (category in ('top_up','trading_hang','wallet','bot_tier','payment','general')),
  priority text not null default 'normal'
    check (priority in ('critical','high','normal')),
  subject text not null,
  message text not null default '',
  status text not null default 'open'
    check (status in ('open','in_progress','escalated','resolved')),
  assigned_admin text,
  probable_cause text,
  suggested_answer text,
  internal_note text,
  user_visible_reply text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists idx_support_tickets_status_created
  on public.support_tickets (status, created_at desc);
create index if not exists idx_support_tickets_user
  on public.support_tickets (user_id, created_at desc);

-- ---------- admin audit ----------
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null,
  admin_mode text not null default 'member'
    check (admin_mode in ('member','captain')),
  action text not null,
  target_type text,
  target_id text,
  before jsonb not null default '{}'::jsonb,
  after jsonb not null default '{}'::jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_audit_created
  on public.admin_audit_log (created_at desc);

-- ---------- vouchers ----------
create table if not exists public.coin_vouchers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  amount_tfc numeric(14,2) not null check (amount_tfc > 0),
  expires_at timestamptz,
  max_uses int not null default 1 check (max_uses > 0),
  used_count int not null default 0 check (used_count >= 0),
  campaign text,
  reason text,
  created_by text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.coin_vouchers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_tfc numeric(14,2) not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  unique (voucher_id, user_id)
);
create index if not exists idx_voucher_redemptions_user
  on public.voucher_redemptions (user_id, created_at desc);

-- ---------- admin alerts / monitor ----------
create table if not exists public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  severity text not null check (severity in ('critical','warning','info')),
  title text not null,
  detail text not null default '',
  suggested_action text,
  source text not null default 'monitor',
  metadata jsonb not null default '{}'::jsonb,
  acknowledged_at timestamptz,
  acknowledged_by text,
  created_at timestamptz not null default now()
);
create index if not exists idx_admin_alerts_open
  on public.admin_alerts (created_at desc)
  where acknowledged_at is null;

-- ---------- system settings (kill switches) ----------
create table if not exists public.system_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

insert into public.system_settings (key, value)
values ('pause_new_fire', '{"paused":false}'::jsonb)
on conflict (key) do nothing;

-- ---------- refund requests (admin approval before Stripe refund) ----------
create table if not exists public.tfc_refund_requests (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.tfc_purchases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','refunded')),
  reason text,
  admin_email text,
  decision_reason text,
  stripe_refund_id text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists idx_tfc_refund_requests_status
  on public.tfc_refund_requests (status, created_at desc);

-- credit_tfc_admin_grant lives in 20261221180100 (after enum commit).

-- ---------- RLS (owner read for tickets; admin via service role only) ----------
alter table public.support_tickets enable row level security;
alter table public.admin_audit_log enable row level security;
alter table public.coin_vouchers enable row level security;
alter table public.voucher_redemptions enable row level security;
alter table public.admin_alerts enable row level security;
alter table public.system_settings enable row level security;
alter table public.tfc_refund_requests enable row level security;

drop policy if exists support_tickets_owner_select on public.support_tickets;
create policy support_tickets_owner_select on public.support_tickets
  for select using (auth.uid() = user_id);

drop policy if exists support_tickets_owner_insert on public.support_tickets;
create policy support_tickets_owner_insert on public.support_tickets
  for insert with check (auth.uid() = user_id);

drop policy if exists voucher_redemptions_owner_select on public.voucher_redemptions;
create policy voucher_redemptions_owner_select on public.voucher_redemptions
  for select using (auth.uid() = user_id);

-- No direct client policies for admin_audit_log / admin_alerts / system_settings / coin_vouchers
-- / tfc_refund_requests — service role after server-side admin auth only.
