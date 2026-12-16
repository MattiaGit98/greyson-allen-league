import type { LeagueTransition } from "./league-moments";

export type LeagueTransitionHistoryConfirmation = {
  field: "honours_history_confirmed";
  label: string;
  error: string;
};

export function historyConfirmationForTransition(transition: LeagueTransition): LeagueTransitionHistoryConfirmation | null {
  if (transition === "season_end") {
    return {
      field: "honours_history_confirmed",
      label: "Confermo di aver aggiornato l’Albo d’oro e il Numero titoli nello storico.",
      error: "Conferma di aver aggiornato l’Albo d’oro e il Numero titoli nello storico prima di avanzare.",
    };
  }
  return null;
}
