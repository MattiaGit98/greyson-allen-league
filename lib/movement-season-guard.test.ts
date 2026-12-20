import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261220101142_movement_season_guard.sql", "utf8");

it("completa le annate mancanti anche durante un ripristino senza riscrivere gli snapshot", () => {
  expect(sql).toContain("before insert or update of season_name, reverted_at, reverts_movement_id on public.league_movements");
  expect(sql).toContain("new.before_state #>> '{_movementMeta,season_name}'");
  expect(sql).toContain("action in ('league_advanced', 'importable_backup_restored')");
  expect(sql).toContain("created_at <= new.created_at");
  expect(sql).toContain("where nullif(season_name, '') is null");
  expect(sql).not.toMatch(/new\.(before_state|after_state)\s*:=/);
});

it("protegge entrambe le direzioni di annullamento senza privilegi aggiuntivi", () => {
  expect(sql).toContain("old.reverted_at is distinct from new.reverted_at");
  expect(sql).toContain("old.season_name is distinct from active_name");
  expect(sql).toContain("security invoker");
});
