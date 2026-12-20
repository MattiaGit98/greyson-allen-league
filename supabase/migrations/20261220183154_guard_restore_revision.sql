-- Mantiene il corpo già installato, inclusi i controlli del formato,
-- i privilegi amministrativi e le correzioni safeupdate e timeout.
do $migration$
declare
  definition text := pg_get_functiondef('public.restore_importable_league_backup(jsonb)'::regprocedure);
  signature constant text := 'restore_importable_league_backup(backup_document jsonb)';
  marker constant text := 'select s.id, to_jsonb(s)';
  guard constant text := $guard$
  -- Stesso ordine dell'avanzamento: stato, stagione, poi versione.
  perform 1 from public.league_state_overrides where state_key = 'current' for update nowait;
  perform 1 from public.seasons where is_active for update nowait;
  perform 1 from public.league_live_revision
    where id = 1 and revision = expected_revision for update nowait;
  if not found then
    raise exception 'La lega è cambiata dopo il backup preventivo.' using errcode = '40001';
  end if;

  $guard$;
begin
  if position(signature in definition) = 0
     or length(definition) - length(replace(definition, marker, '')) <> length(marker)
     or position('if not public.is_admin()' in definition) = 0 then
    raise exception 'Funzione di ripristino non riconosciuta: migrazione interrotta';
  end if;
  definition := replace(definition, signature,
    'restore_importable_league_backup(backup_document jsonb, expected_revision bigint)');
  execute replace(definition, marker, guard || marker);
end;
$migration$;

revoke all on function public.restore_importable_league_backup(jsonb, bigint) from public, anon;
grant execute on function public.restore_importable_league_backup(jsonb, bigint) to authenticated;
alter function public.restore_importable_league_backup(jsonb, bigint) set statement_timeout = '60s';
drop function public.restore_importable_league_backup(jsonb);
notify pgrst, 'reload schema';
