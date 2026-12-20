import { adminOperationError } from "@/lib/admin-operation-error";
import { loadCompetitionState } from "@/lib/competition-store";
import { resolveWinningRoster } from "@/lib/winning-roster";
import {
  leagueMomentFromSeason,
  leagueMomentLabels,
  leagueMoments,
  macroPhaseForMoment,
  momentIndex,
  nextLeagueTransition,
} from "@/lib/league-moments";
import { loadEditableLeagueState } from "@/lib/league-state";
import { buildLeagueTransitionPreview } from "@/lib/league-transition";
import { phaseStepLabels } from "@/lib/phase-backups";
import { requireActiveSeason } from "@/lib/active-season";
import { readPhaseRevision } from "@/lib/phase-revision";
import { PhaseAdvanceButton } from "./phase-advance-button";
import { AuctionEmergencyAutoDownload } from "./auction-emergency-auto-download";
import { loadPostAuctionContractDrafts } from "@/lib/post-auction-contract-store";
import { formatPhaseDate, normalizePhaseDates, phaseDateForTransition, todayInRome } from "@/lib/phase-calendar";

export default async function LeagueSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; advanced?: string; stepped?: string; auction_export?: string }> }) {
  const activeSeason = await requireActiveSeason();
  const revision = await readPhaseRevision(activeSeason.supabase);
  const { supabase, season, error: seasonError, configured } = activeSeason;
  const currentMoment = leagueMomentFromSeason(season);
  const transition = nextLeagueTransition(currentMoment);
  const [query, state, currentHistory, contractDrafts] = await Promise.all([
    searchParams,
    loadEditableLeagueState(),
    transition === "season_end" ? loadCompetitionState() : null,
    transition === "contract_delivery" ? loadPostAuctionContractDrafts(season.name) : [],
  ]);
  const phaseDates = normalizePhaseDates(season.phase_dates);
  const nextPhaseDate = phaseDateForTransition(phaseDates, transition);
  const todayIso = todayInRome();
  const nextSeasonName = transition === "season_end"
    ? `${Number(season.name.slice(0, 4)) + 1}/${String((Number(season.name.slice(0, 4)) + 2) % 100).padStart(2, "0")}`
    : season.name;
  const preview = buildLeagueTransitionPreview({
    currentMoment,
    seasonName: season.name,
    state,
    currentHistorySeason: currentHistory?.season.name,
    winningRoster: currentHistory ? resolveWinningRoster(currentHistory.competitions.Playoff, state.teams, state.rosterEntries) : undefined,
    contractDrafts,
  });
  return (
    <section className="section page-top admin-settings">
      {query.stepped && <p className="notice success">Passaggio completato: {phaseStepLabels[query.stepped] ?? query.stepped}.</p>}
      {query.stepped === "auction_start" && currentMoment === "auction_start" && query.auction_export && (
        <AuctionEmergencyAutoDownload exportId={query.auction_export} />
      )}
      {query.advanced && <p className="notice success">Stagione conclusa. La lega è ora nell’offseason {query.advanced}.</p>}
      {query.error && <p className="notice error">{adminOperationError(query.error, "Operazione non riuscita")}</p>}
      {seasonError && <p className="notice error">Aggiornamento SQL dei momenti della lega non ancora applicato: {seasonError.message}</p>}
      {!supabase && <p className="notice">Configurazione non disponibile.</p>}

      <div className="league-moment-topline">
        <div><span>Macro-fase</span><strong>{macroPhaseForMoment(currentMoment) === "offseason" ? "Offseason" : "Stagione"}</strong></div>
        <div><span>Annata</span><strong>{season.name}</strong></div>
      </div>

      <section className="league-moment-board">
        <MomentGroup title="Offseason" moments={leagueMoments.slice(0, 3)} currentMoment={currentMoment} />
        <MomentGroup title="Stagione" moments={leagueMoments.slice(3)} currentMoment={currentMoment} includeSeasonEnd />
      </section>

      <section className="phase-progress-card moment-progress-card">
        <div><span>Ultimo momento concluso</span><strong>{season.name} · {leagueMomentLabels[currentMoment]}</strong></div>
        <b>→</b>
        <div><span>Prossimo passaggio</span><strong>{nextSeasonName} · {leagueMomentLabels[transition]}</strong></div>
        {configured
          ? <PhaseAdvanceButton key={revision} revision={revision} seasonName={season.name} currentMoment={currentMoment} currentLabel={`${season.name} · ${leagueMomentLabels[currentMoment]}`} nextLabel={`${nextSeasonName} · ${leagueMomentLabels[transition]}`} preview={preview} missingPhaseDate={!nextPhaseDate} phaseDateNotReached={Boolean(nextPhaseDate && nextPhaseDate > todayIso)} />
          : <button className="button primary" type="button" disabled>Esegui il prossimo passaggio</button>}
      </section>

      {!nextPhaseDate && <p className="notice">Inserisci la data della prossima fase prima di poter avanzare.</p>}
      {nextPhaseDate && nextPhaseDate > todayIso && <p className="notice">Il prossimo passaggio sarà disponibile dal {formatPhaseDate(nextPhaseDate)}.</p>}
      {nextPhaseDate && nextPhaseDate < todayIso && <p className="notice error">La data della prossima fase è trascorsa: avanza la lega oppure correggi il calendario della lega.</p>}
    </section>
  );
}

function MomentGroup({ title, moments, currentMoment, includeSeasonEnd = false }: { title: string; moments: readonly (typeof leagueMoments)[number][]; currentMoment: (typeof leagueMoments)[number]; includeSeasonEnd?: boolean }) {
  return (
    <section className="league-moment-group">
      <span>{title}</span>
      <div>
        {moments.map((moment) => {
          const completed = momentIndex(currentMoment) >= momentIndex(moment);
          return <div className={completed ? "completed" : ""} key={moment}><i>{completed ? "✓" : ""}</i><strong>{leagueMomentLabels[moment]}</strong></div>;
        })}
        {includeSeasonEnd && <div><i></i><strong>{leagueMomentLabels.season_end}</strong></div>}
      </div>
    </section>
  );
}
