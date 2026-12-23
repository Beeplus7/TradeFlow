-- Soft-delete tombstone for abandoned journeys.
-- status stays abandoned. User lists hide deleted_at rows.
-- TFC ledger / wallet history is not deleted.

alter table public.captain_journeys
  add column if not exists abandoned_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid,
  add column if not exists deleted_owner_hash text;

update public.captain_journeys
   set abandoned_at = coalesce(abandoned_at, paused_at, updated_at, created_at)
 where status = 'abandoned'
   and abandoned_at is null;

create index if not exists idx_captain_journeys_user_visible
  on public.captain_journeys (user_id, created_at)
  where deleted_at is null;

create index if not exists idx_captain_journeys_abandoned_open
  on public.captain_journeys (user_id, abandoned_at desc)
  where status = 'abandoned' and deleted_at is null;
