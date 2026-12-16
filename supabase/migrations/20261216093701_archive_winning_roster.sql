create or replace function public.advance_league_and_archive_winning_roster(
  expected_state_payload jsonb,
  state_payload jsonb,
  requested_season_id uuid,
  expected_season_name text,
  expected_timeline_moment text,
  next_season_name text,
  history_payload jsonb,
  competition_payload jsonb,
  expected_playoff jsonb,
  winning_roster jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_playoff jsonb;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli amministratori' using errcode = '42501';
  end if;
  if jsonb_typeof(expected_playoff) is distinct from 'object'
    or winning_roster->>'kind' is distinct from 'winning_roster'
    or nullif(btrim(winning_roster->>'teamName'), '') is null
    or jsonb_typeof(winning_roster->'players') is distinct from 'array'
    or winning_roster->'players' = '[]'::jsonb
  then
    raise exception 'Roster vincitore non valido' using errcode = '22023';
  end if;

  -- Stesso ordine dei lock dell'avanzamento esistente. Il tabellone
  -- non può cambiare fra questa verifica e il suo azzeramento.
  perform 1 from public.league_state_overrides where state_key = 'current' for update;
  perform 1 from public.seasons where id = requested_season_id and is_active = true for update;
  select content into current_playoff
  from public.competition_content
  where season_id = requested_season_id and competition_name = 'Playoff'
  for update;
  if current_playoff is distinct from expected_playoff then
    raise exception 'Il tabellone Playoff è cambiato. Aggiorna la pagina e riprova.' using errcode = '40001';
  end if;

  perform public.advance_league_and_archive_competitions(
    expected_state_payload, state_payload, requested_season_id, expected_season_name,
    expected_timeline_moment, next_season_name, history_payload, competition_payload
  );

  insert into public.history_competition_content as history (category, entries, updated_by, updated_at)
  values (
    'Roster vincitore',
    jsonb_build_array(jsonb_build_object('season', expected_season_name, 'content', winning_roster)),
    auth.uid(),
    now()
  )
  on conflict (category) do update
  set entries = excluded.entries || coalesce((
        select jsonb_agg(entry order by ord)
        from jsonb_array_elements(history.entries) with ordinality as existing(entry, ord)
        where entry->>'season' is distinct from expected_season_name
      ), '[]'::jsonb),
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.advance_league_and_archive_winning_roster(
  jsonb, jsonb, uuid, text, text, text, jsonb, jsonb, jsonb, jsonb
) from public, anon;
grant execute on function public.advance_league_and_archive_winning_roster(
  jsonb, jsonb, uuid, text, text, text, jsonb, jsonb, jsonb, jsonb
) to authenticated;
