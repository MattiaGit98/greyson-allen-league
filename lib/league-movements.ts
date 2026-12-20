import type { EditableLeagueState } from "./league-state";
import type { LeaguePhase } from "./league-types";
import { hasReachedMoment, operationWindows, type LeagueMoment } from "./league-moments";
import { changedSlotTeamCodes, findAllSlotOverflows, slotOverflowMessage } from "./roster-slot-limits";
import { salaryCapWarningsForSpaces } from "./cap-override";
import { entriesForDpeAdjustedCap } from "./dpe-rules";
import { withSimplifiedMovementRecap } from "./movement-recap";
import { calculateCapSpace, followingSeasonName, shouldCountTeamOptions } from "./season-time";
import type { createSupabaseServerClient } from "./supabase/server";
import {
  removeRolelessPlayersByName,
  removeRolelessPlayersLeavingRosters,
  rolelessNamesLeavingRoster,
} from "./roleless-player-list";

type Supabase = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

export type LeagueMovementDraft = {
  before: EditableLeagueState;
  after: EditableLeagueState;
  operationType: string;
  summary: string;
  seasonName?: string;
  undoBeforeMoment?: LeagueMoment;
};

export async function persistLeagueMovement(
  supabase: Supabase,
  before: EditableLeagueState,
  after: EditableLeagueState,
  operationType: string,
  summary: string,
) {
  const cleanedAfter = removeRolelessPlayersLeavingRosters(before, after);
  const affectedTeams = changedSlotTeamCodes(before.rosterEntries, cleanedAfter.rosterEntries);
  const slotErrors = findAllSlotOverflows(cleanedAfter.rosterEntries, affectedTeams, before).map(slotOverflowMessage);
  if (slotErrors.length) {
    return {
      data: null,
      error: {
        message: `${slotErrors.join(" ")} Libera prima uno slot adeguato e ripeti l'operazione.`,
      },
    };
  }
  return supabase.rpc("apply_league_state_movement", {
    expected_before_state: before,
    next_state: cleanedAfter,
    movement_type: operationType,
    movement_summary: withSimplifiedMovementRecap(operationType, summary),
  });
}

export async function persistLeagueMovements(
  supabase: Supabase,
  before: EditableLeagueState,
  after: EditableLeagueState,
  movements: LeagueMovementDraft[],
  resetDrafts?: { seasonName: string; teamCode: string; players: string[] },
) {
  if (!movements.length) {
    return { data: null, error: { message: "Nessun movimento da registrare." } };
  }
  const removedNames = new Set<string>();
  movements.forEach((movement) => rolelessNamesLeavingRoster(movement.before, movement.after)
    .forEach((name) => removedNames.add(name)));
  const cleanedAfter = removeRolelessPlayersByName(after, removedNames);
  const affectedTeams = changedSlotTeamCodes(before.rosterEntries, cleanedAfter.rosterEntries);
  const slotErrors = findAllSlotOverflows(cleanedAfter.rosterEntries, affectedTeams, before).map(slotOverflowMessage);
  if (slotErrors.length) {
    return {
      data: null,
      error: {
        message: `${slotErrors.join(" ")} Libera prima uno slot adeguato e ripeti l'operazione.`,
      },
    };
  }
  let previousState = before;
  const cleanedMovements = movements.map((movement) => {
    const cleanedMovement = {
      ...movement,
      before: previousState,
      after: removeRolelessPlayersByName(movement.after, removedNames),
    };
    previousState = cleanedMovement.after;
    return cleanedMovement;
  });
  const payload = {
    expected_before_state: before,
    next_state: cleanedAfter,
    movement_rows: cleanedMovements.map((movement) => ({
      before_state: movement.before,
      after_state: movement.after,
      operation_type: movement.operationType,
      summary: withSimplifiedMovementRecap(movement.operationType, movement.summary),
      season_name: movement.seasonName ?? null,
      undo_before_moment: movement.undoBeforeMoment ?? null,
    })),
  };
  if (resetDrafts?.players.length) {
    return supabase.rpc("apply_corrected_auction_prices", {
      ...payload,
      requested_season_name: resetDrafts.seasonName,
      requested_team_code: resetDrafts.teamCode,
      corrected_players: resetDrafts.players,
    });
  }
  return supabase.rpc("apply_league_state_movements", payload);
}

