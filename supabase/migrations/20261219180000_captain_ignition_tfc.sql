-- Captain Ignition + TFC Wallet (TradeFlow OS)
-- Apply ONLY after verified backup/PITR. RLS owner-only on all new tables.

-- ---------- enums ----------
do $$ begin
  create type public.tfc_ledger_type as enum (
    'purchase','hold','release','spend','refund','adjustment'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tfc_purchase_status as enum ('pending','paid','failed','refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tfc_hold_type as enum ('simulator','journey','safety');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.tfc_hold_status as enum ('active','released','cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.captain_journey_status as enum ('active','paused','completed','abandoned');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.captain_market as enum ('crypto','forex','indices','scan');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.captain_stage as enum (
    'ignition','market_scan','simulation','assessment','tfc_holds',
    'monday','tuesday','wednesday','thursday','friday','legacy_uprm'
  );
exception when duplicate_object then null; end $$;

-- ---------- tables ----------
create table if not exists public.tfc_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  available_tfc numeric(14,2) not null default 0 check (available_tfc >= 0),
  held_tfc numeric(14,2) not null default 0 check (held_tfc >= 0),
  currency text not null default 'GBP' check (currency = 'GBP'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tfc_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type public.tfc_ledger_type not null,
  amount_tfc numeric(14,2) not null check (amount_tfc <> 0),
  balance_after numeric(14,2) not null,
  reference_type text,
  reference_id uuid,
  stripe_event_id text,
  idempotency_key text unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_tfc_ledger_user_created
  on public.tfc_ledger (user_id, created_at desc);
create unique index if not exists idx_tfc_ledger_stripe_event
  on public.tfc_ledger (stripe_event_id) where stripe_event_id is not null;

create table if not exists public.tfc_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_gbp numeric(14,2) not null check (pack_gbp in (10,20,30,50)),
  tfc_amount numeric(14,2) not null check (tfc_amount in (10,20,30,50)),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  status public.tfc_purchase_status not null default 'pending',
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists idx_tfc_purchases_user on public.tfc_purchases (user_id, created_at desc);

create table if not exists public.tfc_holds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  journey_id uuid not null,
  hold_type public.tfc_hold_type not null,
  amount_tfc numeric(14,2) not null check (amount_tfc > 0),
  released_tfc numeric(14,2) not null default 0 check (released_tfc >= 0),
  status public.tfc_hold_status not null default 'active',
  created_at timestamptz not null default now()
);
create index if not exists idx_tfc_holds_journey on public.tfc_holds (journey_id);

create table if not exists public.captain_journeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status public.captain_journey_status not null default 'active',
  market public.captain_market,
  amount_gbp numeric(14,2) check (amount_gbp is null or amount_gbp >= 0),
  target_return_gbp numeric(14,2) check (target_return_gbp is null or target_return_gbp >= 0),
  target_by date,
  guardian_threshold int check (guardian_threshold is null or guardian_threshold in (8,15,25)),
  current_stage public.captain_stage not null default 'ignition',
  stage_status text not null default 'active',
  answers jsonb not null default '{}'::jsonb,
  scan_result jsonb not null default '{}'::jsonb,
  simulation_result jsonb not null default '{}'::jsonb,
  assessment_score int,
  assessment_decision text check (assessment_decision is null or assessment_decision in ('GO','NO_GO')),
  feasibility text check (feasibility is null or feasibility in ('Possible','Tight','Unrealistic')),
  deployment jsonb not null default '{}'::jsonb,
  paused_at timestamptz,
  resumed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists idx_captain_journey_one_live
  on public.captain_journeys (user_id)
  where status in ('active','paused');

create table if not exists public.captain_journey_events (
  id uuid primary key default gen_random_uuid(),
  journey_id uuid not null references public.captain_journeys(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  stage public.captain_stage not null,
  event_type text not null,
  message text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_captain_events_journey
  on public.captain_journey_events (journey_id, created_at desc);

alter table public.tfc_holds
  drop constraint if exists tfc_holds_journey_id_fkey;
alter table public.tfc_holds
  add constraint tfc_holds_journey_id_fkey
  foreign key (journey_id) references public.captain_journeys(id) on delete cascade;

-- ---------- updated_at ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tfc_wallets_updated on public.tfc_wallets;
create trigger tfc_wallets_updated before update on public.tfc_wallets
  for each row execute function public.set_updated_at();

drop trigger if exists captain_journeys_updated on public.captain_journeys;
create trigger captain_journeys_updated before update on public.captain_journeys
  for each row execute function public.set_updated_at();

-- ---------- helpers ----------
create or replace function public.captain_write_timeline(
  p_user_id uuid, p_event_type text, p_message text, p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.uprm_timeline (user_id, event_type, message, metadata)
  values (p_user_id, left(p_event_type, 60), coalesce(p_message, ''), coalesce(p_metadata, '{}'::jsonb));
end;
$$;

create or replace function public.captain_journey_event(
  p_journey_id uuid, p_user_id uuid, p_stage public.captain_stage,
  p_event_type text, p_message text, p_payload jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.captain_journey_events
    (journey_id, user_id, stage, event_type, message, payload)
  values (p_journey_id, p_user_id, p_stage, p_event_type, coalesce(p_message,''), coalesce(p_payload,'{}'::jsonb));
end;
$$;

-- ---------- wallet credit (service role) ----------
create or replace function public.credit_tfc_purchase(
  p_user_id uuid, p_amount numeric, p_stripe_event_id text,
  p_idempotency_key text, p_metadata jsonb default '{}'::jsonb)
returns public.tfc_wallets
language plpgsql security definer set search_path = public as $$
declare
  v_wallet public.tfc_wallets;
  v_bal numeric;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount'; end if;
  if exists (select 1 from public.tfc_ledger where idempotency_key = p_idempotency_key) then
    select * into v_wallet from public.tfc_wallets where user_id = p_user_id;
    return v_wallet;
  end if;
  insert into public.tfc_wallets (user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  update public.tfc_wallets
     set available_tfc = available_tfc + p_amount
   where user_id = p_user_id
   returning * into v_wallet;
  v_bal := v_wallet.available_tfc;
  insert into public.tfc_ledger
    (user_id, type, amount_tfc, balance_after, stripe_event_id, idempotency_key, metadata)
  values
    (p_user_id, 'purchase', p_amount, v_bal, p_stripe_event_id, p_idempotency_key, p_metadata);
  perform public.captain_write_timeline(p_user_id, 'tfc_purchase',
    format('TFC purchase credited: %s TFC', p_amount),
    jsonb_build_object('amount_tfc', p_amount));
  return v_wallet;
end;
$$;

-- ---------- journey RPCs ----------
create or replace function public.start_captain_journey(p_user_id uuid)
returns public.captain_journeys
language plpgsql security definer set search_path = public as $$
declare v_j public.captain_journeys;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  select * into v_j from public.captain_journeys
   where user_id = p_user_id and status in ('active','paused')
   order by created_at desc limit 1;
  if v_j.id is not null then return v_j; end if;
  insert into public.captain_journeys (user_id, current_stage, stage_status)
  values (p_user_id, 'ignition', 'active')
  returning * into v_j;
  perform public.captain_journey_event(v_j.id, p_user_id, 'ignition', 'ignite', 'Captain ignition fired');
  perform public.captain_write_timeline(p_user_id, 'captain_ignition',
    'FIRE Ignition — Captain journey started', jsonb_build_object('journey_id', v_j.id));
  return v_j;
end;
$$;

create or replace function public.pause_captain_journey(p_user_id uuid)
returns public.captain_journeys
language plpgsql security definer set search_path = public as $$
declare v_j public.captain_journeys;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  update public.captain_journeys
     set status = 'paused', paused_at = now(), stage_status = 'paused'
   where user_id = p_user_id and status = 'active'
   returning * into v_j;
  if v_j.id is null then raise exception 'no active journey'; end if;
  perform public.captain_journey_event(v_j.id, p_user_id, v_j.current_stage, 'pause', 'Journey paused');
  perform public.captain_write_timeline(p_user_id, 'captain_pause', 'Captain journey paused',
    jsonb_build_object('journey_id', v_j.id, 'stage', v_j.current_stage));
  return v_j;
end;
$$;

create or replace function public.resume_captain_journey(p_user_id uuid)
returns public.captain_journeys
language plpgsql security definer set search_path = public as $$
declare v_j public.captain_journeys;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  update public.captain_journeys
     set status = 'active', resumed_at = now(), stage_status = 'active'
   where user_id = p_user_id and status = 'paused'
   returning * into v_j;
  if v_j.id is null then raise exception 'no paused journey'; end if;
  perform public.captain_journey_event(v_j.id, p_user_id, v_j.current_stage, 'resume', 'Journey resumed');
  perform public.captain_write_timeline(p_user_id, 'captain_resume', 'Captain journey resumed',
    jsonb_build_object('journey_id', v_j.id, 'stage', v_j.current_stage));
  return v_j;
end;
$$;

create or replace function public.advance_captain_stage(
  p_user_id uuid, p_stage public.captain_stage, p_patch jsonb default '{}'::jsonb)
returns public.captain_journeys
language plpgsql security definer set search_path = public as $$
declare v_j public.captain_journeys;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  update public.captain_journeys
     set current_stage = p_stage,
         answers = coalesce(answers, '{}'::jsonb) || coalesce(p_patch->'answers', '{}'::jsonb),
         scan_result = case when p_patch ? 'scan_result' then p_patch->'scan_result' else scan_result end,
         simulation_result = case when p_patch ? 'simulation_result' then p_patch->'simulation_result' else simulation_result end,
         assessment_score = coalesce((p_patch->>'assessment_score')::int, assessment_score),
         assessment_decision = coalesce(p_patch->>'assessment_decision', assessment_decision),
         feasibility = coalesce(p_patch->>'feasibility', feasibility),
         market = coalesce((p_patch->>'market')::public.captain_market, market),
         amount_gbp = coalesce((p_patch->>'amount_gbp')::numeric, amount_gbp),
         target_return_gbp = coalesce((p_patch->>'target_return_gbp')::numeric, target_return_gbp),
         guardian_threshold = coalesce((p_patch->>'guardian_threshold')::int, guardian_threshold),
         deployment = coalesce(deployment, '{}'::jsonb) || coalesce(p_patch->'deployment', '{}'::jsonb),
         stage_status = 'active'
   where user_id = p_user_id and status in ('active','paused')
   returning * into v_j;
  if v_j.id is null then raise exception 'no journey'; end if;
  perform public.captain_journey_event(v_j.id, p_user_id, p_stage, 'advance',
    format('Advanced to %s', p_stage), p_patch);
  perform public.captain_write_timeline(p_user_id, 'captain_stage',
    format('Captain stage: %s', p_stage), jsonb_build_object('stage', p_stage, 'journey_id', v_j.id));
  return v_j;
end;
$$;

create or replace function public.place_tfc_holds(p_user_id uuid, p_journey_id uuid, p_amount numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_sim numeric; v_journey numeric; v_safety numeric;
  v_wallet public.tfc_wallets;
  v_bal numeric;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount'; end if;
  v_sim := round(p_amount * 0.1, 2);
  v_journey := round(p_amount * 0.7, 2);
  v_safety := p_amount - v_sim - v_journey;
  select * into v_wallet from public.tfc_wallets where user_id = p_user_id for update;
  if v_wallet.user_id is null then raise exception 'wallet missing'; end if;
  if v_wallet.available_tfc < p_amount then raise exception 'insufficient_tfc'; end if;
  update public.tfc_wallets
     set available_tfc = available_tfc - p_amount,
         held_tfc = held_tfc + p_amount
   where user_id = p_user_id
   returning * into v_wallet;
  v_bal := v_wallet.available_tfc;
  insert into public.tfc_holds (user_id, journey_id, hold_type, amount_tfc) values
    (p_user_id, p_journey_id, 'simulator', v_sim),
    (p_user_id, p_journey_id, 'journey', v_journey),
    (p_user_id, p_journey_id, 'safety', v_safety);
  insert into public.tfc_ledger (user_id, type, amount_tfc, balance_after, reference_type, reference_id, metadata)
  values (p_user_id, 'hold', -p_amount, v_bal, 'captain_journey', p_journey_id,
    jsonb_build_object('simulator', v_sim, 'journey', v_journey, 'safety', v_safety));
  update public.captain_journeys
     set current_stage = 'tfc_holds',
         deployment = jsonb_build_object('simulator', v_sim, 'journey', v_journey, 'safety', v_safety, 'daily_release', round(v_journey/5,2))
   where id = p_journey_id and user_id = p_user_id;
  perform public.captain_write_timeline(p_user_id, 'tfc_holds_placed',
    format('TFC holds placed: %s total (sim/journey/safety)', p_amount),
    jsonb_build_object('journey_id', p_journey_id));
  return jsonb_build_object('simulator', v_sim, 'journey', v_journey, 'safety', v_safety);
end;
$$;

-- ---------- views ----------
create or replace view public.v_tfc_wallet as
select user_id, available_tfc, held_tfc, currency, updated_at
from public.tfc_wallets;

create or replace view public.v_captain_journey_current as
select *
from public.captain_journeys
where status in ('active','paused');

create or replace view public.v_journey_timeline as
select
  cj.user_id,
  cj.id as journey_id,
  cj.current_stage,
  cj.status,
  cj.paused_at,
  cje.stage,
  cje.event_type,
  cje.message,
  cje.created_at
from public.captain_journey_events cje
join public.captain_journeys cj on cj.id = cje.journey_id;

-- ---------- handle_new_user + backfill ----------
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

  insert into public.tfc_wallets (user_id) values (new.id)
  on conflict (user_id) do nothing;

  insert into public.finance_dishes (user_id, total_gbp, simulator_gbp, live_gbp, daily_cap_gbp, safety_gbp, week_start)
  values (new.id, 50, 5, 35, 7, 10, date_trunc('week', now())::date)
  on conflict (user_id, week_start) do nothing;

  insert into public.uprm_timeline (user_id, event_type, day, task, next_day, next_task, message)
  values (new.id,'welcome','mon','Set up your dish','tue','Run your first assessment',
          'Welcome to TradeFlow OS. Your vault is ready.');
  return new;
end;
$$;

insert into public.tfc_wallets (user_id)
select id from auth.users
on conflict (user_id) do nothing;

insert into public.finance_dishes (user_id, total_gbp, simulator_gbp, live_gbp, daily_cap_gbp, safety_gbp, week_start)
select u.id, 50, 5, 35, 7, 10, date_trunc('week', now())::date
from auth.users u
where not exists (
  select 1 from public.finance_dishes fd
  where fd.user_id = u.id and fd.week_start = date_trunc('week', now())::date
);

-- ---------- RLS ----------
alter table public.tfc_wallets enable row level security;
alter table public.tfc_ledger enable row level security;
alter table public.tfc_purchases enable row level security;
alter table public.tfc_holds enable row level security;
alter table public.captain_journeys enable row level security;
alter table public.captain_journey_events enable row level security;

drop policy if exists tfc_wallets_owner on public.tfc_wallets;
create policy tfc_wallets_owner on public.tfc_wallets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists tfc_ledger_owner on public.tfc_ledger;
create policy tfc_ledger_owner on public.tfc_ledger
  for select using (auth.uid() = user_id);

drop policy if exists tfc_purchases_owner on public.tfc_purchases;
create policy tfc_purchases_owner on public.tfc_purchases
  for select using (auth.uid() = user_id);

drop policy if exists tfc_holds_owner on public.tfc_holds;
create policy tfc_holds_owner on public.tfc_holds
  for select using (auth.uid() = user_id);

drop policy if exists captain_journeys_owner on public.captain_journeys;
create policy captain_journeys_owner on public.captain_journeys
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists captain_events_owner on public.captain_journey_events;
create policy captain_events_owner on public.captain_journey_events
  for select using (auth.uid() = user_id);