import type { RosterEntry } from "./league-types";
import { operationWindows, type LeagueMoment } from "./league-moments";
import { canReintegrateDpe, dpeActivationTiming } from "./dpe-rules";
import { isUnresolvedTeamOption } from "./team-option-contract";
import { seasonEndYear } from "./season-time";
import { applyContextualContractCut, type StretchYears } from "./stretch-provision";

export function applyDpeActivation(input: {
  rosterEntries: RosterEntry[];
  teamCode: string;
  playerName: string;
  seasonName: string;
  leagueMoment: LeagueMoment;
}) {
  if (!operationWindows.dpeActivation(input.leagueMoment)) throw new Error("La finestra per esercitare la DPE non è aperta.");
  const targetIndex = input.rosterEntries.findIndex((entry) => (
    entry.teamCode === input.teamCode
    && entry.name === input.playerName
    && entry.state === "active"
  ));
  const target = input.rosterEntries[targetIndex];
  if (!target) throw new Error("Il giocatore non appartiene più al roster selezionato.");
  if (target.slot === "dpe") throw new Error("Il giocatore è già nella DPE.");
  if (isUnresolvedTeamOption(target, input.leagueMoment, input.seasonName)) throw new Error("Risolvi prima il contratto da rookie del giocatore.");

  const rosterEntries = input.rosterEntries.map((entry, index) => {
    if (index === targetIndex) {
      return {
        ...entry,
        slot: "dpe" as const,
        ...dpeActivationTiming(input.leagueMoment),
        dpeAppliedSeasons: [...new Set([...(entry.dpeAppliedSeasons ?? []), input.seasonName])],
      };
    }
    return entry;
  });

  return rosterEntries;
}

export function applyEarlyDpeReintegration(input: {
  cut?: { name: string; stretchYears: StretchYears | null };
  rosterEntries: RosterEntry[];
  teamCode: string;
  playerName: string;
  seasonName: string;
  leagueMoment: LeagueMoment;
}) {
  if (!operationWindows.dpeReintegration(input.leagueMoment)) throw new Error("La finestra per il reintegro anticipato dalla DPE non è aperta.");
  const targetIndex = input.rosterEntries.findIndex((entry) => (
    entry.teamCode === input.teamCode && entry.name === input.playerName
    && entry.state === "active" && entry.slot === "dpe"
  ));
  if (targetIndex < 0) throw new Error("Il giocatore non è più nella DPE della squadra selezionata.");
  if (!canReintegrateDpe(input.rosterEntries[targetIndex], input.leagueMoment)) {
    throw new Error("Il reintegro anticipato non è consentito: la DPE in essere deve essere stata esercitata dal Termine asta e prima della trade deadline.");
  }
  const regularPlayers = input.rosterEntries.filter((entry) => (
    entry.teamCode === input.teamCode && entry.state === "active" && entry.slot === "regular"
  ));
  const cut = input.cut;
  const target = cut && regularPlayers.find((entry) => entry.name === cut.name);
  if (cut && (!target || isUnresolvedTeamOption(target, input.leagueMoment, input.seasonName))) {
    throw new Error("Seleziona un giocatore tagliabile del roster regolare della squadra.");
  }
  if (regularPlayers.length - (target ? 1 : 0) >= 15) throw new Error("Per il reintegro serve uno slot roster libero.");
  const after = [...input.rosterEntries];
  if (target && cut) {
    const endYear = seasonEndYear(input.seasonName);
    if (!endYear) throw new Error("Annata non valida per il taglio contestuale.");
    after[after.indexOf(target)] = applyContextualContractCut(target, endYear, input.leagueMoment, cut.stretchYears);
  }
  const entry = after[targetIndex];
  after[targetIndex] = {
    ...entry,
    slot: "regular",
    dpeActivatedAfterDeadline: undefined,
    dpeActivatedAfterAuction: undefined,
    dpeAppliedSeasons: [...new Set([...(entry.dpeAppliedSeasons ?? []), input.seasonName])],
  };
  return after;
}
