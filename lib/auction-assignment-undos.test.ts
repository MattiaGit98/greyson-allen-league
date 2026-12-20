import { describe, expect, it, vi } from "vitest";
import { loadAuctionAssignmentUndos } from "./auction-assignment-undos";

const season = "2026/27";
const entry = { name: "Giocatore", teamCode: "AAA", auctionPrice: 3, contractStartSeason: season, state: "active" } as const;
const row = { id: "1", summary: "Acquisto", auction_player_name: entry.name, auction_team_code: entry.teamCode, auction_cost: 3 };

function setup() {
  const query = {
    from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), range: vi.fn(),
  };
  const client = query as unknown as Parameters<typeof loadAuctionAssignmentUndos>[0];
  return { query, client };
}

describe("annullamenti nel pannello asta", () => {
  it("non consulta il registro senza acquisti attivi di questa stagione", async () => {
    const { client, query } = setup();
    expect(await loadAuctionAssignmentUndos(client, season, [
      { ...entry, state: "cut" }, { ...entry, contractStartSeason: "2025/26" }, { ...entry, auctionPrice: undefined },
    ])).toEqual({});
    expect(query.from).not.toHaveBeenCalled();
  });

  it("usa solo metadati degli acquisti non annullati e non ripiega su un acquisto precedente", async () => {
    const { client, query } = setup();
    query.range.mockResolvedValue({ data: [{ ...row, id: "2", auction_team_code: "BBB" }, row] });
    const result = await loadAuctionAssignmentUndos(client, season, [entry]);
    expect(query.select).toHaveBeenCalledWith("id,summary,auction_player_name,auction_team_code,auction_cost");
    expect(query.eq).toHaveBeenCalledWith("operation_type", "acquisto_asta");
    expect(query.eq).toHaveBeenCalledWith("auction_season_name", season);
    expect(query.is).toHaveBeenCalledWith("reverted_at", null);
    expect(result[entry.name]).toMatchObject({ movementId: "2", disabled: true });
  });

  it("trova anche un acquisto oltre le prime 300 chiamate", async () => {
    const { client, query } = setup();
    query.range.mockResolvedValueOnce({ data: Array(300).fill({ ...row, auction_player_name: "Altro" }) })
      .mockResolvedValueOnce({ data: [row] });
    const result = await loadAuctionAssignmentUndos(client, season, [entry]);
    expect(query.range).toHaveBeenLastCalledWith(300, 599);
    expect(result[entry.name]).toMatchObject({ movementId: "1", disabled: false });
  });
});
