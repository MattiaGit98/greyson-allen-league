import { describe, expect, it } from "vitest";
import { conciseMovementDetail, fullMovementDetail } from "./movement-display";
import { splitMovementSummary, withSimplifiedMovementRecap } from "./movement-recap";

describe("dettagli leggibili dei nuovi movimenti", () => {
  it.each([
    ["buyout", "Buyout registrato: Esempio (CHA) · costo 109, contratto 28 · residuo 218, riduzione 20%, costo concentrato 175, scadenza 27",
      "Buyout registrato: Esempio (CHA) · costo 175, scadenza 27"],
    ["early_termination", "Estinzione anticipata registrata: Esempio (CHA) · costo 109, contratto 28 · residuo 218, già tagliato, nessuno sconto, costo concentrato 218, scadenza 27",
      "Estinzione anticipata registrata: Esempio (CHA) · costo 218, scadenza 27"],
    ["firma_free_agent", "Esempio: firmato da CHA per 1 crediti; slot Roster; contratto 27 (Q); taglio contestuale di Altro",
      "Esempio: firmato da CHA per 1 credito; taglio contestuale di Altro"],
    ["acquisto_asta", "Esempio: acquistato da CHA per 3 crediti; slot Two-way; contratto da assegnare; asta normale; spostamento contestuale di Altro verso Roster",
      "Esempio: acquistato da CHA per 3 crediti; slot Two-way; spostamento contestuale di Altro verso Roster"],
    ["acquisto_asta", "Esempio: acquistato da CHA per 1 crediti; slot Roster; contratto annuale 27 (Q); Q.O. accettata",
      "Esempio: acquistato da CHA per 1 credito; Q.O. accettata"],
    ["dpe_activate", "Esempio: esercizio dpe per BWE; Roster → DPE", "Esempio: esercizio dpe per BWE"],
    ["dpe_reintegrate", "Esempio: reintegro anticipato dalla dpe per BWE; DPE → Roster", "Esempio: reintegro anticipato dalla dpe per BWE"],
    ["cut", "Taglio registrato: Esempio (CHA) · costo 109, contratto 28 · stretch provision in 3 anni: 73 crediti, scadenza 29",
      "Taglio registrato: Esempio (CHA) · stretch provision in 3 anni: 73 crediti, scadenza 29"],
    ["free_release", "Rilascio gratuito registrato: Esempio (CHA) · costo 1, contratto 28 · T.O. da 1 credito",
      "Rilascio gratuito registrato: Esempio (CHA) · T.O. da 1 credito"],
    ["estensione_contrattuale", "Esempio: estensione esercitata da CHA; costo 200 → 220 crediti; scadenza 28",
      "Esempio: estensione esercitata da CHA; nuovo costo 220 crediti; scadenza 28"],
    ["team_option", "Esempio: T.O. esercitata da CHA; slot Roster; 8 crediti; contratto 27 + R.E.",
      "Esempio: T.O. esercitata da CHA; 8 crediti; contratto 27 + R.E."],
    ["rookie_extension", "Esempio: R.E. non applicata da CHA; contratto concluso; Q.O. a 8 crediti",
      "Esempio: R.E. non applicata da CHA; Q.O. a 8 crediti"],
  ])("semplifica %s soltanto nel dettaglio dei nuovi movimenti", (type, technical, recap) => {
    const saved = withSimplifiedMovementRecap(type, technical);
    expect(splitMovementSummary(saved)).toEqual({ technical, recap });
    expect(fullMovementDetail(type, saved)).toBe(recap);
    expect(fullMovementDetail(type, technical)).toBe(technical);
    expect(conciseMovementDetail(type, saved)).toBe(conciseMovementDetail(type, technical));
    expect(withSimplifiedMovementRecap(type, saved)).toBe(saved);
  });

  it("non tocca i movimenti già concisi e quelli non riconosciuti", () => {
    expect(withSimplifiedMovementRecap("spostamento_slot", "Esempio (CHA): Two-way → Roster")).toBe("Esempio (CHA): Two-way → Roster");
    expect(withSimplifiedMovementRecap("buyout", "Buyout di Esempio")).toBe("Buyout di Esempio");
  });
});
