import { describe, expect, it } from "vitest";
import { buildAutomaticHistoryArchive } from "./history-archive";
import {
  automaticallyArchivedHistoryNames,
  defaultHistoryEntryContent,
  displayedHistoryBracketStageName,
  displayedHistoryBracketWinner,
  emptyHistoryCompetitionMap,
  normalizeHistoryEntryContent,
  type HistoryBracketContent,
  type HistoryBracketMatch,
  type HistoryEntryContent,
} from "./history-competitions";

function contentFor(category: string): HistoryEntryContent {
  return category === "Regular season" || category === "March Madness"
    ? { kind: "ranking", positions: ["Alpha", "Beta"] }
    : { kind: "bracket", stages: [] };
}

describe("archiviazione automatica delle competizioni", () => {
  it("non presume un numero iniziale di squadre nello storico", () => {
    expect(defaultHistoryEntryContent("Regular season")).toEqual({ kind: "ranking", positions: [] });
  });

  it("crea una voce per la stagione conclusa soltanto nelle sei categorie automatiche", () => {
    const history = emptyHistoryCompetitionMap();
    history.Draft = [{ season: "2026", content: { kind: "draft", rows: [] } }];
    const contents = Object.fromEntries(
      automaticallyArchivedHistoryNames.map((category) => [category, contentFor(category)]),
    );
    const result = buildAutomaticHistoryArchive(history, { season: "2026/27", contents });

    expect(Object.keys(result)).toEqual(automaticallyArchivedHistoryNames);
    for (const category of automaticallyArchivedHistoryNames) {
      expect(result[category][0].season).toBe("2026/27");
    }
    expect(history.Draft).toHaveLength(1);
    expect(history["Albo d'oro"]).toHaveLength(0);
  });

  it("sostituisce l'annata già presente senza crearne un duplicato", () => {
    const history = emptyHistoryCompetitionMap();
    for (const category of automaticallyArchivedHistoryNames) {
      history[category] = [{ season: "2026/27", content: contentFor(category) }];
    }
    const contents = Object.fromEntries(
      automaticallyArchivedHistoryNames.map((category) => [category, contentFor(category)]),
    );
    const result = buildAutomaticHistoryArchive(history, { season: "2026/27", contents });
    expect(result["Regular season"]).toHaveLength(1);
  });
});

describe("vincitori nei tabelloni storici", () => {
  const teams: HistoryBracketMatch["teams"] = [
    { teamName: "Alfa", score: "102,5", homeAdvantage: false },
    { teamName: "Beta", score: "99", homeAdvantage: true },
  ];

  it("ricava la vincitrice dai punti nei tabelloni senza Win registrato", () => {
    expect(displayedHistoryBracketWinner({ teams })).toBe(0);
    expect(displayedHistoryBracketWinner({ teams: [teams[1], teams[0]] })).toBe(1);
  });

  it.each(["", "-", "99-102", "102.5"])("non presume un vincitore con punteggio mancante, non numerico o pari: %s", (score) => {
    expect(displayedHistoryBracketWinner({ teams: [teams[0], { ...teams[1], score }] })).toBeUndefined();
  });

  it("non assegna la vittoria a un segnaposto", () => {
    expect(displayedHistoryBracketWinner({ teams: [{ ...teams[0], teamName: "X" }, teams[1]] })).toBeUndefined();
  });

  it("negli archivi nuovi rispetta Win anche se diverso dai punti, e conserva l’assenza di un Win", () => {
    const raw = { kind: "bracket", stages: [{ name: "Finale", matches: [{ teams, winnerIndex: 1 }, { teams, winnerIndex: null }] }] };
    const normalized = normalizeHistoryEntryContent("Playoff", raw);
    expect(normalized).toEqual(raw);
    expect(normalized?.kind === "bracket" && normalized.stages[0].matches.map(displayedHistoryBracketWinner)).toEqual([1, undefined]);
  });
});

it("corregge solo il vecchio nome della prima colonna della Conference League", () => {
  const bracket: HistoryBracketContent = { kind: "bracket", stages: [
    { name: "Quarti di finale", matches: [] },
    { name: "Quarti di finale", matches: [] },
  ] };
  expect(displayedHistoryBracketStageName("Conference League", bracket, 0)).toBe("Qualificazioni");
  expect(displayedHistoryBracketStageName("Conference League", bracket, 1)).toBe("Quarti di finale");
  expect(displayedHistoryBracketStageName("Coppa", bracket, 0)).toBe("Quarti di finale");
  expect(displayedHistoryBracketStageName("Conference League", { ...bracket, stages: [{ name: "Preliminari", matches: [] }] }, 0)).toBe("Preliminari");
});

it("conserva il nome scelto nelle nuove archiviazioni anche se è Quarti di finale", () => {
  const contents = Object.fromEntries(automaticallyArchivedHistoryNames.map((category) => [category, contentFor(category)]));
  contents["Conference League"] = { kind: "bracket", stages: [{ name: "Quarti di finale", matches: [] }] };
  const archived = buildAutomaticHistoryArchive(emptyHistoryCompetitionMap(), { season: "2026/27", contents });
  const content = normalizeHistoryEntryContent("Conference League", archived["Conference League"][0].content);
  expect(content?.kind === "bracket" && displayedHistoryBracketStageName("Conference League", content, 0)).toBe("Quarti di finale");
});
