import { CompetitionExplorer } from "@/components/competition-explorer";
import { loadCompetitionState } from "@/lib/competition-store";
import { initialCompetitionName } from "@/lib/competitions";
import { leagueMomentFromSeason } from "@/lib/league-moments";
import { loadEditableLeagueState } from "@/lib/league-state";

export default async function CompetitionsPage({ searchParams }: { searchParams: Promise<{ category?: string | string[] }> }) {
  const [{ competitions, teams, season }, { category }, { homepageCompetition }] = await Promise.all([
    loadCompetitionState(), searchParams, loadEditableLeagueState(),
  ]);
  const initialName = initialCompetitionName(category, leagueMomentFromSeason(season), homepageCompetition);
  return (
    <section className="section workbook-page">
      <CompetitionExplorer key={initialName} initialName={initialName} competitions={competitions} teams={teams} />
    </section>
  );
}
