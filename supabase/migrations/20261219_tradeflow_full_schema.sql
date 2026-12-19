-- TRADEFLOW OS — Full Schema Pack migration 20261219

-- tabs 01-09 + legacy bridge




-- TRADEFLOW OS — legacy bridge (additive, no drops)
-- Rename shape-conflicting legacy tables so full schema can apply.
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='bots')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='bots' and column_name='bot_key')
  then alter table public.bots rename to bots_legacy_202610; end if;
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='bot_events')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='bot_events' and column_name='action')
  then alter table public.bot_events rename to bot_events_legacy_202610; end if;
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='station_sessions')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='station_sessions' and column_name='mode')
  then alter table public.station_sessions rename to station_sessions_legacy_202610; end if;
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='finance_dishes')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='finance_dishes' and column_name='week_start')
  then alter table public.finance_dishes rename to finance_dishes_legacy_202610; end if;
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='discipline_events')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='discipline_events' and column_name='trigger_type')
  then alter table public.discipline_events rename to discipline_events_legacy_202610; end if;
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='audit_log')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='audit_log' and column_name='actor')
  then alter table public.audit_log rename to audit_log_legacy_202610; end if;
end $$;

-- Extend legacy profiles toward full schema (keep rows)
alter table public.profiles add column if not exists avatar_initials text not null default '';
alter table public.profiles add column if not exists timezone text not null default 'Europe/London';
alter table public.profiles add column if not exists onboarding_step int not null default 0;





-- ============================================================
-- TRADEFLOW OS — 01 EXTENSIONS + ENUMS
-- Run first. Safe to re-run: extensions IF NOT EXISTS,
-- enums guarded by DO blocks.
-- ============================================================
create extension if not exists pgcrypto;      -- gen_random_uuid()
create extension if not exists pg_trgm;       -- fuzzy search on names/symbols

do $$ begin create type public.risk_profile as enum ('conservative','balanced','aggressive');
exception when duplicate_object then null; end $$;

do $$ begin create type public.journey_day as enum ('mon','tue','wed','thu','fri');
exception when duplicate_object then null; end $$;

do $$ begin create type public.journey_status as enum ('locked','current','complete','failed');
exception when duplicate_object then null; end $$;

do $$ begin create type public.bot_status as enum ('live','armed','ready','paused','killed');
exception when duplicate_object then null; end $$;

do $$ begin create type public.station_mode as enum ('off_air','live','killed');
exception when duplicate_object then null; end $$;

do $$ begin create type public.trade_side as enum ('buy','sell');
exception when duplicate_object then null; end $$;

do $$ begin create type public.trade_mode as enum ('paper','live');
exception when duplicate_object then null; end $$;

do $$ begin create type public.assessment_decision as enum ('go','no_go');
exception when duplicate_object then null; end $$;

do $$ begin create type public.subscription_plan as enum ('starter','pro','whale','hybrid');
exception when duplicate_object then null; end $$;

do $$ begin create type public.subscription_status as enum ('trialing','active','past_due','canceled');
exception when duplicate_object then null; end $$;

-- Shared updated_at helper (trigger wiring lives in 09)
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================
-- TRADEFLOW OS — 02 CORE + UPRM
-- profiles.id IS the auth user id. UPRM = memory layer that
-- powers "Welcome Back": timeline = what happened,
-- nudges = what should happen next.
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  -- avatar_initials: derive in app from display_name (first letters,
  -- upper-cased, max 2 chars). Stored so every surface renders the
  -- same initials without recomputing. Keep in sync on profile save.
  avatar_initials text not null default '' check (char_length(avatar_initials) <= 2),
  risk_profile public.risk_profile not null default 'balanced',
  timezone text not null default 'Europe/London',
  onboarding_step int not null default 0 check (onboarding_step >= 0),
  onboarding_complete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.uprm_timeline (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 60),
  day public.journey_day,
  task text,
  next_day public.journey_day,
  next_task text,
  message text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_uprm_timeline_user_created
  on public.uprm_timeline (user_id, created_at desc);
create index if not exists idx_uprm_timeline_user_event
  on public.uprm_timeline (user_id, event_type);

