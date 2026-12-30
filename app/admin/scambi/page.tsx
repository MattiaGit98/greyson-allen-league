import { adminOperationError } from "@/lib/admin-operation-error";
import { loadEditableLeagueState } from "@/lib/league-state";
import { calculateCapSpace, followingSeasonName, seasonEndYear, shouldCountTeamOptions } from "@/lib/season-time";
import { TradeBuilder } from "./trade-builder";
import { registerTrade } from "./actions";
import { hasReachedMoment, leagueMomentFromSeason, operationWindows, tradeDeadlineHasPassed, tradesAreSuspendedForAuction } from "@/lib/league-moments";
import { legalSlotDestinations, type ManagedRosterSlot } from "@/lib/slot-eligibility";
import { isUnresolvedTeamOption } from "@/lib/team-option-contract";
import { nextDraftYear } from "@/lib/draft-positions";
import { fourthDraftVirtualPicks } from "@/lib/future-draft-picks";
import { existingTradeClauseAgreements, tradePickId, tradePlayerId, tradeQualifyingOfferId } from "@/lib/trade-state";
import { buildSignAndTradeProvisional, type SignAndTradeRequest } from "@/lib/sign-and-trade";
import { requireActiveSeason } from "@/lib/active-season";
import { dpeCountsForRoleMinimums, roleMinimumChecksApply } from "@/lib/role-minimums";
import { contextualStretchYears } from "@/lib/stretch-provision";
import { tradeStretchContracts } from "@/lib/trade-stretch";

