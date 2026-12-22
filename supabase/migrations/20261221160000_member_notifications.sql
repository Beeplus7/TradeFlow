-- Member notification mailbox (payments, trading, journey, system)

create table if not exists public.member_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('payment','trading','journey','system')),
  title text not null,
  body text not null default '',
  href text,
  read_at timestamptz,
  email_sent_at timestamptz,
  email_status text not null default 'none'
    check (email_status in ('none','queued','sent','skipped','failed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_member_notifications_user_created
  on public.member_notifications (user_id, created_at desc);

create index if not exists idx_member_notifications_user_unread
  on public.member_notifications (user_id, created_at desc)
  where read_at is null;

alter table public.member_notifications enable row level security;

drop policy if exists member_notifications_owner_select on public.member_notifications;
create policy member_notifications_owner_select on public.member_notifications
  for select using (auth.uid() = user_id);

drop policy if exists member_notifications_owner_update on public.member_notifications;
create policy member_notifications_owner_update on public.member_notifications
  for update using (auth.uid() = user_id);