create table if not exists public.uprm_nudges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nudge_type text not null check (char_length(nudge_type) between 1 and 60),
  message text not null,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (dismissed_at is null or sent_at is null or dismissed_at >= sent_at)
);
create index if not exists idx_uprm_nudges_user_due
  on public.uprm_nudges (user_id, scheduled_for)
  where sent_at is null and dismissed_at is null;
create index if not exists idx_uprm_nudges_user_created
  on public.uprm_nudges (user_id, created_at desc);

-- ============================================================
-- TRADEFLOW OS — 03 FINANCE + ASSESSMENT + JOURNEY
-- Money rule: numeric(14,2) GBP, never float. Dish splits the
-- weekly pot; ledger is append-only truth; journey is Mon-Fri.
-- ============================================================

create table if not exists public.assessment_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  score_pct numeric(5,2) not null check (score_pct between 0 and 100),
  threshold_pct numeric(5,2) not null default 68 check (threshold_pct between 0 and 100),
  decision public.assessment_decision not null,
  -- regime: {"volatility":0-100,"trend":0-100,"liquidity":0-100,
  --          "sentiment":0-100,"momentum":0-100}
  regime jsonb not null default '{}'::jsonb,
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((decision = 'go' and score_pct >= threshold_pct)
      or (decision = 'no_go' and score_pct < threshold_pct))
);
create index if not exists idx_assessment_user_created
  on public.assessment_runs (user_id, created_at desc);

create table if not exists public.finance_dishes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  total_gbp numeric(14,2) not null default 50  check (total_gbp >= 0),
  simulator_gbp numeric(14,2) not null default 5  check (simulator_gbp >= 0),
  live_gbp numeric(14,2) not null default 35 check (live_gbp >= 0),
  daily_cap_gbp numeric(14,2) not null default 7  check (daily_cap_gbp >= 0),
  safety_gbp numeric(14,2) not null default 10 check (safety_gbp >= 0),
  week_start date not null default (date_trunc('week', now())::date),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start),
  check (simulator_gbp + live_gbp + safety_gbp <= total_gbp),
  check (daily_cap_gbp <= live_gbp)
);
create index if not exists idx_dishes_user_week
  on public.finance_dishes (user_id, week_start desc);

create table if not exists public.finance_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dish_id uuid references public.finance_dishes(id) on delete set null,
  entry_type text not null check (entry_type in
    ('deposit','simulator','live_trade','pnl','fee','safety_move','legacy_split','adjustment')),
  amount_gbp numeric(14,2) not null check (amount_gbp <> 0),
  balance_after numeric(14,2) not null,
  reference text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_ledger_user_created
  on public.finance_ledger (user_id, created_at desc);
create index if not exists idx_ledger_dish on public.finance_ledger (dish_id);

create table if not exists public.journey_weeks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null default (date_trunc('week', now())::date),
  -- 500 is the example default only; set per user/plan at creation.
  budget_gbp numeric(14,2) not null default 500 check (budget_gbp >= 0),
  target_gbp numeric(14,2) check (target_gbp is null or target_gbp >= 0),
  status public.journey_status not null default 'current',
  current_day public.journey_day not null default 'mon',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);
create index if not exists idx_journey_weeks_user_status
  on public.journey_weeks (user_id, status, week_start desc);

create table if not exists public.journey_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  journey_week_id uuid not null references public.journey_weeks(id) on delete cascade,
  day public.journey_day not null,
  status public.journey_status not null default 'locked',
  task text not null default '',
  completed_at timestamptz,
  proof jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (journey_week_id, day),
  check ((status = 'complete') = (completed_at is not null))
);
create index if not exists idx_journey_days_user_status
  on public.journey_days (user_id, status);
-- Mon-Fri chain is enforced in complete_journey_day() (tab 09):
-- a day cannot complete until the previous day is complete.

-- ============================================================
-- TRADEFLOW OS — 04 SIMULATOR + EXECUTION + GUARDIAN
-- Paper first. Live orders carry gate5 proof + cap usage.
-- Guardian threshold is one of 8 / 15 / 25 percent. No others.
-- ============================================================

create table if not exists public.simulator_trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 20),
  side public.trade_side not null,
  amount_gbp numeric(14,2) not null check (amount_gbp > 0),
  price numeric(20,8) not null check (price > 0),
  pnl_gbp numeric(14,2),
  status text not null default 'open' check (status in ('open','closed','canceled')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  discipline_proof boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'closed') = (closed_at is not null))
);
create index if not exists idx_sim_user_created
  on public.simulator_trades (user_id, created_at desc);
