"use client";

import { useState } from "react";
import { BracketView } from "@/components/bracket-view";
import { Selector } from "@/components/competition-explorer";
import {
  aggregateHistoryNames,
  displayedHistoryBracketStageName,
  displayedHistoryBracketWinner,
  historyCompetitionNames,
  isHistoryCompetitionName,
  type HistoryCompetitionEntry,
  type HistoryCompetitionMap,
  type HistoryCompetitionName,
} from "@/lib/history-competitions";

const publicHistoryMenuOptions = [
  ...historyCompetitionNames.filter((name) => name !== "Draft").slice(0, 2),
  "Draft",
  ...historyCompetitionNames.filter((name) => name !== "Draft").slice(2),
] satisfies HistoryCompetitionName[];

export function HistoryExplorer({ competitions, initialName, initialSeason }: { competitions: HistoryCompetitionMap; initialName?: HistoryCompetitionName; initialSeason?: string }) {
  const [selectedName, setSelectedName] = useState<HistoryCompetitionName>(initialName ?? historyCompetitionNames[0]);
  const [selectedSeason, setSelectedSeason] = useState(initialSeason ?? "");
  const entries = competitions[selectedName];
  const isAggregate = aggregateHistoryNames.has(selectedName);
  const activeEntry = isAggregate
    ? undefined
    : entries.find((entry) => entry.season === selectedSeason) ?? entries[0];

  function changeSection(name: string) {
    if (!isHistoryCompetitionName(name)) return;
    setSelectedName(name);
    setSelectedSeason("");
  }

  return (
    <div className="public-content-with-index history-explorer">
      <div className="public-content-main">
        <div className={`history-selectors public-content-mobile-selector ${isAggregate || !entries.length ? "single" : ""}`}>
          <Selector
            label="Visualizza"
            value={selectedName}
            onChange={changeSection}
            options={publicHistoryMenuOptions}
          />
          {!isAggregate && entries.length > 0 && (
            <label className="view-selector">
              <span>{selectedName === "Draft" ? "Draft" : "Stagione"}</span>
              <select
                value={activeEntry?.season ?? ""}
                onChange={(event) => setSelectedSeason(event.target.value)}
              >
                {entries.map((entry) => (
                  <option value={entry.season} key={entry.season}>{entry.season}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {isAggregate
          ? <StructuredAggregateHistory entries={entries} />
          : activeEntry
            ? <StructuredHistoryContent category={selectedName} entry={activeEntry} />
            : <div className="history-empty">Nessun dato registrato</div>}
      </div>
      <nav className="public-content-index" aria-label="Seleziona contenuto storico">
        <span>Storico</span>
        {publicHistoryMenuOptions.map((name) => (
          <button className={name === selectedName ? "active" : ""} type="button" onClick={() => changeSection(name)} key={name}>
            {name}
          </button>
        ))}
        {!isAggregate && entries.length > 0 && (
          <>
            <span className="public-content-index-subtitle">{selectedName === "Draft" ? "Draft" : "Stagione"}</span>
            {entries.map((entry) => (
              <button className={entry.season === activeEntry?.season ? "active" : ""} type="button" onClick={() => setSelectedSeason(entry.season)} key={entry.season}>
                {entry.season}
              </button>
            ))}
          </>
        )}
      </nav>
    </div>
  );
}

function StructuredHistoryContent({
  category,
  entry,
}: {
  category: HistoryCompetitionName;
  entry: HistoryCompetitionEntry;
}) {
  if (entry.content.kind === "bracket") {
    const bracket = entry.content;
    return (
      <BracketView stages={bracket.stages.map((stage, index) => ({
        name: displayedHistoryBracketStageName(category, bracket, index),
        matches: stage.matches.map((match) => ({
          winnerIndex: displayedHistoryBracketWinner(match),
          teams: match.teams.map((team) => ({
            name: team.teamName,
            score: team.score,
            homeAdvantage: team.homeAdvantage,
          })),
        })),
      }))} />
    );
  }
  if (entry.content.kind === "draft") {
    return (
      <HistoryTable
        title={`DRAFT ${entry.season}`}
        headers={["Scelta", "Squadra", "Giocatore"]}
        rows={entry.content.rows.map((row) => [row.pick, row.team, row.player])}
        accentFirst
      />
    );
  }
  if (entry.content.kind === "winning_roster") {
    return (
      <section className="winning-roster">
        <div><span>Campione</span><strong>{entry.content.teamName || "—"}</strong></div>
        <ul>{entry.content.players.map((player, index) => <li key={index}>{player || "—"}</li>)}</ul>
      </section>
    );
  }
  if (entry.content.kind !== "ranking") {
    return <div className="history-empty">Nessun dato registrato</div>;
  }
  return (
    <HistoryTable
      title={`${category} · ${entry.season}`.toUpperCase()}
      headers={["Pos.", "Squadra"]}
      rows={entry.content.positions.map((team, index) => [String(index + 1), team])}
      accentFirst
    />
  );
}

function StructuredAggregateHistory({ entries }: { entries: HistoryCompetitionEntry[] }) {
  if (!entries.length) return <div className="history-empty">Nessun dato registrato</div>;
  return (
    <div className="history-stack">
      {entries.map((entry, index) => {
        if (entry.content.kind === "honours") {
          return (
            <HistoryTable
              title={entry.season}
              headers={["Stagione", "Squadra", "Proprietari"]}
              rows={entry.content.rows.map((row) => [row.season, row.team, row.owners])}
              key={`${entry.season}-${index}`}
            />
          );
        }
        if (entry.content.kind === "title_counts") {
          return (
            <HistoryTable
              title={entry.season}
              headers={["Nome", "Titoli"]}
              rows={entry.content.rows.map((row) => [row.label, row.count])}
              key={`${entry.season}-${index}`}
            />
          );
        }
        return null;
      })}
    </div>
  );
}

function HistoryTable({
  title,
  headers,
  rows,
  accentFirst = false,
}: {
  title: string;
  headers: string[];
  rows: string[][];
  accentFirst?: boolean;
}) {
  return (
    <section className={`history-table-card history-columns-${headers.length} ${accentFirst ? "compact-first-column" : ""}`}>
      <h2>{title}</h2>
      <div className="history-table-head">
        {headers.map((header) => <span key={header}>{header}</span>)}
      </div>
      {rows.map((row, rowIndex) => (
        <div className="history-table-row" key={`${row[0]}-${rowIndex}`}>
          {row.map((value, columnIndex) => columnIndex === 0 && accentFirst
            ? <strong className="history-rank" key={columnIndex}>{value || "—"}</strong>
            : <span key={columnIndex}>{value || "—"}</span>)}
        </div>
      ))}
      {!rows.length && <div className="data-empty">Nessun dato registrato</div>}
    </section>
  );
}
