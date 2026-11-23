import type { AuctionAcquisitionKind } from "@/lib/league-types";
import { loadEditableLeagueState } from "@/lib/league-state";
import { calculateCapSpace, followingSeasonName, seasonEndYear, shouldCountTeamOptions } from "@/lib/season-time";
import { leagueMomentFromSeason, operationWindows, type LeagueMoment } from "@/lib/league-moments";
import { entriesForDpeAdjustedCap } from "@/lib/dpe-rules";
import { requireActiveSeason } from "@/lib/active-season";
import { isAnnualTeamOptionContract, isRookieExtensionContract, isRookieExtensionDecisionDue } from "@/lib/team-option-contract";
import { buildSeasonEndCutPlan, rosterEntryKey } from "@/lib/league-advance";
import { normalizePhaseDates, playoffTeamOptionWindowOpen, todayInRome } from "@/lib/phase-calendar";

export type AdminRosterPlayer = {
  id: string;
  name: string;
  cost: number;
  currentCapCost: number;
  contract: string;
  expiryYear: number | null;
  role: "G" | "A" | "C" | null;
  slot: "regular" | "two_way" | "g_league" | "dpe";
  state: "active" | "cut";
  isTeamOption: boolean;
  hasAnnualTeamOption: boolean;
  isRookieExtension: boolean;
  isRookieExtensionDue: boolean;
  hasQualifyingRight: boolean;
  isExtensionEligible: boolean;
  stretchProvisionApplied: boolean;
  buyoutApplied: boolean;
  rookie: boolean;
  under23: boolean;
  auctionAcquisition?: AuctionAcquisitionKind;
  auctionPrice?: number;
  teamOptionBaseCost?: number;
  teamOptionFinalYear?: number;
  freeAgentSignedSeason?: string;
  endedPreviousSeasonInGLeague?: boolean;
  contractStartSeason?: string;
  twoWayPromotionLocked?: boolean;
  playoffTeamOptionUsedSeason?: string;
  dpeAppliedSeasons?: string[];
  dpeActivatedAfterDeadline?: boolean;
  dpeActivatedAfterAuction?: boolean;
  dpeSeasonEndReintegratedSeasons?: string[];
  scheduledSeasonEndCut?: string;
  seasonEndCutEligible: boolean;
};

export type AdminRosterTeam = {
  code: string;
  name: string;
  space: number;
  spaceBeforeOptions: number;
  nextSpace: number;
  followingSpace: number;
  seasonEndProjectedRegularSlots: number;
  seasonEndProjectedRegularSlotsAfterScheduledCuts: number;
  seasonEndRemainingOverflow: number;
  seasonEndScheduledCuts: number;
  players: AdminRosterPlayer[];
};

export type AdminOperationContext = {
  twoWaySlotLimit?: number;
  phase: string;
  seasonName: string;
  seasonEndYear: number;
  teamOptionsResolved: boolean;
  tradeDeadlinePassed: boolean;
  leagueMoment: LeagueMoment;
  playoffTeamOptionOpen: boolean;
  teams: AdminRosterTeam[];
};

