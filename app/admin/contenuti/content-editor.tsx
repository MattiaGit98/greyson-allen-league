"use client";

import { preserveFormValues } from "../preserve-form-values";
import { adminOperationError } from "@/lib/admin-operation-error";
import { useActionState, useState, type CSSProperties } from "react";
import {
  bracketUnknownTeamCode,
  competitionNames,
  cupGroupValidationErrors,
  cupTeamResult,
  emptyBracketMatch,
  resizeBracketStage,
  formatCompetitionNumber,
  playoffFinalMatch,
  playoffFinalMatchCountError,
  sortedCupTeams,
  updateBracketTeam,
  withBracketWinner,
  type BracketContent,
  type BracketMatchContent,
  type BracketTeamSlot,
  type CompetitionContent,
  type CompetitionContentMap,
  type CompetitionName,
  type CompetitionTeam,
  type CupGroupContent,
  type RankingContent,
} from "@/lib/competitions";
import { saveCompetitionContent, type ContentSaveState } from "./actions";
import { HomepageFeatureToggle } from "@/components/home-feature-toggle";

const initialState: ContentSaveState = {};

export function ContentEditor({
  competitions,
  teams,
  homepageCompetition,
}: {
  competitions: CompetitionContentMap;
  teams: CompetitionTeam[];
  homepageCompetition: CompetitionName | null;
}) {
  const [selectedName, setSelectedName] = useState<CompetitionName>(competitionNames[0]);
  const [drafts, setDrafts] = useState<CompetitionContentMap>(competitions);
  const [selectedHomepageCompetition, setSelectedHomepageCompetition] = useState<CompetitionName | null>(homepageCompetition);

  function updateContent(content: CompetitionContent) {
    setDrafts((current) => ({ ...current, [selectedName]: content }));
  }

  return (
    <>
      <div className="content-editor-selectors single">
        <label>
          <span>Contenuto</span>
          <select value={selectedName} onChange={(event) => setSelectedName(event.target.value as CompetitionName)}>
            {competitionNames.map((name) => <option value={name} key={name}>{name}</option>)}
          </select>
        </label>
        <HomepageFeatureToggle kind="competition" value={selectedName} selected={selectedHomepageCompetition === selectedName} onSelectionChange={(value) => setSelectedHomepageCompetition(value as CompetitionName | null)} />
      </div>
      <CompetitionForm
        name={selectedName}
        content={drafts[selectedName]}
        teams={teams}
        onChange={updateContent}
        key={selectedName}
      />
    </>
  );
}

function CompetitionForm({
  name,
  content,
  teams,
  onChange,
}: {
  name: CompetitionName;
  content: CompetitionContent;
  teams: CompetitionTeam[];
  onChange: (content: CompetitionContent) => void;
}) {
  const [state, action, pending] = useActionState(saveCompetitionContent, initialState);
  const validationErrors = content.kind === "cup_group" ? cupGroupValidationErrors(content, teams.map((team) => team.code))
    : name === "Playoff" && !playoffFinalMatch(content) ? [playoffFinalMatchCountError] : [];
  return (
    <form ref={preserveFormValues} action={action} className="content-editor-form competition-editor-form">
      <input type="hidden" name="competition_name" value={name} />
      <input type="hidden" name="content_json" value={JSON.stringify(content)} />
      {content.kind === "ranking" && <RankingEditor content={content} teams={teams} onChange={onChange} />}
      {content.kind === "cup_group" && <CupGroupEditor content={content} teams={teams} onChange={onChange} />}
      {content.kind === "bracket" && <BracketEditor content={content} teams={teams} onChange={onChange} />}
      {validationErrors.length > 0 && <div className="notice error cup-validation-errors" role="alert">
        <strong>Salvataggio bloccato</strong>
        <ul>{validationErrors.map((error) => <li key={error}>{error}</li>)}</ul>
      </div>}
      {state.error && <p className="notice error">{adminOperationError(state.error)}</p>}
      {state.message && <p className="notice success">{state.message}</p>}
      <button className="button primary content-save-button" type="submit" disabled={pending || validationErrors.length > 0}>
        {pending ? "Salvataggio…" : "Salva modifiche"}
      </button>
    </form>
  );
}

