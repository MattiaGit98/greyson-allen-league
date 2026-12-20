-- La vecchia firma permetteva una sostituzione senza controllo di versione.
drop function public.replace_post_auction_contract_drafts(text, text, jsonb);

create function public.replace_post_auction_contract_drafts(
  requested_season_name text, requested_team_code text, draft_rows jsonb,
  expected_roster jsonb, expected_drafts jsonb
) returns void
language plpgsql security invoker
set search_path = ''
as $$
declare
  current_state jsonb;
  current_roster jsonb;
  current_drafts jsonb;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli amministratori' using errcode = '42501';
  end if;
  if nullif(trim(requested_team_code), '') is null
     or jsonb_typeof(draft_rows) is distinct from 'array'
     or jsonb_typeof(expected_roster) is distinct from 'array'
     or jsonb_typeof(expected_drafts) is distinct from 'array' then
    raise exception 'Bozze dei contratti non valide' using errcode = '22023';
  end if;

  -- Stesso ordine della consegna. Serializza anche due primi salvataggi
  -- concorrenti quando non esiste ancora alcuna riga di bozza da bloccare.
  select payload into strict current_state from public.league_state_overrides
    where state_key = 'current' for update;
  perform 1 from public.seasons where is_active and name = requested_season_name
    and timeline_moment = 'auction_completed' for share;
  if not found then
    raise exception 'La fase della lega è cambiata. Ricarica la pagina.' using errcode = '40001';
  end if;

  select coalesce(jsonb_agg(entry order by pos), '[]'::jsonb) into current_roster
  from jsonb_array_elements(current_state -> 'rosterEntries') with ordinality as r(entry, pos)
  where entry ->> 'teamCode' = requested_team_code;

  select coalesce(jsonb_agg(jsonb_build_object(
    'player_name', player_name, 'contract_kind', contract_kind, 'slot', slot
  )), '[]'::jsonb) into current_drafts
  from public.post_auction_contract_drafts
  where season_name = requested_season_name and team_code = requested_team_code;

  if current_roster <> expected_roster
     or jsonb_array_length(current_drafts) <> jsonb_array_length(expected_drafts)
     or not (current_drafts @> expected_drafts and expected_drafts @> current_drafts) then
    raise exception 'Il roster o le bozze della squadra sono cambiati. Nessuna bozza salvata. Ricarica la pagina e riprova.' using errcode = '40001';
  end if;

  delete from public.post_auction_contract_drafts
    where season_name = requested_season_name and team_code = requested_team_code;
  insert into public.post_auction_contract_drafts(
    season_name, team_code, player_name, contract_kind, slot, updated_by
  )
  select requested_season_name, requested_team_code, nullif(trim(d.player_name), ''),
         d.contract_kind, d.slot, auth.uid()
  from jsonb_to_recordset(draft_rows) as d(player_name text, contract_kind text, slot text);
end;
$$;

revoke all on function public.replace_post_auction_contract_drafts(text,text,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.replace_post_auction_contract_drafts(text,text,jsonb,jsonb,jsonb) to authenticated;
notify pgrst, 'reload schema';
