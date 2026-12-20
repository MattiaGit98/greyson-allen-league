-- Anche queste due fonti fanno parte del backup. Il segnale pubblico
-- contiene soltanto un contatore, mai il contenuto delle bozze.
create trigger league_live_revision_post_auction_contract_drafts
after insert or update or delete on public.post_auction_contract_drafts
for each statement execute function public.bump_league_live_revision();
create trigger league_live_revision_teams
after insert or update or delete on public.teams
for each statement execute function public.bump_league_live_revision();

-- Il primo incremento della transazione blocca la riga fino al commit.
-- Controllare OLD qui intercetta anche un salvataggio concorrente concluso
-- dopo la lettura iniziale. Gli incrementi successivi sono della stessa RPC.
create function public.check_phase_revision() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  expected text := nullif(current_setting('league.phase_revision', true), '');
begin
  if expected is not null then
    if old.revision is distinct from expected::bigint then
      raise exception 'La lega è cambiata. Ricarica la pagina e ricontrolla il riepilogo.' using errcode = '40001';
    end if;
    perform set_config('league.phase_revision', '', true);
  end if;
  return new;
end;
$$;
revoke all on function public.check_phase_revision() from public, anon, authenticated;
create trigger check_phase_revision before update on public.league_live_revision
for each row execute function public.check_phase_revision();

create function public.advance_verified_phase(expected_revision bigint, phase_backup jsonb, changes jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  season_id_value uuid := (phase_backup->>'season_id')::uuid;
  season_name text := phase_backup #>> '{season_snapshot,name}';
  previous text := phase_backup->>'from_phase';
  target text := phase_backup->>'to_phase';
  prior_state jsonb := phase_backup->'state_snapshot';
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli amministratori' using errcode = '42501';
  end if;
  if not exists (select 1 from public.league_live_revision where id = 1 and revision = expected_revision)
     or not exists (select 1 from public.seasons where id = season_id_value and is_active
                    and name = season_name and timeline_moment = previous) then
    raise exception 'La lega è cambiata. Ricarica la pagina e ricontrolla il riepilogo.' using errcode = '40001';
  end if;
  perform set_config('league.phase_revision', expected_revision::text, true);
  insert into public.league_phase_backups (
    season_id, from_phase, to_phase, season_snapshot, state_snapshot, history_snapshot, competition_snapshot
  ) values (
    season_id_value, previous, target, phase_backup->'season_snapshot', prior_state,
    phase_backup->'history_snapshot', phase_backup->'competition_snapshot'
  );
  if target = 'contract_delivery' then
    perform public.publish_post_auction_contracts(
      prior_state, changes->'published_state_payload', season_id_value, season_name, changes->'expected_draft_rows'
    );
  elsif target = 'offseason_start' then
    perform public.advance_league_and_archive_winning_roster(
      prior_state, changes->'state_payload', season_id_value, season_name, previous,
      changes->>'next_season_name', changes->'history_payload', changes->'competition_payload',
      changes->'expected_playoff', changes->'winning_roster'
    );
  else
    perform public.advance_league_transition(
      prior_state, changes->'next_state_payload', season_id_value, season_name, previous, target,
      (changes->>'next_status')::public.season_status, (changes->>'next_team_options_resolved')::boolean,
      (changes->>'next_trade_deadline_passed')::boolean
    );
  end if;
  if nullif(current_setting('league.phase_revision', true), '') is not null then
    raise exception 'Impossibile verificare la versione della lega.';
  end if;
end;
$$;
revoke all on function public.advance_verified_phase(bigint,jsonb,jsonb) from public, anon;
grant execute on function public.advance_verified_phase(bigint,jsonb,jsonb) to authenticated;

-- Stesso controllo atomico per listone, bozza e ordine definitivo del draft.
-- Le RPC esistenti continuano a gestire stato, storico e movimenti.
create function public.save_verified_publication(
  expected_revision bigint, publication text, expected_state jsonb, next_state jsonb,
  summary text, expected_history jsonb default null, next_history jsonb default null
) returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli amministratori' using errcode = '42501';
  end if;
  if not exists (select 1 from public.league_live_revision where id = 1 and revision = expected_revision) then
    raise exception 'La lega è cambiata. Ricarica la pagina e ricontrolla i dati.' using errcode = '40001';
  end if;
  perform set_config('league.phase_revision', expected_revision::text, true);
  if publication = 'draft_final' then
    perform public.apply_league_state_and_history_movement(
      expected_state, next_state, 'Draft', expected_history, next_history, 'ordine_draft_finale', summary
    );
  elsif publication in ('player_list', 'draft_preview') then
    perform public.replace_league_state_if_unchanged(expected_state, next_state, summary);
  else
    raise exception 'Tipo di salvataggio non valido' using errcode = '22023';
  end if;
  if nullif(current_setting('league.phase_revision', true), '') is not null then
    raise exception 'Impossibile verificare la versione della lega.';
  end if;
end;
$$;
revoke all on function public.save_verified_publication(bigint,text,jsonb,jsonb,text,jsonb,jsonb) from public, anon;
grant execute on function public.save_verified_publication(bigint,text,jsonb,jsonb,text,jsonb,jsonb) to authenticated;
notify pgrst, 'reload schema';
