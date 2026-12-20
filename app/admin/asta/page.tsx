import { adminOperationError } from "@/lib/admin-operation-error";
import { AuctionPanel } from "./auction-panel";
import { loadEditableLeagueState } from "@/lib/league-state";
import { calculateCapSpace, followingSeasonName, seasonEndYear, shouldCountTeamOptions } from "@/lib/season-time";
import { leagueMomentFromSeason, operationWindows } from "@/lib/league-moments";
import { requireActiveSeason } from "@/lib/active-season";
import { loadAuctionAssignmentUndos } from "@/lib/auction-assignment-undos";
import { legalAuctionContextualDestinations } from "@/lib/auction-management";
import { freeReleaseReasonAvailability } from "@/lib/free-release";
import { buildRoleMinimumAlerts, formatRoleMinimumMissing } from "@/lib/admin-alerts";
import { contextualStretchYears } from "@/lib/stretch-provision";

export default async function AuctionAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; updated?: string; reverted?: string; onlyAstabili?: string }>;
}) {
  const query = await searchParams;
  const [activeSeason, leagueState] = await Promise.all([
    requireActiveSeason(),
    loadEditableLeagueState(),
  ]);
  const seasonName = activeSeason.season.name;
  const phase = activeSeason.season.status;
  const leagueMoment = leagueMomentFromSeason(activeSeason.season);
  const auctionOpen = operationWindows.auction(leagueMoment) && leagueState.playerListStatus === "published";
  const incompleteRosters = buildRoleMinimumAlerts(leagueState, leagueMoment);
  const currentDraftYear = Number(seasonName.slice(0, 4));
  const pendingDraftPicks = Number.isInteger(currentDraftYear)
    ? leagueState.draftAssets.filter((asset) => asset.year === currentDraftYear).length
    : 0;
  const countTeamOptions = shouldCountTeamOptions(
    phase as "offseason" | "auction" | "regular_season",
    activeSeason.season.team_options_resolved,
  );
  const capSeasons = [seasonName, followingSeasonName(seasonName), followingSeasonName(seasonName, 2)];
  const assignmentUndos = auctionOpen
    ? await loadAuctionAssignmentUndos(activeSeason.supabase, seasonName, leagueState.rosterEntries)
    : {};

  const teams = leagueState.teams.map((team) => {
    const entries = leagueState.rosterEntries.filter((entry) => entry.teamCode === team.code);
    const active = entries.filter((entry) => entry.state === "active");
    const spaces = capSeasons.map((targetSeason, index) => calculateCapSpace({
      entries: entries.filter((entry) => index !== 0 || entry.state !== "active" || entry.slot !== "dpe"),
      seasonName: targetSeason,
      optionSeasonName: seasonName,
      countTeamOptions,
    }));
    return {
      code: team.code,
      twoWaySlotLimit: leagueState.twoWaySlotLimit,
      name: team.name,
      spaces: spaces as [number, number, number],
      slots: {
        regular: active.filter((entry) => entry.slot === "regular").length,
        two_way: active.filter((entry) => entry.slot === "two_way").length,
        g_league: active.filter((entry) => entry.slot === "g_league").length,
      },
      cutPlayerNames: entries
        .filter((entry) => entry.state === "cut")
        .map((entry) => entry.name)
        .sort((left, right) => left.localeCompare(right, "it")),
      players: active
        .filter((entry) => entry.slot !== "dpe")
        .map((entry) => {
          const listedPlayer = leagueState.playerList.find((player) => player.name === entry.name);
          return {
            name: entry.name,
            role: entry.role ?? null,
            cost: entry.cost,
            contract: entry.contract,
            pendingAuctionContract: entry.auctionPrice !== undefined && entry.contractStartSeason === seasonName,
            teamOptionFinalYear: entry.teamOptionFinalYear,
            slot: entry.slot as "regular" | "two_way" | "g_league",
            cuttable: true,
            stretchOptions: contextualStretchYears(entry, seasonEndYear(seasonName) ?? 0),
            freeReleasable: freeReleaseReasonAvailability(
              "one_credit_team_option",
              leagueMoment,
              {
                ...entry,
                rookie: listedPlayer?.rookie ?? false,
                under23: listedPlayer?.under23 ?? false,
              },
              seasonName,
            ).available,
            charges: capSeasons.map((targetSeason) => 1000 - calculateCapSpace({
              entries: [entry],
              seasonName: targetSeason,
              optionSeasonName: seasonName,
              countTeamOptions,
            })) as [number, number, number],
            moveDestinations: legalAuctionContextualDestinations({
              entry,
              rookie: listedPlayer?.rookie ?? false,
              under23: listedPlayer?.under23 ?? false,
              seasonName,
              moment: leagueMoment,
            }),
          };
        })
        .sort((left, right) => left.name.localeCompare(right.name, "it")),
    };
  });

  const rows = leagueState.playerList.map((player, index) => {
    const roster = leagueState.rosterEntries.find((entry) => entry.name === player.name && entry.state === "active");
    const qualifying = roster
      ? undefined
      : leagueState.qualifyingOfferRights.find((right) => right.playerName === player.name);
    return {
      ...player,
      listOrder: index + 1,
      roster: roster ? {
        teamCode: roster.teamCode,
        cost: roster.cost,
        contract: roster.contract,
        slot: roster.slot,
        auctionAcquisition: roster.auctionAcquisition,
        pendingAuctionContract: roster.auctionPrice !== undefined && roster.contractStartSeason === seasonName,
        teamOptionFinalYear: roster.teamOptionFinalYear,
        freeAgentSignedSeason: roster.freeAgentSignedSeason,
        endedPreviousSeasonInGLeague: roster.endedPreviousSeasonInGLeague,
        contractStartSeason: roster.contractStartSeason,
        twoWayPromotionLocked: roster.twoWayPromotionLocked,
        freeReleaseEligible: freeReleaseReasonAvailability(
          "one_credit_team_option",
          leagueMoment,
          {
            ...roster,
            rookie: player.rookie,
            under23: player.under23,
          },
          seasonName,
        ).available,
        charges: capSeasons.map((targetSeason) => 1000 - calculateCapSpace({
          entries: [roster],
          seasonName: targetSeason,
          optionSeasonName: seasonName,
          countTeamOptions,
        })) as [number, number, number],
      } : null,
      qualifying: qualifying ? {
        teamCode: qualifying.teamCode,
        amount: qualifying.qualifyingAmount,
      } : null,
    };
  });

  return (
    <section className="section page-top admin-dashboard auction-admin-page">
      <div className="auction-backup-action">
        {operationWindows.auction(leagueMoment) ? (
          <a className="button secondary" href="/admin/backup/asta">Excel di emergenza asta</a>
        ) : (
          <button className="button secondary" type="button" disabled>Excel di emergenza asta</button>
        )}
      </div>
      {query.updated && <p className="notice success">{query.updated}</p>}
      {query.reverted && <p className="notice success">Assegnazione d’asta annullata e situazione precedente ripristinata.</p>}
      {query.error && <p className="notice error">{adminOperationError(query.error, "Operazione non riuscita")}</p>}
      {auctionOpen && incompleteRosters.length > 0 && (
        <section className="notice error auction-roster-completion" role="alert">
          <strong>{incompleteRosters.length} {incompleteRosters.length === 1 ? "squadra non completa" : "squadre non complete"}</strong>
          <ul>{incompleteRosters.map((team) => (
            <li key={team.teamCode}><b>{team.teamCode}</b>: {formatRoleMinimumMissing(team)}</li>
          ))}</ul>
        </section>
      )}
      {auctionOpen && incompleteRosters.length === 0 && (
        <p className="notice success auction-roster-completion" role="status">
          <strong>Tutte le squadre rispettano i minimi di 5 G, 5 A e 3 C.</strong>
        </p>
      )}
      {leagueState.playerListStatus !== "published" && <p className="notice">Pubblica il listone ufficiale per rendere operativo il pannello asta.</p>}
      {leagueState.playerListStatus === "published" && !auctionOpen && <p className="notice">Il pannello è operativo da Inizio asta fino a Termine asta.</p>}
      {auctionOpen && pendingDraftPicks > 0 && (
        <p className="notice error">Concludi prima il Draft {currentDraftYear}: restano {pendingDraftPicks} scelte da assegnare. Il pannello resta consultabile, ma tutte le operazioni sono bloccate.</p>
      )}
      <AuctionPanel rows={rows} teams={teams} phase={auctionOpen ? "auction" : "closed"} seasonName={seasonName} pendingDraftPicks={pendingDraftPicks} assignmentUndos={assignmentUndos} initialOnlyAuctionable={query.onlyAstabili === "1"} />
    </section>
  );
}
