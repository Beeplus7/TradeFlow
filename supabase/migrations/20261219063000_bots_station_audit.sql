-- Bots, bot events, station sessions, audit log (additive)
-- Aligns VPS JSON desk with Supabase when project is linked.

create table if not exists public.bots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bot_key text not null check (
    bot_key in (
      'eyes','execution','guardian','uprm','simulator','legacy','discipline','journey'
    )
  ),
  status text not null default 'ready'
    check (status in ('ready','live','armed','paused')),
  fired_count int not null default 0,
  last_action_at timestamptz,
  last_action text,
  pnl_gbp numeric not null default 0,
  mode text not null default 'paper' check (mode in ('paper','live','shield')),
  updated_at timestamptz not null default now(),
  unique (user_id, bot_key)
);

create table if not exists public.bot_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  bot_key text not null,
  action text not null check (action in ('fire','kill','go_live','kill_switch')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists bot_events_user_created on public.bot_events (user_id, created_at desc);

create table if not exists public.station_sessions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  live boolean not null default false,
  killed boolean not null default false,
  paper_mode boolean not null default true,
  safety_vault_gbp numeric not null default 10,
  go_live_at timestamptz,
  kill_switch_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  action text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_user_created on public.audit_log (user_id, created_at desc);

-- execution_orders alias: trades table already stores paper/live orders
comment on table public.trades is 'execution_orders (paper default via exchange_connections.paper_mode)';

alter table public.bots enable row level security;
alter table public.bot_events enable row level security;
alter table public.station_sessions enable row level security;
alter table public.audit_log enable row level security;

create policy "bots_own" on public.bots
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "bot_events_own" on public.bot_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "station_own" on public.station_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "audit_own" on public.audit_log
  for select using (auth.uid() = user_id);
create policy "audit_insert_own" on public.audit_log
  for insert with check (auth.uid() = user_id);

-- Seed bots on signup
create or replace function public.seed_member_bots(p_user uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  k text;
begin
  foreach k in array array[
    'eyes','execution','guardian','uprm','simulator','legacy','discipline','journey'
  ]
  loop
    insert into public.bots (user_id, bot_key, status, mode)
    values (
      p_user,
      k,
      case when k = 'guardian' then 'armed' else 'ready' end,
      case when k = 'guardian' then 'shield' else 'paper' end
    )
    on conflict (user_id, bot_key) do nothing;
  end loop;
  insert into public.station_sessions (user_id) values (p_user)
  on conflict (user_id) do nothing;
end;
$$;