export function movementUndoWindowError({
  operationType,
  movementSeasonName,
  undoBeforeMoment,
  currentSeasonName,
  currentMoment,
  playoffWindowOpen = false,
  isLatestDraftChoice = false,
}: {
  operationType: string;
  movementSeasonName?: string | null;
  undoBeforeMoment?: string | null;
  currentSeasonName: string;
  currentMoment: LeagueMoment;
  playoffWindowOpen?: boolean;
  isLatestDraftChoice?: boolean;
}) {
  if (operationType === "ordine_draft_finale") {
    return "L'ordine definitivo del Draft non può essere annullato.";
  }
  if (movementSeasonName && movementSeasonName !== currentSeasonName) {
    return "I movimenti delle stagioni concluse non sono più annullabili.";
  }
  if (operationType === "scelta_draft") {
    if (!operationWindows.draft(currentMoment)) {
      return "Le scelte del Draft non possono più essere annullate dall'Inizio asta.";
    }
    return isLatestDraftChoice ? null : "Puoi annullare soltanto l'ultima scelta effettuata nel Draft in corso.";
  }
  if (!movementSeasonName) {
    return "Questo movimento non contiene l'annata necessaria per annullarlo in sicurezza.";
  }
  if (undoBeforeMoment === "auction_start" && !operationWindows.draft(currentMoment)) {
    return "Questo annullamento del Draft non può più essere modificato dall'Inizio asta.";
  }
  if (operationType === "team_option_playoff" || undoBeforeMoment === "free_agency_reopening") {
    if (hasReachedMoment(currentMoment, "free_agency_reopening")) {
      return "La segnalazione playoff non è più annullabile dalla Riapertura free agency.";
    }
    if (currentMoment !== "free_agency_end" || !playoffWindowOpen) {
      return "La segnalazione playoff è modificabile soltanto durante la postseason prima della Riapertura free agency.";
    }
  }
  if (operationType === "consegna_contratti") {
    return "La consegna dei contratti non può essere annullata dal registro movimenti.";
  }
  if ((operationType === "acquisto_asta" || undoBeforeMoment === "auction_completed") && !operationWindows.auction(currentMoment)) {
    return "Un'assegnazione d'asta non può più essere annullata o ripristinata dopo il Termine asta.";
  }
  const isRookieContractDecision = operationType === "team_option" || operationType === "rookie_extension";
  if (!isRookieContractDecision && undoBeforeMoment !== "team_option_deadline") return null;
  if (hasReachedMoment(currentMoment, "team_option_deadline")) {
    return "Le decisioni sui contratti da rookie non sono più annullabili dopo la relativa scadenza.";
  }
  return null;
}

export function draftChoiceBelongsToSeason(
  movementSeasonName: string | null | undefined,
  afterHistory: unknown,
  currentSeasonName: string,
) {
  if (movementSeasonName) return movementSeasonName === currentSeasonName;
  if (!Array.isArray(afterHistory)) return false;
  const draftYear = currentSeasonName.slice(0, 4);
  return afterHistory.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const record = entry as Record<string, unknown>;
    if (record.season !== draftYear || !record.content || typeof record.content !== "object") return false;
    const content = record.content as Record<string, unknown>;
    if (content.kind !== "draft" || !Array.isArray(content.rows)) return false;
    return content.rows.some((row) => (
      Boolean(row)
      && typeof row === "object"
      && typeof (row as Record<string, unknown>).player === "string"
      && Boolean(((row as Record<string, unknown>).player as string).trim())
    ));
  });
}

export function movementUndoMetadataFromState(value: unknown) {
  if (!value || typeof value !== "object") return { seasonName: null, undoBeforeMoment: null };
  const metadata = (value as Record<string, unknown>)._movementMeta;
  if (!metadata || typeof metadata !== "object") return { seasonName: null, undoBeforeMoment: null };
  const record = metadata as Record<string, unknown>;
  return {
    seasonName: typeof record.season_name === "string" ? record.season_name : null,
    undoBeforeMoment: typeof record.undo_before_moment === "string" ? record.undo_before_moment : null,
  };
}

