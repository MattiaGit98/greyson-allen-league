"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { defaultCompetitionMap } from "@/lib/competitions";
import { buildAutomaticHistoryArchive } from "@/lib/history-archive";
import { buildCurrentHistoryImports } from "@/lib/history-competition-store";
import { loadCompetitionState } from "@/lib/competition-store";
import { calculateLeagueAdvance } from "@/lib/league-advance";
import {
  leagueMomentLabels,
  leagueMomentFromSeason,
  macroPhaseForMoment,
  nextLeagueTransition,
  teamOptionsAreResolved,
  tradeDeadlineHasPassed,
} from "@/lib/league-moments";
import { loadEditableLeagueState, type EditableLeagueState } from "@/lib/league-state";
import { applyFreeAgencyEnd, applyTeamOptionDeadline, buildLeagueTransitionPreview, closeCurrentSeasonExtensionWindow } from "@/lib/league-transition";
import { historyConfirmationForTransition } from "@/lib/phase-history-confirmation";
import { resolveWinningRoster } from "@/lib/winning-roster";
import type { HistoryWinningRosterContent } from "@/lib/history-competitions";
import { phaseChanged, phaseConfirmationMatches, readPhaseRevision } from "@/lib/phase-revision";
import { preparePhaseBackup } from "@/lib/phase-backups";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { applyPostAuctionContractDrafts } from "@/lib/post-auction-contracts";
import { contractDraftRows, loadPostAuctionContractDrafts } from "@/lib/post-auction-contract-store";
import {
  datedLeagueTransitions,
  formatPhaseDate,
  isPhaseDate,
  normalizePhaseDates,
  phaseCalendarValidationErrors,
  phaseDateForTransition,
  todayInRome,
} from "@/lib/phase-calendar";

type Supabase = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
const seasonSelection = "id,name,status,team_options_resolved,trade_deadline_passed,timeline_moment,phase_dates";

export async function advanceLeaguePhaseStep(formData: FormData) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) phaseError("Supabase non configurato.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) phaseError("Sessione scaduta.");
  const seasonResponse = await supabase.from("seasons").select(seasonSelection).eq("is_active", true).maybeSingle();
  if (seasonResponse.error || !seasonResponse.data) phaseError(seasonResponse.error?.message ?? "Nessuna stagione attiva.");
  const season = seasonResponse.data;
  const currentMoment = leagueMomentFromSeason(season);
  const transition = nextLeagueTransition(currentMoment);
  const revision = await readPhaseRevision(supabase).catch(() => phaseError("Impossibile verificare la versione della lega."));
  if (!phaseConfirmationMatches(formData, season.name, currentMoment, revision)) phaseError(phaseChanged);
  const historyConfirmation = historyConfirmationForTransition(transition);
  if (historyConfirmation && formData.get(historyConfirmation.field) !== "true") {
    phaseError(historyConfirmation.error);
  }
  const phaseDates = normalizePhaseDates(season.phase_dates);
  const transitionDate = phaseDateForTransition(phaseDates, transition);
  if (!transitionDate) {
    phaseError(`Inserisci la data di ${transition === "auction_completed" ? "Asta" : leagueMomentLabels[transition]} prima di avanzare.`);
  }
  const today = todayInRome();
  if (transitionDate > today) {
    phaseError(`Non puoi avanzare a ${transition === "auction_completed" ? "Termine asta" : leagueMomentLabels[transition]} prima del ${formatPhaseDate(transitionDate)}.`);
  }
  const [state, competitions, contractDrafts] = await Promise.all([
    loadEditableLeagueState(),
    loadCompetitionState(),
    transition === "contract_delivery" ? loadPostAuctionContractDrafts(season.name) : [],
  ]);
  const winningRoster = transition === "season_end"
    ? resolveWinningRoster(competitions.competitions.Playoff, state.teams, state.rosterEntries)
    : undefined;
  const preview = buildLeagueTransitionPreview({
    currentMoment,
    seasonName: season.name,
    state,
    currentHistorySeason: competitions.season.name,
    winningRoster,
    contractDrafts,
  });
  if (preview.errors.length) phaseError(preview.errors.join(" "));

  const toPhase = transition === "season_end" ? "offseason_start" : transition;
  const backup = await preparePhaseBackup(season, state, currentMoment, toPhase, competitions);
  const commitPhase = (changes: Record<string, unknown>) => supabase.rpc("advance_verified_phase", {
    expected_revision: revision,
    phase_backup: backup,
    changes,
  });

  if (transition === "season_end") {
    const winnerContent = winningRoster?.content ?? phaseError("Il roster vincitore non è disponibile.");
    const result = await performLeagueSeasonAdvance(
      commitPhase,
      season.name,
      state,
      buildCurrentHistoryImports(competitions),
      backup.history_snapshot,
      winnerContent,
    );
    if (result.error) phaseError(result.error);
    revalidateLeaguePages();
    redirect(`/admin/impostazioni?advanced=${encodeURIComponent(result.nextSeasonName ?? "")}`);
  }

  if (transition === "contract_delivery") {
    let publishedState: EditableLeagueState;
    try {
      publishedState = applyPostAuctionContractDrafts({
        state,
        drafts: contractDrafts,
        seasonName: season.name,
        requireComplete: true,
      });
    } catch (error) {
      phaseError(error instanceof Error ? error.message : "Bozze dei contratti non valide.");
    }
    const published = await commitPhase({
      published_state_payload: publishedState,
      expected_draft_rows: contractDraftRows(contractDrafts),
    });
    if (published.error) phaseError(published.error.message);
    revalidateLeaguePages();
    redirect(`/admin/impostazioni?stepped=${encodeURIComponent(transition)}`);
  }

  let nextState = state;
  if (transition === "team_option_deadline") {
    try {
      nextState = applyTeamOptionDeadline(state, season.name);
    } catch (error) {
      phaseError(error instanceof Error ? error.message : "Contratti da rookie ancora da risolvere.");
    }
  }
  if (transition === "auction_start") nextState = closeCurrentSeasonExtensionWindow(nextState, season.name);
  if (transition === "free_agency_end") nextState = applyFreeAgencyEnd(nextState);
  if (transition === "auction_completed" && state.qualifyingOfferRights.length) {
    nextState = { ...nextState, qualifyingOfferRights: [] };
  }
  const update = await commitPhase({
    next_state_payload: nextState,
    next_status: macroPhaseForMoment(transition),
    next_team_options_resolved: teamOptionsAreResolved(transition),
    next_trade_deadline_passed: tradeDeadlineHasPassed(transition),
  });
  if (update.error) phaseError(update.error.message);

  revalidateLeaguePages();
  redirect(`/admin/impostazioni?stepped=${encodeURIComponent(transition)}${transition === "auction_start" ? `&auction_export=${crypto.randomUUID()}` : ""}`);
}

