import { afterEach, expect, it, vi } from "vitest";
import { downloadImportableBackup } from "./download-importable-backup";

afterEach(() => vi.unstubAllGlobals());

it("interrompe il backup preventivo con un messaggio leggibile in caso di disconnessione o HTML", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("fetch failed"))
    .mockResolvedValueOnce(new Response("<html>Gateway error</html>", { status: 502 })));
  await expect(downloadImportableBackup("42")).rejects.toThrow(/Connessione interrotta/);
  await expect(downloadImportableBackup("42")).rejects.toThrow(/Backup preventivo non disponibile/);
});

it("prima del ripristino esige versione e dimensione del backup preventivo", async () => {
  const response = (headers: Record<string, string>) => new Response("{}", {
    headers: { "Content-Type": "application/json", ...headers },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({}))
    .mockResolvedValueOnce(response({ "X-Phase-Revision": "42", "X-Backup-Bytes": "5" }))
    .mockResolvedValueOnce(response({ "X-Phase-Revision": "42", "X-Backup-Bytes": "2" })));
  const click = vi.fn();
  vi.stubGlobal("document", { body: { appendChild: vi.fn() }, createElement: () => ({ click, remove: vi.fn() }) });
  vi.stubGlobal("window", { confirm: () => true, setTimeout: (callback: () => void) => callback() });
  const download = () => downloadImportableBackup({ purpose: "restore" });
  await expect(download()).rejects.toThrow(/verificare/);
  await expect(download()).rejects.toThrow(/non valido/);
  await expect(download()).resolves.toBe("42");
  expect(click).toHaveBeenCalledOnce();
});

it("blocca il passaggio se il backup è incompleto, obsoleto o non confermato", async () => {
  const click = vi.fn();
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("document", { body: { appendChild: vi.fn() }, createElement: () => ({ click, remove: vi.fn() }) });
  vi.stubGlobal("window", { confirm, setTimeout: (callback: () => void) => callback() });
  const response = (revision: string, bytes: string) => new Response("{}", {
    headers: { "Content-Type": "application/json", "X-Phase-Revision": revision, "X-Backup-Bytes": bytes },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response("10", "2"))
    .mockResolvedValueOnce(response("11", "5")).mockResolvedValueOnce(response("11", "2"))
    .mockResolvedValueOnce(response("11", "2")));
  await expect(downloadImportableBackup("11")).rejects.toThrow(/riepilogo/);
  await expect(downloadImportableBackup("11")).rejects.toThrow(/non valido/);
  expect(click).not.toHaveBeenCalled();
  await expect(downloadImportableBackup("11")).rejects.toThrow(/non confermato/);
  await expect(downloadImportableBackup("11")).resolves.toBe("11");
  expect(click).toHaveBeenCalledTimes(2);
});
