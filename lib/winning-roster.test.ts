import { describe, expect, it } from "vitest";
import { emptyBracketMatch, updateBracketTeam, withBracketWinner, type BracketContent } from "./competitions";
import { manuallyEditableHistoryNames } from "./history-competitions";
import type { RosterEntry } from "./league-types";
import { resolveWinningRoster } from "./winning-roster";

const teams = [{ code: "AAA", name: "Alfa" }, { code: "BBB", name: "Beta" }];
const match = updateBracketTeam(updateBracketTeam(emptyBracketMatch(), 0, { teamCode: "AAA" }), 1, { teamCode: "BBB" });
const decided = withBracketWinner(match, 1);
const bracket = (...matches: BracketContent["stages"][number]["matches"]): BracketContent => ({
  kind: "bracket",
  stages: [{ name: "Semifinale", matches: [withBracketWinner(match, 0)] }, { name: "Finale", matches }],
});

function player(name: string, role: RosterEntry["role"], slot: RosterEntry["slot"], cost: number, patch: Partial<RosterEntry> = {}): RosterEntry {
  return { name, role, slot, cost, teamCode: "BBB", state: "active", contract: "27", ...patch };
}

describe("archiviazione del roster vincitore", () => {
  it("prende l’unico Win dell’ultimo turno, non quello del turno precedente", () => {
    expect(resolveWinningRoster(bracket(decided), teams, [player("Centro", "C", "regular", 90)]))
      .toEqual({ content: { kind: "winning_roster", teamName: "Beta", players: ["Centro"] }, error: null });
  });

  it("blocca il passaggio se manca un vincitore univoco nell’ultimo turno", () => {
    expect(resolveWinningRoster(bracket(match), teams, []).error).toContain("Segna con Win");
    expect(resolveWinningRoster(bracket(decided, match), teams, []).error).toContain("una sola partita");
  });

  it("conserva i giocatori attivi nei tre slot nell’ordine richiesto, prima dei movimenti di fine stagione", () => {
    const roster = [
      player("Guardia", "G", "regular", 100),
      player("Centro G-League", "C", "g_league", 3),
      player("Ala", "A", "two_way", 7),
      player("Centro titolare meno caro", "C", "regular", 30),
      player("Centro Two-way", "C", "two_way", 3),
      player("Senza ruolo", undefined, "regular", 1),
      player("Centro titolare più caro", "C", "regular", 90, { scheduledSeasonEndCut: "2026/27" }),
      player("Infortunato", "C", "dpe", 100),
      player("Tagliato", "A", "regular", 60, { state: "cut" }),
      player("Altra squadra", "G", "regular", 100, { teamCode: "AAA" }),
    ];
    expect(resolveWinningRoster(bracket(decided), teams, roster).content?.players).toEqual([
      "Centro titolare più caro", "Centro titolare meno caro", "Centro Two-way", "Centro G-League", "Ala", "Guardia", "Senza ruolo",
    ]);
  });

  it("non permette più l’inserimento manuale e non archivia un roster vuoto", () => {
    expect(manuallyEditableHistoryNames).not.toContain("Roster vincitore");
    expect(resolveWinningRoster(bracket(decided), teams, []).error).toContain("Non ci sono giocatori");
  });
});
