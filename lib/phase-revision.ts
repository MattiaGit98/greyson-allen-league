import type { createSupabaseServerClient } from "./supabase/server";
import { nextLeagueTransition, type LeagueMoment } from "./league-moments";

export const phaseChanged = "La lega è cambiata. Ricarica la pagina e ricontrolla il riepilogo prima di confermare.";

export async function readPhaseRevision(supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>) {
  const { data, error } = await supabase.from("league_live_revision").select("revision").eq("id", 1).single();
  if (error || !Number.isSafeInteger(data?.revision)) throw new Error("Impossibile verificare la versione della lega.");
  return String(data.revision);
}

export function publicationMatches(form: FormData, revision: string, requiresBackup: boolean) {
  return form.get("preview_revision") === revision
    && (!requiresBackup || form.get("backup_revision") === revision);
}

export function phaseConfirmationMatches(form: FormData, season: string, moment: LeagueMoment, revision: string) {
  return form.get("season") === season && form.get("from") === moment
    && form.get("to") === nextLeagueTransition(moment)
    && publicationMatches(form, revision, true);
}