create index if not exists idx_sim_user_status
  on public.simulator_trades (user_id, status);

create table if not exists public.execution_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  exchange text not null check (exchange in ('binance','bybit','paper')),
  symbol text not null check (char_length(symbol) between 1 and 20),
  side public.trade_side not null,
  amount_gbp numeric(14,2) not null check (amount_gbp > 0),
  price numeric(20,8) check (price is null or price > 0),
  status text not null default 'pending'
    check (status in ('pending','submitted','filled','rejected','canceled','failed')),
  -- gate5: {"assessment":true,"dish":true,"cap":true,
  --         "guardian":true,"discipline":true} — all five before live.
  gate5 jsonb not null default '{}'::jsonb,
  cap_used_gbp numeric(14,2) not null default 0 check (cap_used_gbp >= 0),
  external_order_id text,
  mode public.trade_mode not null default 'paper',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (mode = 'paper' or exchange <> 'paper'),
  check (external_order_id is null or char_length(external_order_id) <= 120)
);
create unique index if not exists uq_orders_external
  on public.execution_orders (exchange, external_order_id)
  where external_order_id is not null;
create index if not exists idx_orders_user_created
  on public.execution_orders (user_id, created_at desc);
create index if not exists idx_orders_user_status
  on public.execution_orders (user_id, status);

create table if not exists public.portfolio_holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 20),
  quantity numeric(24,8) not null default 0 check (quantity >= 0),
  avg_price numeric(20,8) not null default 0 check (avg_price >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, symbol)
);
create index if not exists idx_holdings_user on public.portfolio_holdings (user_id);

create table if not exists public.guardian_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  threshold_pct int not null default 15 check (threshold_pct in (8,15,25)),
  safety_vault_gbp numeric(14,2) not null default 0 check (safety_vault_gbp >= 0),
  armed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.guardian_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in
    ('drawdown_warning','threshold_hit','kill_switch','vault_move','rearm')),
  drawdown_pct numeric(6,2) check (drawdown_pct is null or drawdown_pct >= 0),
  threshold_pct int check (threshold_pct is null or threshold_pct in (8,15,25)),
  action text not null default '',
  protected_gbp numeric(14,2) not null default 0 check (protected_gbp >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_guardian_events_user_created
  on public.guardian_events (user_id, created_at desc);

-- ============================================================
-- TRADEFLOW OS — 05 ELITE + COMMONWEALTH
-- elite_wallets = global pool of 100 (no user_id, service-role
-- writes only). user_elite_watchlist = personal top 10.
-- ============================================================

create table if not exists public.elite_wallets (
  id uuid primary key default gen_random_uuid(),
  wallet_address text not null unique check (char_length(wallet_address) between 26 and 64),
  chain text not null default 'ethereum',
  score numeric(6,2) not null default 0 check (score between 0 and 100),
  win_rate numeric(5,2) check (win_rate is null or win_rate between 0 and 100),
  pnl_30d numeric(16,2),
  active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_elite_wallets_score
  on public.elite_wallets (active, score desc);

create table if not exists public.elite_signals (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.elite_wallets(id) on delete cascade,
  symbol text not null check (char_length(symbol) between 1 and 20),
  side public.trade_side not null,
  amount numeric(24,8) check (amount is null or amount > 0),
  tx_hash text not null unique check (char_length(tx_hash) between 10 and 128),
  signal_at timestamptz not null default now(),
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_elite_signals_wallet_time
  on public.elite_signals (wallet_id, signal_at desc);
create index if not exists idx_elite_signals_time
  on public.elite_signals (signal_at desc);

create table if not exists public.user_elite_watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id uuid not null references public.elite_wallets(id) on delete cascade,
  rank int not null check (rank between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, wallet_id),
  unique (user_id, rank)
);
create index if not exists idx_watchlist_user_rank
  on public.user_elite_watchlist (user_id, rank);

create table if not exists public.commonwealth_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tribe_name text not null check (char_length(tribe_name) between 1 and 60),
  role text not null default 'member' check (role in ('member','mentor','lead')),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, tribe_name)
);
create index if not exists idx_commonwealth_tribe
  on public.commonwealth_members (tribe_name);
