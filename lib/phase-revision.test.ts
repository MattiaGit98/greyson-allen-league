import { expect, it } from "vitest";
import { phaseConfirmationMatches, publicationMatches } from "./phase-revision";
import { leagueMoments, nextLeagueTransition } from "./league-moments";

it("richiede il backup della versione esaminata per listone e ordine definitivo, non per la bozza", () => {
  const form = new FormData();
  expect(publicationMatches(form, "42", false)).toBe(false);
  form.set("preview_revision", "42");
  expect(publicationMatches(form, "42", false)).toBe(true);
  expect(publicationMatches(form, "43", false)).toBe(false);
  expect(publicationMatches(form, "42", true)).toBe(false);
  form.set("backup_revision", "41");
  expect(publicationMatches(form, "42", true)).toBe(false);
  form.set("backup_revision", "42");
  expect(publicationMatches(form, "42", true)).toBe(true);
  expect(publicationMatches(form, "43", true)).toBe(false);
});

it.each(leagueMoments)("lega il backup e la conferma al passaggio da %s", moment => {
  const form = new FormData();
  const next = nextLeagueTransition(moment);
  form.set("season", "2026/27");
  form.set("from", moment);
  form.set("to", next);
  form.set("preview_revision", "11");
  expect(phaseConfirmationMatches(form, "2026/27", moment, "11")).toBe(false);
  form.set("backup_revision", "11");
  expect(phaseConfirmationMatches(form, "2026/27", moment, "11")).toBe(true);
  expect(phaseConfirmationMatches(form, "2026/27", moment, "12")).toBe(false);
  expect(phaseConfirmationMatches(form, "2027/28", moment, "11")).toBe(false);
  expect(phaseConfirmationMatches(form, "2026/27", next === "season_end" ? "offseason_start" : next, "11")).toBe(false);
  form.set("backup_revision", "12");
  expect(phaseConfirmationMatches(form, "2026/27", moment, "11")).toBe(false);
  expect(phaseConfirmationMatches(form, "2026/27", moment, "12")).toBe(false);
});