function RankingEditor({
  content,
  teams,
  onChange,
}: {
  content: RankingContent;
  teams: CompetitionTeam[];
  onChange: (content: RankingContent) => void;
}) {
  const usedTeams = new Set(content.positions.filter((code): code is string => Boolean(code)));
  function updatePosition(index: number, value: string) {
    const positions = [...content.positions];
    positions[index] = value || null;
    onChange({ ...content, positions });
  }

  return (
    <div className="ranking-admin-table">
      <div className="ranking-admin-head"><span>Pos.</span><span>Squadra</span></div>
      {content.positions.map((code, index) => (
        <label className="ranking-admin-row" key={index}>
          <strong className="standing-position">{index + 1}</strong>
          <select value={code ?? ""} onChange={(event) => updatePosition(index, event.target.value)}>
            <option value="">Posizione vuota</option>
            {teams.map((team) => (
              <option value={team.code} disabled={usedTeams.has(team.code) && team.code !== code} key={team.code}>
                {team.name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

function CupGroupEditor({
  content,
  teams,
  onChange,
}: {
  content: CupGroupContent;
  teams: CompetitionTeam[];
  onChange: (content: CupGroupContent) => void;
}) {
  const [roundsDraft, setRoundsDraft] = useState(content.rounds);
  const [reductionConfirmation, setReductionConfirmation] = useState(false);
  const ranking = sortedCupTeams(content, teams);
  const positionByCode = new Map(ranking.map((row, index) => [row.team.code, index + 1]));
  const tableColumns = {
    "--cup-round-count": content.rounds,
    "--cup-table-min-width": `${Math.max(620, 370 + content.rounds * 150)}px`,
  } as CSSProperties;

  function updateRounds(rounds: number) {
    const results = Object.fromEntries(teams.map((team) => {
      const current = cupTeamResult(content, team.code);
      return [team.code, {
        wins: Array.from({ length: rounds }, (_, index) => current.wins[index] ?? null),
        scores: Array.from({ length: rounds }, (_, index) => current.scores[index] ?? ""),
      }];
    }));
    onChange({ ...content, rounds, results });
    setReductionConfirmation(false);
  }

  function requestRoundsUpdate() {
    if (roundsDraft === content.rounds) return;
    const removesSavedResults = roundsDraft < content.rounds && Object.values(content.results).some((result) => (
      result.wins.slice(roundsDraft).some((win) => win !== null)
      || result.scores.slice(roundsDraft).some((score) => score.trim() !== "")
    ));
    if (removesSavedResults && !reductionConfirmation) {
      setReductionConfirmation(true);
      return;
    }
    updateRounds(roundsDraft);
  }

  function updateResult(code: string, field: "wins" | "scores", round: number, value: string) {
    const result = cupTeamResult(content, code);
    if (field === "wins") result.wins[round] = value === "0" ? 0 : value === "1" ? 1 : null;
    else result.scores[round] = value;
    onChange({ ...content, results: { ...content.results, [code]: result } });
  }

  return (
    <>
      <div className="cup-round-count-control">
        <label className="cup-round-count-field">
          <span>Numero di giornate</span>
          <select value={roundsDraft} onChange={(event) => {
            setRoundsDraft(Number(event.target.value));
            setReductionConfirmation(false);
          }}>
            {Array.from({ length: 10 }, (_, index) => index + 1).map((rounds) => (
              <option value={rounds} key={rounds}>{rounds}</option>
            ))}
          </select>
        </label>
        <button className={`button cup-round-count-apply${reductionConfirmation ? " destructive" : ""}`} type="button" onClick={requestRoundsUpdate} disabled={roundsDraft === content.rounds}>
          {reductionConfirmation ? "Conferma riduzione" : "Applica"}
        </button>
        {reductionConfirmation && <p>La riduzione eliminerà i risultati già compilati nelle giornate rimosse. Premi di nuovo per confermare.</p>}
      </div>
      <div className="cup-admin-table">
        <div className="cup-admin-head" style={tableColumns}>
          <span>Squadra</span><span>V</span><span>Totale</span>
          {Array.from({ length: content.rounds }, (_, index) => <span key={index}>G{index + 1}</span>)}
        </div>
        {teams.map((team) => {
          const result = cupTeamResult(content, team.code);
          const totals = ranking.find((row) => row.team.code === team.code)!.totals;
          return (
            <article className="cup-admin-row" style={tableColumns} key={team.code}>
              <div className="cup-admin-team">
                <strong className="standing-position">{positionByCode.get(team.code)}</strong>
                <b>{team.name}</b>
              </div>
              <strong className="cup-admin-total">{totals.wins}</strong>
              <strong className="cup-admin-total">{formatCompetitionNumber(totals.score)}</strong>
              {Array.from({ length: content.rounds }, (_, round) => (
                <div className="cup-round-inputs" key={round}>
                  <b>G{round + 1}</b>
                  <div className="cup-outcome-options" role="group" aria-label={`Esito ${team.name}, G${round + 1}`}>
                    {([1, 0] as const).map((outcome) => <label key={outcome}>
                      <input type="checkbox" checked={result.wins[round] === outcome} aria-label={`${outcome === 1 ? "Vittoria" : "Sconfitta"} ${team.name}, G${round + 1}`} onChange={(event) => updateResult(team.code, "wins", round, event.target.checked ? String(outcome) : "")} />
                      <span>{outcome === 1 ? "W" : "L"}</span>
                    </label>)}
                  </div>
                  <label><span>Punteggio</span><input inputMode="decimal" value={result.scores[round]} onChange={(event) => updateResult(team.code, "scores", round, event.target.value)} placeholder="—" /></label>
                </div>
              ))}
            </article>
          );
        })}
      </div>
    </>
  );
}

function BracketEditor({
  content,
  teams,
  onChange,
}: {
  content: BracketContent;
  teams: CompetitionTeam[];
  onChange: (content: BracketContent) => void;
}) {
  function updateStage(stageIndex: number, updater: (stage: BracketContent["stages"][number]) => BracketContent["stages"][number]) {
    onChange({
      ...content,
      stages: content.stages.map((stage, index) => index === stageIndex ? updater(stage) : stage),
    });
  }

  function resizeStage(stageIndex: number, count: number, collective: boolean) {
    const stage = content.stages[stageIndex];
    const next = resizeBracketStage(stage, count, collective);
    const removed = stage.matches.flatMap((match) => match.teams).slice(collective ? Math.max(2, count) : count * 2);
    const losesWins = stage.matches.some((match, i) => match.winnerIndex !== undefined && next.matches[i]?.winnerIndex !== match.winnerIndex);
    if ((losesWins || removed.some((slot) => slot.teamCode || slot.score || slot.homeAdvantage))
      && !window.confirm("Il cambio di formato rimuoverà dati o vittorie già inseriti in questo turno. Continuare?")) return;
    updateStage(stageIndex, () => next);
  }

  function moveStage(stageIndex: number, direction: -1 | 1) {
    const destination = stageIndex + direction;
    if (destination < 0 || destination >= content.stages.length) return;
    const stages = [...content.stages];
    [stages[stageIndex], stages[destination]] = [stages[destination], stages[stageIndex]];
    onChange({ ...content, stages });
  }

  function updateSlot(stageIndex: number, matchIndex: number, teamIndex: number, patch: Partial<BracketTeamSlot>) {
    updateMatch(stageIndex, matchIndex, (match) => updateBracketTeam(match, teamIndex, patch));
  }

  function updateMatch(stageIndex: number, matchIndex: number, updater: (match: BracketMatchContent) => BracketMatchContent) {
    updateStage(stageIndex, (stage) => ({
      ...stage,
      matches: stage.matches.map((match, index) => index === matchIndex ? updater(match) : match),
    }));
  }

  return (
    <>
      <div className="bracket-admin-stages">
        {content.stages.map((stage, stageIndex) => (
          <section className="bracket-admin-stage" key={stageIndex}>
            <div className="bracket-admin-stage-head">
              <label><span>Nome colonna</span><input value={stage.name} onChange={(event) => updateStage(stageIndex, (current) => ({ ...current, name: event.target.value }))} /></label>
              <label><span>{stage.collective ? "Squadre" : "Incontri"}</span>
                <select value={stage.collective ? stage.matches[0].teams.length : stage.matches.length} onChange={(event) => resizeStage(stageIndex, Number(event.target.value), !!stage.collective)}>
                  {Array.from({ length: 16 }, (_, i) => i + 1).filter((n) => !stage.collective || n >= 2).map((n) => <option value={n} key={n}>{n}</option>)}
                </select>
              </label>
              <div className="bracket-stage-actions">
                <button type="button" onClick={() => moveStage(stageIndex, -1)} disabled={stageIndex === 0} aria-label="Sposta colonna a sinistra">←</button>
                <button type="button" onClick={() => moveStage(stageIndex, 1)} disabled={stageIndex === content.stages.length - 1} aria-label="Sposta colonna a destra">→</button>
                <button className="remove" type="button" onClick={() => onChange({ ...content, stages: content.stages.filter((_, index) => index !== stageIndex) })} disabled={content.stages.length === 1} aria-label="Elimina colonna">×</button>
              </div>
              <label className="bracket-collective">
                <input type="checkbox" checked={!!stage.collective} onChange={(event) => resizeStage(stageIndex,
                  stage.collective ? Math.ceil(stage.matches[0].teams.length / 2) : stage.matches.length, event.target.checked)} />
                Turno complessivo
              </label>
            </div>
            <div className="bracket-admin-matches">
              {stage.matches.map((match, matchIndex) => (
                <article className="bracket-admin-match" key={matchIndex}>
                  <span>{stage.collective ? "Incontro unico" : `Incontro ${matchIndex + 1}`}</span>
                  {match.teams.map((slot, teamIndex) => {
                    const isWinner = match.winnerIndex === teamIndex;
                    return (
                      <div className={`bracket-admin-team bracket-admin-team-current${isWinner ? " is-winner" : ""}`} key={teamIndex}>
                        <select value={slot.teamCode ?? ""} onChange={(event) => updateSlot(stageIndex, matchIndex, teamIndex, { teamCode: event.target.value || null })} aria-label={`Squadra ${teamIndex + 1}`}>
                          <option value="">Da definire</option>
                          <option value={bracketUnknownTeamCode}>X</option>
                          {teams.map((team) => <option value={team.code} disabled={match.teams.some((other, i) => i !== teamIndex && other.teamCode === team.code)} key={team.code}>{team.name}</option>)}
                        </select>
                        <input className="bracket-score-input" value={slot.score} onChange={(event) => updateSlot(stageIndex, matchIndex, teamIndex, { score: event.target.value })} placeholder="Punti" aria-label={`Punteggio squadra ${teamIndex + 1}`} />
                        <label className="home-advantage-toggle"><input type="checkbox" checked={slot.homeAdvantage} onChange={(event) => updateSlot(stageIndex, matchIndex, teamIndex, { homeAdvantage: event.target.checked })} /><span>Casa</span></label>
                        <label className="home-advantage-toggle">
                          <input type="checkbox" checked={isWinner} disabled={!slot.teamCode || slot.teamCode === bracketUnknownTeamCode} aria-label={`Win squadra ${teamIndex + 1}`} onChange={(event) => {
                            const winnerIndex = event.target.checked ? teamIndex : undefined;
                            updateMatch(stageIndex, matchIndex, (current) => withBracketWinner(current, winnerIndex));
                          }} />
                          <span>Win</span>
                        </label>
                      </div>
                    );
                  })}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
      <button className="bracket-add-stage" type="button" onClick={() => onChange({ ...content, stages: [...content.stages, { name: "Nuovo turno", matches: [emptyBracketMatch()] }] })}>
        + Aggiungi colonna
      </button>
    </>
  );
}