create index if not exists idx_commonwealth_user
  on public.commonwealth_members (user_id);

-- ============================================================
-- TRADEFLOW OS — 06 LEGACY + DISCIPLINE + BOTS + STATION
-- Legacy split: 40 reinvest / 30 smile / 20 HMRC / 10 vault.
-- Vault unlocks +90 days. Bots are personal: user_id required.
-- ============================================================

create table if not exists public.legacy_splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  gross_gbp numeric(14,2) not null check (gross_gbp > 0),
  reinvest_gbp numeric(14,2) not null check (reinvest_gbp >= 0),
  smile_gbp numeric(14,2) not null check (smile_gbp >= 0),
  hmrc_gbp numeric(14,2) not null check (hmrc_gbp >= 0),
  vault_gbp numeric(14,2) not null check (vault_gbp >= 0),
  vault_unlock_at timestamptz not null default (now() + interval '90 days'),
  split_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Parts must sum to gross (1p rounding tolerance). Use
  -- calculate_legacy_split() in tab 09 to produce exact parts.
  check (abs((reinvest_gbp + smile_gbp + hmrc_gbp + vault_gbp) - gross_gbp) <= 0.01)
);
create index if not exists idx_legacy_user_created
  on public.legacy_splits (user_id, created_at desc);

create table if not exists public.discipline_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trigger_type text not null check (trigger_type in ('tilt','fomo','revenge','overtrading')),
  score int not null default 0 check (score between 0 and 100),
  cooldown_until timestamptz,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_discipline_user_created
  on public.discipline_events (user_id, created_at desc);
create index if not exists idx_discipline_cooldown
  on public.discipline_events (user_id, cooldown_until)
  where cooldown_until is not null;

create table if not exists public.bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  slug text not null check (slug in
    ('eyes-boat','execution','guardian','uprm','simulator','legacy','discipline','journey')),
  name text not null,
  status public.bot_status not null default 'ready',
  last_action text not null default '',
  last_fired_at timestamptz,
  next_run_at timestamptz,
  fired_count bigint not null default 0 check (fired_count >= 0),
  pnl_gbp numeric(14,2) not null default 0,
  health int not null default 100 check (health between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, slug)
);
create index if not exists idx_bots_user_status on public.bots (user_id, status);

create table if not exists public.bot_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bot_id uuid not null references public.bots(id) on delete cascade,
  event_type text not null check (event_type in ('fire','kill','arm','pause','error')),
  source text not null default 'api' check (source in ('floater','key','api')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_bot_events_user_created
  on public.bot_events (user_id, created_at desc);
create index if not exists idx_bot_events_bot on public.bot_events (bot_id, created_at desc);

create table if not exists public.station_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode public.station_mode not null default 'off_air',
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  kill_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists idx_station_user_created
  on public.station_sessions (user_id, created_at desc);
-- One live session per user, enforced by the database:
create unique index if not exists uq_station_one_live
  on public.station_sessions (user_id) where mode = 'live' and ended_at is null;

-- ============================================================
-- TRADEFLOW OS — 07 BILLING + AUDIT + KEY VAULT META
-- api_keys_vault_meta stores METADATA ONLY. NEVER store a
-- secret in plain text in Postgres. Secrets live in server
-- env / encrypted vault on the server, referenced by label.
-- ============================================================

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan public.subscription_plan not null default 'starter',
  status public.subscription_status not null default 'trialing',
  stripe_customer_id text,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  hybrid_opt_in boolean not null default false,
  performance_fee_cap_gbp numeric(14,2) not null default 299
    check (performance_fee_cap_gbp >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (plan = 'hybrid' or hybrid_opt_in = false)
);
create index if not exists idx_subs_user_status
  on public.subscriptions (user_id, status);
create index if not exists idx_subs_customer
  on public.subscriptions (stripe_customer_id);

create table if not exists public.billing_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  stripe_event_id text not null unique,
  event_type text not null,
  raw jsonb not null default '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_billing_user_created
  on public.billing_events (user_id, created_at desc);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  actor text not null default 'user' check (actor in ('user','bot','system','admin','webhook')),
  action text not null,
  entity text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  ip_hash text,  -- hashed only, never a raw IP
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_audit_user_created
  on public.audit_log (user_id, created_at desc);
create index if not exists idx_audit_entity
  on public.audit_log (entity, entity_id);

create table if not exists public.api_keys_vault_meta (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('binance','bybit','alchemy','moralis')),
  key_label text not null check (char_length(key_label) between 1 and 60),
  last4 text check (last4 is null or char_length(last4) = 4),
  is_paper boolean not null default true,
  connected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider, key_label)
  -- NO secret column exists on purpose. Do not add one.
);
create index if not exists idx_vault_meta_user
  on public.api_keys_vault_meta (user_id, provider);

