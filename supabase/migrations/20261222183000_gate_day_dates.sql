-- Day 1-5 dates wait for Assessment gate approval.
-- Keep captain_stage enum monday..friday. UI maps those to Day 1-Day 5.
-- Do not change wallet balances here.

alter table public.captain_journeys
  add column if not exists day1_date date,
  add column if not exists day2_date date,
  add column if not exists day3_date date,
  add column if not exists day4_date date,
  add column if not exists day5_date date,
  add column if not exists legacy_date date,
  add column if not exists plan_score int,
  add column if not exists market_score int,
  add column if not exists gate_status text not null default 'hold',
  add column if not exists scan_keep boolean not null default false,
  add column if not exists last_scan_at timestamptz,
  add column if not exists score_expires_at timestamptz,
  add column if not exists approval_expires_at timestamptz,
  add column if not exists approved_at timestamptz;

alter table public.captain_journeys
  drop constraint if exists captain_journeys_gate_status_check;
alter table public.captain_journeys
  add constraint captain_journeys_gate_status_check
  check (gate_status in ('hold', 'awaiting_approval', 'approved', 'expired'));

create table if not exists public.captain_assessment_scans (
  id uuid primary key default gen_random_uuid(),
  journey_id uuid not null references public.captain_journeys(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_score int not null,
  market_score int not null,
  total_score int not null,
  scan_result jsonb not null default '{}'::jsonb,
  gate_status text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_captain_assessment_scans_journey
  on public.captain_assessment_scans (journey_id, created_at desc);

grant select on public.captain_assessment_scans to authenticated;
alter table public.captain_assessment_scans enable row level security;
drop policy if exists captain_assessment_scans_owner on public.captain_assessment_scans;
create policy captain_assessment_scans_owner
  on public.captain_assessment_scans
  for select
  using (auth.uid() = user_id);

-- Active journeys must not keep a pause timestamp.
update public.captain_journeys
   set paused_at = null
 where status = 'active'
   and paused_at is not null;
