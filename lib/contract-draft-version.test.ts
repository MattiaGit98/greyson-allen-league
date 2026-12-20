import { describe, expect, it } from "vitest";
import { contractDraftSnapshot } from "./contract-draft-version";
import type { EditableLeagueState } from "./league-state";
import type { PostAuctionContractDraft } from "./post-auction-contracts";

const season = "2026/27";
const player = { name: "Player", teamCode: "AAA", cost: 5, contract: "PENDING", state: "active", slot: "regular" } as const;
const draft: PostAuctionContractDraft = { seasonName: season, teamCode: "AAA", playerName: player.name, contractKind: "annual", slot: "regular" };
function version(rosterEntries: EditableLeagueState["rosterEntries"], drafts: PostAuctionContractDraft[]) {
  return contractDraftSnapshot(season, "AAA", { rosterEntries }, drafts).version;
}

describe("versione bozze per squadra", () => {
  it("rileva primo salvataggio, modifica e rimozione dell'ultima bozza", () => {
    const saved = version([player], [draft]);
    expect(saved).not.toBe(version([player], []));
    expect(saved).not.toBe(version([player], [{ ...draft, contractKind: "biennial" }]));
  });
  it("rileva scambio, taglio, spostamento e rettifica anche senza bozze", () => {
    for (const change of [{ teamCode: "BBB" }, { state: "cut" }, { slot: "two_way" }, { cost: 9 }] as const) {
      expect(version([{ ...player, ...change }], [])).not.toBe(version([player], []));
    }
  });
  it("ignora le modifiche di altre squadre e le bozze di altre stagioni", () => {
    expect(version([player, { ...player, teamCode: "BBB" }], [
      draft, { ...draft, teamCode: "BBB" }, { ...draft, seasonName: "2025/26" },
    ])).toBe(version([player], [draft]));
  });
});
