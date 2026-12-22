-- Allow many saved/active/completed journeys per user.
-- FIRE creates a new row. Resume opens one saved row.
-- Do not delete existing journeys.

drop index if exists public.idx_captain_journey_one_live;

create index if not exists idx_captain_journeys_user_status
  on public.captain_journeys (user_id, status, created_at);

create or replace function public.start_captain_journey(p_user_id uuid)
returns public.captain_journeys
language plpgsql security definer set search_path = public as $$
declare v_j public.captain_journeys;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  update public.captain_journeys
     set status = 'paused', paused_at = coalesce(paused_at, now()), stage_status = 'paused'
   where user_id = p_user_id and status = 'active';
  insert into public.captain_journeys (user_id, current_stage, stage_status, status)
  values (p_user_id, 'ignition', 'active', 'active')
  returning * into v_j;
  perform public.captain_journey_event(v_j.id, p_user_id, 'ignition', 'ignite', 'Captain ignition fired');
  perform public.captain_write_timeline(p_user_id, 'captain_ignition',
    'FIRE Ignition — Captain journey started', jsonb_build_object('journey_id', v_j.id));
  return v_j;
end;
$$;

drop function if exists public.advance_captain_stage(uuid, public.captain_stage, jsonb);

create or replace function public.advance_captain_stage(
  p_user_id uuid, p_stage public.captain_stage, p_patch jsonb default '{}'::jsonb, p_journey_id uuid default null)
returns public.captain_journeys
language plpgsql security definer set search_path = public as $$
declare
  v_j public.captain_journeys;
  v_id uuid := p_journey_id;
begin
  if auth.uid() is not null and auth.uid() <> p_user_id then raise exception 'forbidden'; end if;
  if v_id is null then
    select id into v_id
      from public.captain_journeys
     where user_id = p_user_id and status = 'active'
     order by created_at desc
     limit 1;
  end if;
  if v_id is null then raise exception 'no journey'; end if;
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
   where user_id = p_user_id
     and id = v_id
     and status in ('active','paused')
   returning * into v_j;
  if v_j.id is null then raise exception 'no journey'; end if;
  perform public.captain_journey_event(v_j.id, p_user_id, p_stage, 'advance',
    format('Advanced to %s', p_stage), p_patch);
  perform public.captain_write_timeline(p_user_id, 'captain_stage',
    format('Captain stage: %s', p_stage), jsonb_build_object('stage', p_stage, 'journey_id', v_j.id));
  return v_j;
end;
$$;
