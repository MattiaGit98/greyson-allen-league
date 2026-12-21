"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

export function useAdminTeam(teams: readonly { code: string }[]) {
  const search = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null);
  const code = teams.find(team => team.code === selected)?.code
    ?? teams.find(team => team.code === search.get("team"))?.code
    ?? teams[0]?.code ?? "";
  return [code, setSelected] as const;
}
