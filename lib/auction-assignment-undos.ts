import type { SupabaseClient } from "@supabase/supabase-js";
import type { RosterEntry } from "./league-types";
import { conciseMovementDetail } from "./movement-display";

type AssignmentUndo = { movementId: string; summary: string; disabled: boolean };

// The full reversal (including contextual cuts and moves) is checked on preview and again on submit.
export async function loadAuctionAssignmentUndos(
  supabase: SupabaseClient,
  seasonName: string,
  entries: Pick<RosterEntry, "name" | "teamCode" | "state" | "auctionPrice" | "contractStartSeason">[],
) {
  const active = new Map(entries.filter((entry) => entry.state === "active"
    && entry.contractStartSeason === seasonName && entry.auctionPrice !== undefined)
    .map((entry) => [entry.name, entry]));
  const result = new Map<string, AssignmentUndo>();
  const pageSize = 300;
  for (let offset = 0; active.size > 0; offset += pageSize) {
    const { data, error } = await supabase.from("league_movements")
      .select("id,summary,auction_player_name,auction_team_code,auction_cost")
      .eq("operation_type", "acquisto_asta")
      .eq("auction_season_name", seasonName)
      .is("reverted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`Registro movimenti non disponibile: ${error.message}`);
    for (const row of data ?? []) {
      const entry = active.get(row.auction_player_name);
      if (!entry) continue;
      active.delete(entry.name);
      result.set(entry.name, {
        movementId: row.id,
        summary: conciseMovementDetail("acquisto_asta", row.summary),
        disabled: row.auction_team_code !== entry.teamCode || row.auction_cost !== entry.auctionPrice,
      });
    }
    if (!data || data.length < pageSize) break;
  }
  return Object.fromEntries(result);
}
