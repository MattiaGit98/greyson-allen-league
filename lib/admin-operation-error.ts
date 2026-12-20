// A transport failure does not tell us whether the server committed the operation.
export function adminOperationError(message: string, prefix = "") {
  const detail = message.trim();
  if (!detail || /fetch failed|failed to fetch|networkerror|network request failed|load failed|econnreset|etimedout|socket hang up|gateway timeout|bad gateway|service unavailable|^<(?:!doctype|html)|^upstream connect error|^aborterror/i.test(detail)) {
    return "Esito non confermato. Verifica la connessione e controlla lo stato della lega prima di riprovare.";
  }
  if (/jwt expired|invalid jwt|invalid compact jws/i.test(detail)) {
    return "Sessione non valida o scaduta. Accedi nuovamente all’area amministrativa.";
  }
  if (/permission denied|violates row-level security/i.test(detail)) {
    return "Operazione non autorizzata. Verifica di aver effettuato l’accesso come amministratore.";
  }
  if (/canceling statement due to statement timeout/i.test(detail)) {
    return "Il database ha interrotto l’operazione perché ha superato il tempo disponibile. Riprova tra poco.";
  }
  if (/could not serialize access|deadlock detected|lock timeout|could not obtain lock/i.test(detail)) {
    return "Un altro salvataggio ha impedito l’operazione. Ricarica la pagina e ricontrolla i dati prima di riprovare.";
  }
  if (/duplicate key value violates unique constraint/i.test(detail)) {
    return "Esiste già una voce con gli stessi dati identificativi. Ricarica la pagina e controlla prima di riprovare.";
  }
  return prefix ? `${prefix}: ${detail}` : detail;
}
