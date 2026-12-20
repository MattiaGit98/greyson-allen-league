import type { loadCompetitionState } from "./competition-store";
import { loadHistoryCompetitionState } from "./history-competition-store";
import { leagueMomentLabels } from "./league-moments";
import type { EditableLeagueState } from "./league-state";

export type PhaseSeasonSnapshot = {
  id: string;
  name: string;
  status: string;
  team_options_resolved: boolean;
  trade_deadline_passed: boolean;
  timeline_moment?: string | null;
  phase_dates?: unknown;
};

export async function preparePhaseBackup(
  season: PhaseSeasonSnapshot,
  state: EditableLeagueState,
  fromPhase: string,
  toPhase: string,
  competitions: Awaited<ReturnType<typeof loadCompetitionState>>,
) {
  const history = await loadHistoryCompetitionState();
  return {
    season_id: season.id,
    from_phase: fromPhase,
    to_phase: toPhase,
    season_snapshot: season,
    state_snapshot: state,
    history_snapshot: history.competitions,
    competition_snapshot: competitions.competitions,
  };
}

export const phaseStepLabels: Record<string, string> = {
  ...leagueMomentLabels,
};
