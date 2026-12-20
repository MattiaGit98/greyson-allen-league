import { expect, it } from "vitest";
import { adminOperationError } from "./admin-operation-error";

it.each(["TypeError: fetch failed", "<html>Bad gateway</html>", "ECONNRESET", "Failed to fetch"])(
  "non presume che una richiesta interrotta sia fallita: %s", (message) => {
    const result = adminOperationError(message, "Date non salvate");
    expect(result).toContain("Esito non confermato");
    expect(result).not.toContain("Date non salvate");
  },
);

it("preserva i messaggi specifici della lega", () => {
  expect(adminOperationError("AAA: superato il salary cap.", "Operazione non riuscita"))
    .toBe("Operazione non riuscita: AAA: superato il salary cap.");
  expect(adminOperationError("Ricarica la pagina.")).toBe("Ricarica la pagina.");
});

it.each([
  ["JWT expired", "Sessione"],
  ["permission denied for table teams", "non autorizzata"],
  ["canceling statement due to statement timeout", "tempo disponibile"],
  ["could not serialize access due to concurrent update", "altro salvataggio"],
  ["duplicate key value violates unique constraint", "già una voce"],
])("traduce %s", (message, expected) => {
  expect(adminOperationError(message)).toContain(expected);
});