export function buildMovementReversal(
  current: EditableLeagueState,
  before: EditableLeagueState,
  after: EditableLeagueState,
): EditableLeagueState {
  return {
    ...current,
    rosterEntries: sortRosterEntriesByBlock(restoreGroups(
      current.rosterEntries,
      before.rosterEntries,
      after.rosterEntries,
      (entry) => entry.name.trim().toLocaleLowerCase("it-IT"),
      "giocatori coinvolti",
    )),
    draftAssets: restoreGroups(
      current.draftAssets,
      before.draftAssets,
      after.draftAssets,
      (asset) => `${asset.year}|${asset.round}|${asset.originTeamCode ?? asset.originOrOverall}`,
      "scelte coinvolte",
    ),
    qualifyingOfferRights: restoreGroups(
      current.qualifyingOfferRights,
      before.qualifyingOfferRights,
      after.qualifyingOfferRights,
      (right) => right.playerName.trim().toLocaleLowerCase("it-IT"),
      "qualifying offer coinvolte",
    ),
    playerList: restoreGroups(
      current.playerList,
      before.playerList,
      after.playerList,
      (player) => player.name.trim().toLocaleLowerCase("it-IT"),
      "giocatori del listone coinvolti",
    ),
  };
}

export function movementReversalSlotErrors(
  current: EditableLeagueState,
  restored: EditableLeagueState,
) {
  const affectedTeams = changedSlotTeamCodes(current.rosterEntries, restored.rosterEntries);
  return findAllSlotOverflows(restored.rosterEntries, affectedTeams, current).map(slotOverflowMessage);
}

export function movementReversalCapErrors(
  current: EditableLeagueState,
  restored: EditableLeagueState,
  input: {
    seasonName: string;
    phase: LeaguePhase;
    teamOptionsResolved: boolean;
    currentMoment: LeagueMoment;
  },
) {
  const seasonNames = [0, 1, 2].map((distance) => followingSeasonName(input.seasonName, distance));
  const countTeamOptions = shouldCountTeamOptions(input.phase, input.teamOptionsResolved);
  const teamCodes = new Set([
    ...current.rosterEntries.map((entry) => entry.teamCode),
    ...restored.rosterEntries.map((entry) => entry.teamCode),
  ]);
  return [...teamCodes].flatMap((teamCode) => {
    const spacesFor = (entries: EditableLeagueState["rosterEntries"]) => seasonNames.map((seasonName, distance) => (
      calculateCapSpace({
        entries: entriesForDpeAdjustedCap(entries.filter((entry) => entry.teamCode === teamCode), distance),
        seasonName,
        optionSeasonName: input.seasonName,
        countTeamOptions,
      })
    ));
    const before = spacesFor(current.rosterEntries);
    const after = spacesFor(restored.rosterEntries);
    if (after.every((space, index) => space === before[index])) return [];
    return salaryCapWarningsForSpaces({
      before,
      after,
      seasonNames,
      phase: input.phase,
      currentMoment: input.currentMoment,
    }).map((warning) => `${teamCode}: ${warning}`);
  });
}

function sortRosterEntriesByBlock(entries: EditableLeagueState["rosterEntries"]) {
  const blockOrder = { regular: 0, two_way: 1, g_league: 2, dpe: 3 } as const;
  return [...entries].sort((left, right) => (
    left.teamCode.localeCompare(right.teamCode, "it")
    || Number(left.state === "cut") - Number(right.state === "cut")
    || blockOrder[left.slot] - blockOrder[right.slot]
    || right.cost - left.cost
    || left.name.localeCompare(right.name, "it")
  ));
}

function restoreGroups<T>(
  current: T[],
  before: T[],
  after: T[],
  identity: (item: T) => string,
  label: string,
) {
  const identities = new Set([...before, ...after].map(identity));
  const changed = [...identities].filter((key) => (
    stableJson(before.filter((item) => identity(item) === key))
    !== stableJson(after.filter((item) => identity(item) === key))
  ));
  for (const key of changed) {
    if (
      stableJson(current.filter((item) => identity(item) === key))
      !== stableJson(after.filter((item) => identity(item) === key))
    ) {
      throw new Error(`Non puoi annullare il movimento: i ${label} sono stati modificati successivamente.`);
    }
  }
  return [
    ...current.filter((item) => !changed.includes(identity(item))),
    ...before.filter((item) => changed.includes(identity(item))),
  ];
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).sort().join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
