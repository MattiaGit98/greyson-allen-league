const savedRecapSeparator = "\n\n--- GAL:RECAP:1 ---\n";

export function withMovementRecap(summary: string, recap: string) {
  return `${summary}${savedRecapSeparator}${recap}`;
}

export function splitMovementSummary(summary: string) {
  const index = summary.indexOf(savedRecapSeparator);
  return index < 0
    ? { technical: summary, recap: null }
    : { technical: summary.slice(0, index), recap: summary.slice(index + savedRecapSeparator.length) || null };
}

/** Genera il testo pubblico solo in scrittura, senza reinterpretare il registro storico. */
export function withSimplifiedMovementRecap(type: string, summary: string) {
  if (summary.includes(savedRecapSeparator)) return summary;
  const recap = simplifiedRecap(type, summary);
  return recap === summary ? summary : withMovementRecap(summary, recap);
}

function simplifiedRecap(type: string, summary: string) {
  switch (type) {
    case "buyout":
    case "early_termination":
      return summary.replace(/ · costo \d+, contratto [^·]+ · residuo \d+, (?:riduzione 20%|già tagliato, nessuno sconto), costo concentrato (\d+), scadenza (\d{2})(?=$|\s*·)/u, " · costo $1, scadenza $2");
    case "firma_free_agent":
    case "acquisto_asta":
      return summary.replace(/(\bper \d+ credit[oi]); slot (Roster|Two-way|G-League|DPE); contratto [^;]+/u,
        (_match, price: string, slot: string) => `${price.replace(/^per 1 crediti$/u, "per 1 credito")}${slot === "Roster" ? "" : `; slot ${slot}`}`)
        .replace(/; asta normale(?=;|$)/u, "");
    case "dpe_activate":
    case "dpe_reintegrate":
      return summary.replace(/; (?:Roster|Two-way|G-League|DPE) → (?:Roster|Two-way|G-League|DPE)$/u, "");
    case "cut":
    case "free_release":
      return summary.replace(/ · costo \d+, contratto [^·]+(?= · |$)/u, "");
    case "estensione_contrattuale":
      return summary.replace(/; costo \d+ → (\d+) crediti/u, "; nuovo costo $1 crediti");
    case "team_option":
      return summary.replace(/; slot Roster(?=;|$)/u, "")
        .replace(/T\.O\. lasciata scadere da ([^;]+); contratto concluso senza Q\.O\./u, "T.O. lasciata scadere da $1, senza Q.O.");
    case "rookie_extension":
      return summary.replace(/; (?:promosso nel Roster|contratto concluso)(?=;|$)/u, "");
    default:
      return summary;
  }
}
