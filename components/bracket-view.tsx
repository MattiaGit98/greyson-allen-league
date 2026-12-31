export type BracketTeam = { name: string; score: string; homeAdvantage?: boolean };
export type BracketMatch = { teams: BracketTeam[]; winnerIndex?: number };
export type BracketStage = { name: string; matches: BracketMatch[] };

export function BracketView({ stages }: { stages: BracketStage[] }) {
  return (
    <div className="bracket-frame">
      <div className="bracket-grid" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(210px, 1fr))` }}>
        {stages.map((stage) => (
          <section className="bracket-stage" key={stage.name}>
            <h2>{stage.name}</h2>
            <div className="bracket-matches">
              {stage.matches.map((match, matchIndex) => (
                <article className="bracket-match" key={`${stage.name}-${matchIndex}`}>
                  {match.teams.map((team, teamIndex) => {
                    return (
                      <div className={team ? "" : "empty"} key={teamIndex}>
                        <span>
                          {team?.name && match.winnerIndex === teamIndex ? <b>{team.name}</b> : team?.name || "Da definire"}
                          {team?.name && team.homeAdvantage && <sup className="home-advantage">(C)</sup>}
                        </span>
                        {team?.score !== "" && <strong>{team?.score}</strong>}
                      </div>
                    );
                  })}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
