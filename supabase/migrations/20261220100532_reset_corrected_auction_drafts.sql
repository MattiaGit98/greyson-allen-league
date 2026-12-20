-- Mantiene un movimento per rettifica e invalida solo le bozze dei prezzi corretti.
create function public.apply_corrected_auction_prices(
  expected_before_state jsonb, next_state jsonb, movement_rows jsonb,
  requested_season_name text, requested_team_code text, corrected_players text[]
) returns uuid[]
language plpgsql security invoker
set search_path = ''
as $$
declare
  movement_ids uuid[];
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli amministratori' using errcode = '42501';
  end if;
  movement_ids := public.apply_league_state_movements(expected_before_state, next_state, movement_rows);
  perform 1 from public.seasons
    where is_active and name = requested_season_name and timeline_moment = 'auction_completed';
  if not found then
    raise exception 'La fase della lega è cambiata. Aggiorna la pagina.' using errcode = '40001';
  end if;
  delete from public.post_auction_contract_drafts
    where season_name = requested_season_name
      and team_code = requested_team_code
      and player_name = any(corrected_players);
  return movement_ids;
end;
$$;

revoke all on function public.apply_corrected_auction_prices(jsonb,jsonb,jsonb,text,text,text[]) from public, anon;
grant execute on function public.apply_corrected_auction_prices(jsonb,jsonb,jsonb,text,text,text[]) to authenticated;
notify pgrst, 'reload schema';