export async function getAdminOperationContext(): Promise<AdminOperationContext> {
  const [leagueState, activeSeason] = await Promise.all([
    loadEditableLeagueState(),
    requireActiveSeason(),
  ]);
  const phase = activeSeason.season.status;
  const seasonName = activeSeason.season.name;
  const currentSeasonEndYear = seasonEndYear(seasonName);
  if (currentSeasonEndYear === null) throw new Error(`Annata attiva non valida: ${seasonName}.`);
  const teamOptionsResolved = activeSeason.season.team_options_resolved;
  const tradeDeadlinePassed = activeSeason.season.trade_deadline_passed;
  const leagueMoment = leagueMomentFromSeason(activeSeason.season);
  const seasonEndCutPlan = operationWindows.scheduledCut(leagueMoment)
    ? buildSeasonEndCutPlan({
      seasonName,
      rosterEntries: leagueState.rosterEntries,
      qualifyingOfferRights: leagueState.qualifyingOfferRights,
      playerList: leagueState.playerList,
    })
    : null;
  const seasonEndCutEligibleKeys = new Set(seasonEndCutPlan?.projectedRegularKeys ?? []);
  const playerDetails = new Map(leagueState.playerList.map((player) => [
    player.name.trim().toLocaleLowerCase("it-IT"),
    player,
  ]));
  const countTeamOptions = shouldCountTeamOptions(
    phase as "offseason" | "auction" | "regular_season",
    teamOptionsResolved,
  );

  return {
    phase,
    twoWaySlotLimit: leagueState.twoWaySlotLimit,
    seasonName,
    teamOptionsResolved,
    tradeDeadlinePassed,
    leagueMoment,
    playoffTeamOptionOpen: playoffTeamOptionWindowOpen(leagueMoment, normalizePhaseDates(activeSeason.season.phase_dates), todayInRome()),
    seasonEndYear: currentSeasonEndYear,
    teams: leagueState.teams.map((team) => {
      const entries = leagueState.rosterEntries.filter((entry) => entry.teamCode === team.code);
      const capSpaceFor = (targetSeasonName: string, isCurrentSeason = false) => calculateCapSpace({
        entries: entriesForDpeAdjustedCap(entries, isCurrentSeason ? 0 : 1),
        seasonName: targetSeasonName,
        optionSeasonName: seasonName,
        countTeamOptions,
      });
      const capSpaceBeforeOptions = calculateCapSpace({
        entries: entries.filter((entry) => entry.state !== "active" || entry.slot !== "dpe"),
        seasonName,
        optionSeasonName: seasonName,
        countTeamOptions: false,
      });
      const nextSeasonName = followingSeasonName(seasonName);
      const followingSeason = followingSeasonName(seasonName, 2);
      return {
        code: team.code,
        name: team.name,
        space: capSpaceFor(seasonName, true),
        spaceBeforeOptions: capSpaceBeforeOptions,
        nextSpace: capSpaceFor(nextSeasonName),
        followingSpace: capSpaceFor(followingSeason),
        seasonEndProjectedRegularSlots: seasonEndCutPlan?.projectedRegularSlotsByTeam[team.code] ?? 0,
        seasonEndProjectedRegularSlotsAfterScheduledCuts: seasonEndCutPlan?.projectedRegularSlotsAfterScheduledCutsByTeam[team.code] ?? 0,
        seasonEndRemainingOverflow: seasonEndCutPlan?.remainingOverflowByTeam[team.code] ?? 0,
        seasonEndScheduledCuts: seasonEndCutPlan?.validScheduledCuts.filter((entry) => entry.teamCode === team.code).length ?? 0,
        players: entries.map((entry, index) => {
          const listPlayer = entry.state === "active"
            ? playerDetails.get(entry.name.trim().toLocaleLowerCase("it-IT"))
            : undefined;
          const expiry = entry.contract.match(/\d{2}/)?.[0];
          const fullExpiryYear = expiry
            ? Math.floor(currentSeasonEndYear / 100) * 100 + Number(expiry)
            : null;
          return {
            id: `${team.code}:${index}:${entry.name}`,
            name: entry.name,
            cost: entry.cost,
            currentCapCost: 1000 - calculateCapSpace({
              entries: [entry],
              seasonName,
              optionSeasonName: seasonName,
              countTeamOptions,
            }),
            contract: entry.contract,
            expiryYear: fullExpiryYear,
            role: listPlayer && listPlayer.role !== "X" ? listPlayer.role : null,
            slot: entry.slot,
            state: entry.state,
            isTeamOption: entry.contract === "T.O.",
            hasAnnualTeamOption: isAnnualTeamOptionContract(entry),
            isRookieExtension: isRookieExtensionContract(entry),
            isRookieExtensionDue: isRookieExtensionDecisionDue(entry, seasonName),
            hasQualifyingRight: entry.contract.includes("(Q)"),
            isExtensionEligible: entry.contract.includes("(E)"),
            stretchProvisionApplied: entry.stretchProvisionApplied === true,
            buyoutApplied: entry.buyoutApplied === true,
            rookie: listPlayer?.rookie ?? false,
            under23: listPlayer?.under23 ?? false,
            auctionAcquisition: entry.auctionAcquisition,
            auctionPrice: entry.auctionPrice,
            teamOptionBaseCost: entry.teamOptionBaseCost,
            teamOptionFinalYear: entry.teamOptionFinalYear,
            freeAgentSignedSeason: entry.freeAgentSignedSeason,
            endedPreviousSeasonInGLeague: entry.endedPreviousSeasonInGLeague,
            contractStartSeason: entry.contractStartSeason,
            twoWayPromotionLocked: entry.twoWayPromotionLocked,
            playoffTeamOptionUsedSeason: entry.playoffTeamOptionUsedSeason,
            dpeAppliedSeasons: entry.dpeAppliedSeasons,
            dpeActivatedAfterDeadline: entry.dpeActivatedAfterDeadline,
            dpeActivatedAfterAuction: entry.dpeActivatedAfterAuction,
            dpeSeasonEndReintegratedSeasons: entry.dpeSeasonEndReintegratedSeasons,
            scheduledSeasonEndCut: entry.scheduledSeasonEndCut,
            seasonEndCutEligible: seasonEndCutEligibleKeys.has(rosterEntryKey(entry)),
          };
        }),
      };
    }),
  };
}
