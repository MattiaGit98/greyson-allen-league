import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useAdminTeam } from "../app/admin/use-admin-team";
import { preserveFormValues } from "../app/admin/preserve-form-values";
import { urlWithoutAdminSuccess } from "./admin-success-query";

const params = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => params }));

function SelectedTeam() {
  const [code] = useAdminTeam([{ code: "AAA" }, { code: "BBB" }]);
  return code;
}

it("ripristina la squadra anche dopo la chiusura del messaggio di successo", () => {
  const url = urlWithoutAdminSuccess("https://league.test/admin/slot?team=BBB&updated=ok");
  params.set("team", new URL(url!).searchParams.get("team")!);
  expect(renderToStaticMarkup(createElement(SelectedTeam))).toBe("BBB");
});

it("usa la prima squadra se la sigla non esiste più o si entra dal menu", () => {
  params.set("team", "XXX");
  expect(renderToStaticMarkup(createElement(SelectedTeam))).toBe("AAA");
  params.delete("team");
  expect(renderToStaticMarkup(createElement(SelectedTeam))).toBe("AAA");
});

it("blocca il reset nativo solo sul modulo montato", () => {
  const form = new EventTarget() as HTMLFormElement;
  const cleanup = preserveFormValues(form);
  const reset = () => form.dispatchEvent(new Event("reset", { cancelable: true }));
  expect(reset()).toBe(false);
  cleanup?.();
  expect(reset()).toBe(true);
});