-- ============================================================
-- TRADEFLOW OS — 08 ROW LEVEL SECURITY
-- Browser uses the PUBLISHABLE key + RLS: every personal row
-- is visible only where auth.uid() = user_id.
-- Server uses the SECRET key: it bypasses RLS, so it must
-- NEVER ship to the browser, git, logs, or screenshots.
-- No policy = denied. That is how service-role-only writes work.
-- ============================================================

-- 1) Enable RLS on every table in the system
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','uprm_timeline','uprm_nudges','assessment_runs',
    'finance_dishes','finance_ledger','journey_weeks','journey_days',
    'simulator_trades','execution_orders','portfolio_holdings',
    'guardian_settings','guardian_events','elite_wallets','elite_signals',
    'user_elite_watchlist','commonwealth_members','legacy_splits',
    'discipline_events','bots','bot_events','station_sessions',
    'subscriptions','billing_events','audit_log','api_keys_vault_meta'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- 2) Personal tables: full CRUD on own rows only
do $$
declare t text;
begin
  foreach t in array array[
    'uprm_timeline','uprm_nudges','assessment_runs','finance_dishes',
    'finance_ledger','journey_weeks','journey_days','simulator_trades',
    'execution_orders','portfolio_holdings','guardian_settings',
    'guardian_events','user_elite_watchlist','commonwealth_members',
    'legacy_splits','discipline_events','bots','bot_events',
    'station_sessions','api_keys_vault_meta'
  ] loop
    execute format('drop policy if exists %I on public.%I', t||'_select_own', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t||'_update_own', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete_own', t);
    execute format(
      'create policy %I on public.%I for select to authenticated using (auth.uid() = user_id)',
      t||'_select_own', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (auth.uid() = user_id)',
      t||'_insert_own', t);
    execute format(
      'create policy %I on public.%I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t||'_update_own', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (auth.uid() = user_id)',
      t||'_delete_own', t);
  end loop;
end $$;

-- 3) profiles: keyed by id, not user_id
drop policy if exists profiles_select_own on public.profiles;
drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
drop policy if exists profiles_delete_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (auth.uid() = id);
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check (auth.uid() = id);
create policy profiles_update_own on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy profiles_delete_own on public.profiles
  for delete to authenticated using (auth.uid() = id);

-- 4) subscriptions: read own; writes come from billing webhooks
--    on the server (secret key). No browser write policy.
drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own on public.subscriptions
  for select to authenticated using (auth.uid() = user_id);

-- 5) Elite pool: authenticated can READ the global 100 + signals.
--    No insert/update/delete policy = writes denied for anon and
--    authenticated; only the server secret key can write.
drop policy if exists elite_wallets_select_auth on public.elite_wallets;
create policy elite_wallets_select_auth on public.elite_wallets
  for select to authenticated using (true);
drop policy if exists elite_signals_select_auth on public.elite_signals;
create policy elite_signals_select_auth on public.elite_signals
  for select to authenticated using (true);

-- 6) billing_events + audit_log: read own, insert server-only.
drop policy if exists billing_events_select_own on public.billing_events;
create policy billing_events_select_own on public.billing_events
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists audit_log_select_own on public.audit_log;
create policy audit_log_select_own on public.audit_log
  for select to authenticated using (auth.uid() = user_id);

-- Result: anon sees nothing anywhere. Authenticated sees only
-- own rows + the elite pool. Secret key (server only) bypasses.

-- ============================================================
-- TRADEFLOW OS — 09 TRIGGERS + FUNCTIONS + VIEWS
-- All functions are security definer with a pinned search_path
-- and re-check auth.uid() where a user calls them directly.
-- ============================================================