export async function saveLeaguePhaseDates(formData: FormData) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) calendarError("Supabase non configurato.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) calendarError("Sessione scaduta.");
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("phase_dates_json") ?? "{}"));
  } catch {
    calendarError("Date delle fasi non valide.");
  }
  const values = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  if (!values) calendarError("Date delle fasi non valide.");
  if (Object.values(values).some((value) => value !== "" && !isPhaseDate(value))) {
    calendarError("Inserisci soltanto date valide.");
  }
  const phaseDates = normalizePhaseDates(Object.fromEntries(datedLeagueTransitions.map((key) => [key, values[key]])));
  const season = await supabase.from("seasons").select("id,timeline_moment,phase_dates").eq("is_active", true).maybeSingle();
  if (season.error || !season.data) calendarError(season.error?.message ?? "Nessuna stagione attiva.");
  const validationErrors = phaseCalendarValidationErrors({
    dates: phaseDates,
    previousDates: normalizePhaseDates(season.data.phase_dates),
    currentMoment: leagueMomentFromSeason(season.data),
    today: todayInRome(),
  });
  if (validationErrors.length) calendarError(validationErrors.join(" "));
  const update = await supabase.from("seasons").update({ phase_dates: phaseDates }).eq("id", season.data.id);
  if (update.error) calendarError(update.error.message);
  revalidateLeaguePages();
  redirect("/admin/calendario?dates=1");
}

async function performLeagueSeasonAdvance(
  commitPhase: (changes: Record<string, unknown>) => ReturnType<Supabase["rpc"]>,
  seasonName: string,
  state: EditableLeagueState,
  currentHistory: ReturnType<typeof buildCurrentHistoryImports>,
  history: Awaited<ReturnType<typeof preparePhaseBackup>>["history_snapshot"],
  winningRoster: HistoryWinningRosterContent,
) {

  try {
    const advance = calculateLeagueAdvance({
      seasonName,
      rosterEntries: state.rosterEntries,
      qualifyingOfferRights: state.qualifyingOfferRights,
      playerList: state.playerList,
    });
    if (advance.invalidScheduledCutPlayers.length) {
      throw new Error("Esistono tagli programmati non più validi: annullali prima di avanzare.");
    }
    if (advance.excessiveScheduledCutsByTeam.length) {
      throw new Error("Sono stati programmati più tagli del necessario: annulla quelli eccedenti prima di avanzare.");
    }
    if (Object.keys(advance.remainingOverflowByTeam).length) {
      throw new Error("Restano slot roster da liberare per la prossima offseason.");
    }
    const historyPayload = buildAutomaticHistoryArchive(history, currentHistory);
    const nextState = {
      ...state,
      rosterEntries: advance.rosterEntries,
      qualifyingOfferRights: advance.qualifyingOfferRights,
      playerList: advance.playerList,
      playerListStatus: "offseason" as const,
    };
    const response = await commitPhase({
      state_payload: nextState,
      next_season_name: advance.nextSeasonName,
      history_payload: historyPayload,
      competition_payload: defaultCompetitionMap(state.teams.length),
      expected_playoff: currentHistory.playoffSnapshot,
      winning_roster: winningRoster,
    });
    return response.error ? { error: response.error.message, nextSeasonName: null } : { error: null, nextSeasonName: advance.nextSeasonName };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Dati della stagione non validi.", nextSeasonName: null };
  }
}

function revalidateLeaguePages() {
  [
    "/", "/squadre", "/giocatori", "/calendario", "/competizioni", "/storico", "/admin", "/admin/impostazioni",
    "/admin/team-option", "/admin/asta", "/admin/contratti", "/admin/free-agent", "/admin/scambi",
    "/admin/draft", "/admin/altre-operazioni", "/admin/storico", "/admin/contenuti", "/admin/calendario",
  ].forEach((route) => revalidatePath(route));
}

function phaseError(message: string): never {
  redirect(`/admin/impostazioni?error=${encodeURIComponent(message)}`);
}

function calendarError(message: string): never {
  redirect(`/admin/calendario?error=${encodeURIComponent(message)}`);
}
