import { bracketUnknownTeamCode, playoffFinalMatch, playoffFinalMatchCountError, type CompetitionContent } from "./competitions";
import type { HistoryWinningRosterContent } from "./history-competitions";
import type { RosterEntry } from "./league-types";

type WinningRosterResult =
  | { content: HistoryWinningRosterContent; error: null }
  | { content: null; error: string };

const roleOrder = { C: 0, A: 1, G: 2 };
const slotOrder = { regular: 0, two_way: 1, g_league: 2, dpe: 3 };

export function resolveWinningRoster(
  playoff: CompetitionContent,
  teams: readonly { code: string; name: string }[],
  entries: readonly RosterEntry[],
): WinningRosterResult {
  const final = playoffFinalMatch(playoff);
  if (!final) return { content: null, error: playoffFinalMatchCountError };
  if (final.winnerIndex === undefined) return { content: null, error: "Segna con Win la squadra vincitrice nell’ultimo turno del tabellone Playoff." };
  const code = final.teams[final.winnerIndex].teamCode;
  const team = code && code !== bracketUnknownTeamCode ? teams.find((item) => item.code === code) : undefined;
  if (!team) return { content: null, error: "La squadra vincitrice del tabellone Playoff non è valida." };

  const players = entries
    .filter((entry) => entry.teamCode === team.code && entry.state === "active" && entry.slot !== "dpe")
    .sort((left, right) =>
      (left.role ? roleOrder[left.role] : 3) - (right.role ? roleOrder[right.role] : 3)
      || slotOrder[left.slot] - slotOrder[right.slot]
      || right.cost - left.cost
      || left.name.localeCompare(right.name, "it"),
    )
    .map((entry) => entry.name);
  if (!players.length) return { content: null, error: `Non ci sono giocatori da archiviare nel roster di ${team.name}.` };
  return { content: { kind: "winning_roster", teamName: team.name, players }, error: null };
}
