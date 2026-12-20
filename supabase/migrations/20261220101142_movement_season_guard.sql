-- La stagione attiva cambia nome a fine stagione. La data solare non basta
-- a identificare l'annata di un movimento, soprattutto dopo un ripristino.
create function public.guard_movement_season()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  active_name text;
  active_moment text;
  postseason_start text;
begin
  -- La RPC modifica reverted_at sull'originale in entrambe le direzioni.
  if tg_op = 'UPDATE' and old.reverted_at is distinct from new.reverted_at then
    select name, timeline_moment, phase_dates ->> 'postseason_start'
      into active_name, active_moment, postseason_start
      from public.seasons where is_active for share;
    if old.season_name is null or old.season_name is distinct from active_name then
      raise exception 'Il movimento non appartiene alla stagione attiva.';
    end if;
    if (old.operation_type = 'acquisto_asta' and active_moment is distinct from 'auction_start')
       or (old.operation_type = 'scelta_draft' and active_moment is distinct from 'team_option_deadline')
       or (old.operation_type in ('team_option', 'rookie_extension') and active_moment is distinct from 'offseason_start')
       or (old.operation_type = 'team_option_playoff' and (
         active_moment is distinct from 'free_agency_end'
         or nullif(postseason_start, '') is null
         or postseason_start::date > (now() at time zone 'Europe/Rome')::date
       )) then
      raise exception 'La fase della lega non consente più di annullare o ripristinare questo movimento.';
    end if;
  end if;

  -- Nel ripristino da backup il collegamento viene scritto dopo l'inserimento.
  if new.operation_type = 'movimento_annullato' and new.reverts_movement_id is not null then
    select case original.operation_type
      when 'acquisto_asta' then 'auction_completed'
      when 'scelta_draft' then 'auction_start'
      when 'team_option' then 'team_option_deadline'
      when 'rookie_extension' then 'team_option_deadline'
      when 'team_option_playoff' then 'free_agency_reopening'
      else coalesce(original.undo_before_moment, new.undo_before_moment)
    end into new.undo_before_moment
    from public.league_movements original where original.id = new.reverts_movement_id;
  end if;

  if nullif(new.season_name, '') is null then
    select name into active_name from public.seasons where is_active;
    new.season_name := coalesce(
      nullif(new.before_state #>> '{_movementMeta,season_name}', ''),
      nullif(new.after_state #>> '{_movementMeta,season_name}', ''),
      new.auction_season_name,
      case when new.created_at = now() then active_name end,
      -- I vecchi backup conservano la data di creazione originale.
      (select case when action = 'league_advanced' then new_data ->> 'name'
                   else new_data #>> '{season,name}' end
         from public.audit_log
        where action in ('league_advanced', 'importable_backup_restored')
          and created_at <= new.created_at
        order by created_at desc limit 1),
      (select old_data ->> 'name' from public.audit_log
        where action = 'league_advanced' and created_at > new.created_at
        order by created_at limit 1),
      case when not exists (select 1 from public.audit_log where action = 'league_advanced')
           then active_name end
    );
  end if;
  return new;
end;
$$;

revoke all on function public.guard_movement_season() from public, anon, authenticated;

-- Eseguito dopo league_movement_auction_call_metadata.
create trigger league_movement_season_guard
before insert or update of season_name, reverted_at, reverts_movement_id on public.league_movements
for each row execute function public.guard_movement_season();

update public.league_movements set season_name = null
where nullif(season_name, '') is null;

-- Completa i soli metadati degli annullamenti già registrati.
update public.league_movements set reverts_movement_id = reverts_movement_id
where operation_type = 'movimento_annullato' and reverts_movement_id is not null
  and undo_before_moment is null;
