import { describe, expect, it } from "vitest";
import { emptyLeagueState } from "./league-state";
import { applyTeamOptionDeadline, buildLeagueTransitionPreview, closeCurrentSeasonExtensionWindow } from "./league-transition";
import { historyConfirmationForTransition } from "./phase-history-confirmation";

describe("avvisi aggiornati su buyout e free agent", () => {
  it("riapre la DPE dopo l'asta e la chiude soltanto con la prima free agency", () => {
    const input = { seasonName: "2026/27", state: emptyLeagueState() };
    const auction = buildLeagueTransitionPreview({ ...input, currentMoment: "auction_start" });
    expect(auction.newPossibilities).toContain("Riapre l'esercizio della DPE fino alla Chiusura free agency della prima fase.");
    expect(auction.newPossibilities.join(" ")).not.toContain("reintegro anticipato");
    const deadline = buildLeagueTransitionPreview({ ...input, currentMoment: "contract_delivery" });
    expect(deadline.closedPossibilities.join(" ")).not.toContain("DPE");
    expect(deadline.newPossibilities).toContain("Si apre il reintegro anticipato, fino alla Chiusura free agency, delle sole DPE esercitate dal Termine asta e prima della trade deadline.");
    expect(deadline.warnings.join(" ")).toContain("NO R.");
    const closing = buildLeagueTransitionPreview({ ...input, currentMoment: "buyout_end" });
    expect(closing.closedPossibilities).toContain("Si chiudono l’esercizio della DPE e la possibilità di reintegro anticipato.");
  });
  it("apre il buyout alla Trade deadline e non modifica automaticamente i contratti", () => {
    const input = { seasonName: "2026/27", state: emptyLeagueState() };
    const auction = buildLeagueTransitionPreview({ ...input, currentMoment: "auction_start" });
    expect(auction.newPossibilities.join(" ")).not.toMatch(/buyout/i);
    const deadline = buildLeagueTransitionPreview({ ...input, currentMoment: "contract_delivery" });
    expect(deadline.newPossibilities).toContain("Si aprono i buyout dei giocatori attivi, con sconto del 20% sul residuo, e l'estinzione anticipata dei contratti già tagliati, senza sconto.");
    expect(deadline.automaticActions.join(" ")).not.toMatch(/senza Q.O./);
  });
  it("annuncia separatamente le due chiusure senza riaprirle nella seconda free agency", () => {
    const input = { seasonName: "2026/27", state: emptyLeagueState() };
    const buyout = buildLeagueTransitionPreview({ ...input, currentMoment: "trade_deadline" });
    expect(buyout.closedPossibilities).toContain("Non sarà più possibile applicare il buyout.");
    expect(buyout.newPossibilities.join(" ")).toContain("Resta disponibile l'estinzione anticipata");
    const closing = buildLeagueTransitionPreview({ ...input, currentMoment: "buyout_end" });
    expect(closing.closedPossibilities).toContain("Si chiude l'estinzione anticipata dei contratti già tagliati.");
    const reopening = buildLeagueTransitionPreview({ ...input, currentMoment: "free_agency_end" });
    expect(reopening.newPossibilities.join(" ")).not.toMatch(/buyout|estinzione/i);
  });
});

describe("avanzamento a Inizio asta", () => {
  it("rimuove soltanto l'estensione non esercitata del contratto in scadenza", () => {
    const state = emptyLeagueState();
    state.rosterEntries = [
      { name: "In scadenza", cost: 200, contract: "27 (E)", state: "active", slot: "regular", teamCode: "AAA" },
      { name: "Futuro", cost: 200, contract: "28 (E)", state: "active", slot: "regular", teamCode: "AAA" },
      { name: "Senza estensione", cost: 20, contract: "27", state: "active", slot: "regular", teamCode: "AAA" },
    ];

    expect(closeCurrentSeasonExtensionWindow(state, "2026/27").rosterEntries.map((entry) => entry.contract))
      .toEqual(["27", "28 (E)", "27"]);
    expect(state.rosterEntries[0].contract).toBe("27 (E)");
  });
});

describe("scadenza contratti da rookie", () => {
  it("non può eliminare silenziosamente una T.O. playoff ancora da decidere", () => {
    const state = emptyLeagueState();
    state.rosterEntries = [{ name: "Playoff", cost: 3, contract: "T.O.", state: "active", slot: "g_league", teamCode: "AAA", playoffTeamOptionUsedSeason: "2025/26" }];
    expect(() => applyTeamOptionDeadline(state, "2026/27")).toThrow();
  });
});

describe("conferme dello storico prima dell’avanzamento", () => {
  it("richiede il Roster vincitore soltanto alla riapertura della free agency", () => {
    expect(historyConfirmationForTransition("free_agency_reopening")).toMatchObject({
      field: "winner_roster_history_confirmed",
      label: expect.stringContaining("Roster vincitore"),
    });
    expect(historyConfirmationForTransition("free_agency_end")).toBeNull();
  });

  it("richiede Albo d’oro e Numero titoli alla fine della stagione", () => {
    expect(historyConfirmationForTransition("season_end")).toMatchObject({
      field: "honours_history_confirmed",
      label: expect.stringContaining("Numero titoli"),
    });
  });
});