-- updated_at trigger on every table that has the column
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','uprm_timeline','uprm_nudges','assessment_runs',
    'finance_dishes','finance_ledger','journey_weeks','journey_days',
    'simulator_trades','execution_orders','portfolio_holdings',
    'guardian_settings','guardian_events','elite_wallets','elite_signals',
    'user_elite_watchlist','commonwealth_members','legacy_splits',
    'discipline_events','bots','bot_events','station_sessions',
    'subscriptions','billing_events','audit_log','api_keys_vault_meta'
  ] loop
    execute format('drop trigger if exists trg_%I_updated on public.%I', t, t);
    execute format(
      'create trigger trg_%I_updated before update on public.%I
       for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- Seed the 8 personal bots for one user (idempotent)
create or replace function public.seed_user_bots(p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.bots (user_id, slug, name, status) values
    (p_user_id,'eyes-boat','Eyes Boat','ready'),
    (p_user_id,'execution','Execution','ready'),
    (p_user_id,'guardian','Guardian','armed'),
    (p_user_id,'uprm','UPRM','ready'),
    (p_user_id,'simulator','Simulator','ready'),
    (p_user_id,'legacy','Legacy','ready'),
    (p_user_id,'discipline','Discipline','ready'),
    (p_user_id,'journey','Journey','ready')
  on conflict (user_id, slug) do nothing;
end;
$$;

-- New auth user -> profile + guardian + 8 bots + welcome timeline
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_initials)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name',''),
    upper(left(coalesce(new.raw_user_meta_data->>'display_name','TF'),2))
  ) on conflict (id) do nothing;

  insert into public.guardian_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;

  perform public.seed_user_bots(new.id);

  insert into public.uprm_timeline (user_id, event_type, day, task, next_day, next_task, message)
  values (new.id,'welcome','mon','Set up your dish','tue','Run your first assessment',
          'Welcome to TradeFlow OS. Your vault is ready.');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Complete a journey day: previous day must be complete first.
-- Unlocks the next day and writes the UPRM timeline entry.
create or replace function public.complete_journey_day(
  p_user_id uuid, p_week_id uuid, p_day public.journey_day)
returns public.journey_days
language plpgsql security definer set search_path = public as $$
declare
  v_prev public.journey_day;
  v_next public.journey_day;
  v_row public.journey_days;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'not your journey';
  end if;
  v_prev := case p_day when 'tue' then 'mon' when 'wed' then 'tue'
                       when 'thu' then 'wed' when 'fri' then 'thu' end;
  v_next := case p_day when 'mon' then 'tue' when 'tue' then 'wed'
                       when 'wed' then 'thu' when 'thu' then 'fri' end;

  if v_prev is not null and not exists (
    select 1 from public.journey_days
    where journey_week_id = p_week_id and user_id = p_user_id
      and day = v_prev and status = 'complete'
  ) then
    raise exception 'previous day % must be complete first', v_prev;
  end if;

  update public.journey_days
     set status = 'complete', completed_at = now()
   where journey_week_id = p_week_id and user_id = p_user_id and day = p_day
   returning * into v_row;
  if v_row.id is null then raise exception 'journey day not found'; end if;

  if v_next is not null then
    update public.journey_days set status = 'current'
     where journey_week_id = p_week_id and user_id = p_user_id
       and day = v_next and status = 'locked';
    update public.journey_weeks set current_day = v_next where id = p_week_id;
  else
    update public.journey_weeks set status = 'complete' where id = p_week_id;
  end if;

  insert into public.uprm_timeline
    (user_id, event_type, day, task, next_day, message)
  values (p_user_id,'journey_complete',p_day,v_row.task,v_next,
          'Day complete. Chain intact.');
  return v_row;
end;
$$;

-- Fire a bot: count it, log it, return the bot row
create or replace function public.fire_bot(
  p_user_id uuid, p_slug text, p_source text default 'api')
returns public.bots
language plpgsql security definer set search_path = public as $$
declare v_bot public.bots;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'not your bot';
  end if;
  update public.bots
     set fired_count = fired_count + 1, last_fired_at = now(),
         last_action = 'fired via ' || p_source
   where user_id = p_user_id and slug = p_slug
     and status in ('live','armed','ready')
   returning * into v_bot;
  if v_bot.id is null then
    raise exception 'bot % not fireable (missing, paused or killed)', p_slug;
  end if;
  insert into public.bot_events (user_id, bot_id, event_type, source)
  values (p_user_id, v_bot.id, 'fire', p_source);
  return v_bot;
