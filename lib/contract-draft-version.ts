import { createHash } from "node:crypto";
import type { EditableLeagueState } from "./league-state";
import type { PostAuctionContractDraft } from "./post-auction-contracts";

export function contractDraftSnapshot(
  seasonName: string,
  teamCode: string,
  state: Pick<EditableLeagueState, "rosterEntries">,
  drafts: PostAuctionContractDraft[],
) {
  const roster = state.rosterEntries.filter(entry => entry.teamCode === teamCode);
  const rows = drafts
    .filter(draft => draft.seasonName === seasonName && draft.teamCode === teamCode)
    .map(({ playerName, contractKind, slot }) => ({ player_name: playerName, contract_kind: contractKind, slot }))
    .sort((a, b) => a.player_name.localeCompare(b.player_name, "it"));
  const version = createHash("sha256").update(JSON.stringify([seasonName, teamCode, roster, rows])).digest("hex");
  return { version, roster, rows };
}