export default async function TradesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const [activeSeason, rawLeagueState] = await Promise.all([
    requireActiveSeason(),
    loadEditableLeagueState(),
  ]);
  const phase = activeSeason.season.status;
  const seasonName = activeSeason.season.name;
  const leagueMoment = leagueMomentFromSeason(activeSeason.season);
  const tradesOpen = operationWindows.trades(leagueMoment);
  const tradesSuspendedForAuction = tradesAreSuspendedForAuction(leagueMoment);
  let signAndTrade = null;
  let signAndTradeError = "";
  const signAndTradeRequest = parseSignAndTradeRequest(query);
  if (signAndTradeRequest && !tradesOpen) {
    signAndTradeError = "Il mercato degli scambi è chiuso.";
  } else if (signAndTradeRequest) {
    try {
      signAndTrade = buildSignAndTradeProvisional({
        state: rawLeagueState,
        request: signAndTradeRequest,
        seasonName,
        phase,
        moment: leagueMoment,
      });
    } catch (error) {
      signAndTradeError = error instanceof Error ? error.message : "Sign and trade non valido.";
    }
  }
  const leagueState = signAndTrade?.state ?? rawLeagueState;
  const countTeamOptions = shouldCountTeamOptions(
    phase,
    activeSeason.season.team_options_resolved,
  );
  const capSeasons = [
    seasonName,
    followingSeasonName(seasonName),
    followingSeasonName(seasonName, 2),
  ];
  const officialPlayers = new Map(leagueState.playerList.map((player) => [normalizePlayerName(player.name), player]));
  const firstTradableDraft = nextDraftYear(leagueState.draftAssets);
  const tradableDraftYears = firstTradableDraft === null
    ? []
    : [firstTradableDraft, firstTradableDraft + 1, firstTradableDraft + 2];
  const protectionCounterpartyDraftYears = firstTradableDraft === null
    ? []
    : [...tradableDraftYears, firstTradableDraft + 3];
  const existingClauseAgreements = existingTradeClauseAgreements(
    leagueState.draftAssets,
    leagueState.teams.map((team) => team.code),
  );
  const virtualFourthDraftPicks = fourthDraftVirtualPicks(leagueState.draftAssets, leagueState.teams);
  const stretchContracts = tradeStretchContracts(leagueState.rosterEntries, seasonName, countTeamOptions);

  const tradeTeams = leagueState.teams.map((team) => {
    const teamEntries = leagueState.rosterEntries.filter((entry) => entry.teamCode === team.code);
    const scheduledCost = (entry: (typeof teamEntries)[number], targetSeason: string) => (
      1000 - calculateCapSpace({
        entries: [entry],
        seasonName: targetSeason,
        optionSeasonName: seasonName,
        countTeamOptions,
      })
    );
    return {
      code: team.code,
      twoWaySlotLimit: leagueState.twoWaySlotLimit,
      name: team.name,
      stretchContracts: stretchContracts.filter((entry) => entry.teamCode === team.code),
      currentSeasonName: seasonName,
      provisionalSigningCost: signAndTrade?.signerTeamCode === team.code ? signAndTrade.signingEntry.cost : 0,
      currentCost: 1000 - calculateCapSpace({
        entries: rawLeagueState.rosterEntries.filter((entry) => (
          entry.teamCode === team.code && (entry.state !== "active" || entry.slot !== "dpe")
        )),
        seasonName,
        optionSeasonName: seasonName,
        countTeamOptions,
      }),
      futureCosts: capSeasons.slice(1).map((futureSeason) => ({
        seasonName: futureSeason,
        currentCost: 1000 - calculateCapSpace({
          entries: teamEntries,
          seasonName: futureSeason,
          optionSeasonName: seasonName,
          countTeamOptions,
        }),
      })),
      cutPlayerNames: teamEntries
        .filter((entry) => entry.state === "cut")
        .map((entry) => entry.name)
        .sort((left, right) => left.localeCompare(right, "it")),
      qualifyingOffers: leagueState.qualifyingOfferRights
        .filter((right) => right.teamCode === team.code)
        .map((right) => ({
          id: tradeQualifyingOfferId(team.code, right.playerName),
          playerName: right.playerName,
          amount: right.qualifyingAmount,
        }))
        .sort((left, right) => left.playerName.localeCompare(right.playerName, "it")),
      players: teamEntries
      .filter((entry) => entry.teamCode === team.code && entry.state === "active")
      .map((entry) => ({
        id: tradePlayerId(team.code, entry.name),
        name: entry.name,
        cost: entry.cost,
        capCost: scheduledCost(entry, seasonName),
        futureCapCosts: Object.fromEntries(capSeasons.slice(1).map((futureSeason) => (
          [futureSeason, scheduledCost(entry, futureSeason)]
        ))),
        contract: entry.contract,
        newSigning: entry.name === signAndTrade?.playerName && entry.teamCode === signAndTrade.signerTeamCode,
        role: (() => {
          const role = officialPlayers.get(normalizePlayerName(entry.name))?.role;
          return role && role !== "X" ? role : null;
        })(),
        slot: entry.slot,
        cuttable: !isUnresolvedTeamOption(entry, leagueMoment, seasonName),
        stretchOptions: contextualStretchYears(entry, seasonEndYear(seasonName) ?? 0),
        movementDestinations: entry.slot === "dpe"
          ? []
          : legalSlotDestinations(
            {
              ...entry,
              slot: entry.slot as ManagedRosterSlot,
              rookie: officialPlayers.get(normalizePlayerName(entry.name))?.rookie ?? false,
              under23: officialPlayers.get(normalizePlayerName(entry.name))?.under23 ?? false,
            },
            seasonName,
            leagueMoment,
          ).filter((destination) => destination !== entry.slot),
        allowedDestinations: entry.slot === "dpe"
          ? ["dpe" as const]
          : orderCurrentSlotFirst(
            entry.slot,
            legalSlotDestinations(
              {
                ...entry,
                slot: entry.slot as ManagedRosterSlot,
                rookie: officialPlayers.get(normalizePlayerName(entry.name))?.rookie ?? false,
                under23: officialPlayers.get(normalizePlayerName(entry.name))?.under23 ?? false,
              },
              seasonName,
              leagueMoment,
            ),
          ),
      }))
      .sort((left, right) => left.name.localeCompare(right.name, "it")),
    picks: [
      ...leagueState.draftAssets.map((pick, index) => ({ pick, id: tradePickId(pick.teamCode, index, pick), virtual: false })),
      ...virtualFourthDraftPicks.map(({ id, virtual: _virtual, ...pick }) => ({ pick, id, virtual: true })),
    ]
      .filter(({ pick }) => pick.teamCode === team.code)
      .filter(({ pick }) => protectionCounterpartyDraftYears.includes(pick.year))
      .map(({ pick, id, virtual }) => ({
        id,
        label: pick.label,
        round: pick.round,
        year: pick.year,
        originOrOverall: pick.originOrOverall,
        hasExistingCondition: Boolean(pick.clauseResolution) || /protetta|swap|contropartita|c\.p\./i.test(pick.label),
        tradable: tradableDraftYears.includes(pick.year),
        virtual,
      }))
      .sort((left, right) => (
        left.year - right.year
        || left.round.localeCompare(right.round, "it")
        || String(left.originOrOverall).localeCompare(String(right.originOrOverall), "it", { numeric: true })
      )),
    };
  });

  return (
    <section className="section page-top admin-dashboard">
      {query.updated && <p className="notice success">{query.updated}</p>}
      {query.error && <p className="notice error">{adminOperationError(query.error, "Operazione non riuscita")}</p>}
      {signAndTradeError && <p className="notice error">Sign and trade non disponibile: {signAndTradeError}</p>}
      {!tradesOpen && <p className="notice">
        {tradesSuspendedForAuction ? "Gli scambi ordinari sono sospesi durante l’asta." : "Il mercato degli scambi è chiuso dopo la trade deadline."} Da qui puoi registrare soltanto una rettifica dell’admin.
      </p>}
      <TradeBuilder
        phase={phase}
        tradeDeadlinePassed={tradeDeadlineHasPassed(leagueMoment)}
        tradesOpen={tradesOpen}
        qualifyingOfferTransfersOpen={!hasReachedMoment(leagueMoment, "auction_completed")}
        enforceOffseasonCap={!hasReachedMoment(leagueMoment, "auction_completed")}
        enforceRoleMinimums={roleMinimumChecksApply(phase, leagueMoment)}
        includeDpeInRoleMinimums={dpeCountsForRoleMinimums(leagueMoment)}
        tradableDraftYears={tradableDraftYears}
        protectionCounterpartyDraftYears={protectionCounterpartyDraftYears}
        existingClauseAgreements={existingClauseAgreements}
        signAndTrade={signAndTrade && signAndTradeRequest ? {
          request: signAndTradeRequest,
          signerTeamCode: signAndTrade.signerTeamCode,
          playerName: signAndTrade.playerName,
          signingEntryId: signAndTrade.signingEntryId,
          label: signAndTrade.label,
        } : null}
        teams={tradeTeams}
        registerAction={registerTrade}
      />
    </section>
  );
}

function parseSignAndTradeRequest(query: Record<string, string | undefined>): SignAndTradeRequest | null {
  if (query.sign_kind === "free_agent") {
    return {
      kind: "free_agent",
      playerSource: query.sign_source === "outside" ? "outside" : "list",
      playerName: query.sign_player ?? "",
      playerRole: (["G", "A", "C", "X"] as const).find((role) => role === query.sign_role) ?? "",
      realTeam: query.sign_real_team ?? "",
      signerTeamCode: (query.sign_team ?? "").toUpperCase(),
      price: Number(query.sign_price),
      destinationSlot: query.sign_slot === "two_way" ? "two_way" : "regular",
    };
  }
  return null;
}

function normalizePlayerName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("it-IT");
}

function orderCurrentSlotFirst<T extends string>(current: T, slots: T[]) {
  return [current, ...slots.filter((slot) => slot !== current)];
}