end;
$$;

-- Kill switch: pause every bot except Guardian (stays armed),
-- kill the station, log guardian event + timeline.
create or replace function public.kill_switch(p_user_id uuid, p_reason text default 'manual')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'not your station';
  end if;
  update public.bots set status = 'paused', last_action = 'kill switch'
   where user_id = p_user_id and slug <> 'guardian';
  update public.bots set status = 'armed', last_action = 'guardian holding'
   where user_id = p_user_id and slug = 'guardian';
  update public.guardian_settings set armed = true where user_id = p_user_id;
  update public.station_sessions
     set mode = 'killed', ended_at = now(), kill_reason = p_reason
   where user_id = p_user_id and ended_at is null;
  insert into public.guardian_events (user_id, event_type, action)
  values (p_user_id,'kill_switch','All bots paused. Guardian armed. Reason: ' || p_reason);
  insert into public.uprm_timeline (user_id, event_type, message, metadata)
  values (p_user_id,'kill_switch','Kill switch fired. Capital protected.',
          jsonb_build_object('reason', p_reason));
end;
$$;

-- Go live: open a station session and arm the fleet
create or replace function public.go_live(p_user_id uuid)
returns public.station_sessions
language plpgsql security definer set search_path = public as $$
declare v_session public.station_sessions;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then
    raise exception 'not your station';
  end if;
  update public.station_sessions set ended_at = now()
   where user_id = p_user_id and ended_at is null;
  insert into public.station_sessions (user_id, mode)
  values (p_user_id,'live') returning * into v_session;
  update public.bots set status = 'armed'
   where user_id = p_user_id and status in ('ready','paused');
  insert into public.uprm_timeline (user_id, event_type, message)
  values (p_user_id,'go_live','Station live. Fleet armed.');
  return v_session;
end;
$$;

-- Legacy split calculator: 40/30/20/10 with exact penny rounding
-- (remainder lands in reinvest so parts always sum to gross).
create or replace function public.calculate_legacy_split(p_gross numeric)
returns table (reinvest_gbp numeric, smile_gbp numeric,
               hmrc_gbp numeric, vault_gbp numeric, vault_unlock_at timestamptz)
language sql immutable as $$
  select
    p_gross - round(p_gross*0.30,2) - round(p_gross*0.20,2) - round(p_gross*0.10,2),
    round(p_gross*0.30,2), round(p_gross*0.20,2), round(p_gross*0.10,2),
    now() + interval '90 days';
$$;
-- Usage:
-- insert into public.legacy_splits
--   (user_id,gross_gbp,reinvest_gbp,smile_gbp,hmrc_gbp,vault_gbp,vault_unlock_at)
-- select auth.uid(), 1000, s.* from public.calculate_legacy_split(1000) s;

-- ================= VIEWS (security_invoker: RLS still applies) ====
create or replace view public.v_welcome_back
with (security_invoker = true) as
select distinct on (user_id)
  user_id, event_type, day, task, next_day, next_task, message, created_at
from public.uprm_timeline
order by user_id, created_at desc;

create or replace view public.v_bot_monitor
with (security_invoker = true) as
select user_id, slug, name, status, last_action, last_fired_at,
       next_run_at, fired_count, pnl_gbp, health
from public.bots;

create or replace view public.v_journey_progress
with (security_invoker = true) as
select w.user_id, w.id as journey_week_id, w.week_start, w.current_day,
       w.status as week_status,
       count(d.id) filter (where d.status = 'complete') as days_complete,
       count(d.id) as days_total
from public.journey_weeks w
left join public.journey_days d on d.journey_week_id = w.id
group by w.user_id, w.id, w.week_start, w.current_day, w.status;

create or replace view public.v_daily_cap_usage
with (security_invoker = true) as
select user_id, date_trunc('day', created_at)::date as day,
       sum(cap_used_gbp) as cap_used_gbp, count(*) as orders
from public.execution_orders
where mode = 'live'
group by user_id, date_trunc('day', created_at)::date;

create or replace view public.v_portfolio_summary
with (security_invoker = true) as
select user_id, count(*) as positions,
       sum(quantity * avg_price) as cost_basis_gbp
from public.portfolio_holdings
group by user_id;