"use client";

export async function downloadImportableBackup(request: string | { purpose: "restore" }): Promise<string> {
  const revision = typeof request === "string" ? request : undefined;
  const response = await fetch("/admin/importa-dati/backup", {
    headers: revision !== undefined ? { "X-Phase-Revision": revision } : { "X-Backup-Purpose": "restore" },
    cache: "no-store",
    credentials: "same-origin",
  }).catch(() => { throw new Error("Connessione interrotta durante il backup preventivo. Riprova."); });
  if (!response.ok) {
    const message = response.status < 500 && response.headers.get("content-type")?.startsWith("text/plain")
      ? await response.text() : "";
    throw new Error(message || "Backup preventivo non disponibile. Riprova.");
  }

  const confirmed = response.headers.get("X-Phase-Revision");
  if (!confirmed || !/^\d+$/.test(confirmed)) throw new Error("Impossibile verificare il backup preventivo. Riprova.");
  if (revision !== undefined && confirmed !== revision) throw new Error("Backup non coerente con il riepilogo. Ricarica la pagina.");
  const disposition = response.headers.get("content-disposition") ?? "";
  const filename = disposition.match(/filename="([^"]+)"/i)?.[1] ?? "greyson-allen-league_ripristino.json";
  const backup = await response.blob().catch(() => { throw new Error("Download del backup interrotto. Riprova."); });
  if (!backup.size || backup.size !== Number(response.headers.get("X-Backup-Bytes")) || !backup.type.includes("application/json")) throw new Error("Backup mancante o non valido.");
  const url = URL.createObjectURL(backup);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  if (!window.confirm("Confermi che il backup preventivo sia stato salvato sul dispositivo? Se il download è stato bloccato, annulla e riprova.")) {
    throw new Error("Backup preventivo non confermato. Nessuna operazione è stata avviata.");
  }
  return confirmed;
}
