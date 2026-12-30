"use client";

import { preserveFormValues } from "../preserve-form-values";
import { useAdminTeam } from "@/app/admin/use-admin-team";

import { useMemo, useState } from "react";
import { CapForceControl } from "@/app/admin/cap-force-control";
import { salaryCapWarningsForSpaces } from "@/lib/cap-override";
import { entriesForDpeAdjustedCap } from "@/lib/dpe-rules";
import type { LeaguePhase, PlayerListEntry, RosterEntry } from "@/lib/league-types";
import { type LeagueMoment } from "@/lib/league-moments";
import { countActiveRosterSlots, getRosterSlotLimits } from "@/lib/roster-slot-limits";
import { normalizeRosterCorrectionContract, rosterCorrectionContractOptions } from "@/lib/roster-corrections";
import { dpeCountsForRoleMinimums, roleMinimumChecksApply } from "@/lib/role-minimums";
import { calculateCapSpace, followingSeasonName } from "@/lib/season-time";
import { saveRosterCorrections } from "./actions";
import { roleMinimumDeficits, roleMinimums } from "@/lib/rules/roster";

type CorrectionEntry = RosterEntry & { sourceIndex: number };
type Draft = { cost: string; contract: string; remove: boolean };
type AdditionDraft = { playerName: string; cost: string; contract: string; slot: RosterEntry["slot"] };
type SortKey = "name" | "role" | "contract" | "cost";
type SortState = { key: SortKey; direction: "asc" | "desc" };
type GroupKey = RosterEntry["slot"] | "cut";

const groups: { key: GroupKey; label: string; limit?: number }[] = [
  { key: "regular", label: "Roster", limit: 15 },
  { key: "two_way", label: "Two-way", limit: getRosterSlotLimits().two_way },
  { key: "g_league", label: "G-League", limit: 3 },
  { key: "dpe", label: "Disabled player exception" },
  { key: "cut", label: "Tagliati" },
];

export function RosterCorrectionPanel({
  teams,
  entries,
  freeAgents,
  seasonName,
  phase,
  leagueMoment,
  countTeamOptions,
  twoWaySlotLimit,
}: {
  teams: { code: string; name: string }[];
  entries: CorrectionEntry[];
  freeAgents: PlayerListEntry[];
  seasonName: string;
  phase: LeaguePhase;
  leagueMoment: LeagueMoment;
  countTeamOptions: boolean;
  twoWaySlotLimit?: number;
}) {
  const [teamCode, setTeamCode] = useAdminTeam(teams);
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() => Object.fromEntries(
    entries.map((entry) => [entry.sourceIndex, {
      cost: String(entry.cost),
      contract: normalizeRosterCorrectionContract(entry.contract) ?? "",
      remove: false,
    }]),
  ));
  const [sort, setSort] = useState<SortState>({ key: "cost", direction: "desc" });
  const [addition, setAddition] = useState<AdditionDraft>({ playerName: "", cost: "", contract: "", slot: "regular" });
  const [forceCap, setForceCap] = useState(false);
  const [roleMinimumConfirmed, setRoleMinimumConfirmed] = useState(false);
  const team = teams.find((item) => item.code === teamCode) ?? teams[0];
  const teamEntries = entries.filter((entry) => entry.teamCode === team?.code);
  const seasonNames = [0, 1, 2].map((distance) => followingSeasonName(seasonName, distance));
  const contractOptions = rosterCorrectionContractOptions(seasonName, leagueMoment);

  const preview = useMemo(() => buildPreview({
    teamEntries,
    drafts,
    teamCode: team?.code ?? "",
    seasonNames,
    seasonName,
    phase,
    leagueMoment,
    countTeamOptions,
    twoWaySlotLimit,
    addition,
    freeAgents,
  }), [teamEntries, drafts, team?.code, seasonNames, seasonName, phase, leagueMoment, countTeamOptions, addition, freeAgents, twoWaySlotLimit]);

  const changeSort = (key: SortKey) => {
    setSort((current) => current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
      : { key, direction: key === "cost" ? "desc" : "asc" });
  };
  const updateDraft = (sourceIndex: number, patch: Partial<Draft>) => {
    setDrafts((current) => ({ ...current, [sourceIndex]: { ...current[sourceIndex], ...patch } }));
    setForceCap(false);
    setRoleMinimumConfirmed(false);
  };

  if (!team) return <p className="notice error">Non ci sono squadre disponibili.</p>;

  return (
    <form ref={preserveFormValues} action={saveRosterCorrections} className="roster-correction-form">
      <input type="hidden" name="team_code" value={team.code} />
      <input type="hidden" name="corrections_json" value={JSON.stringify(preview.corrections)} />
      <input type="hidden" name="addition_json" value={JSON.stringify(preview.addition)} />
      <input type="hidden" name="force_cap" value={String(forceCap)} />
      <input type="hidden" name="role_minimum_confirmed" value={String(roleMinimumConfirmed)} />

      <label className="admin-team-select roster-correction-team-select">
        <span>Squadra</span>
        <select value={team.code} onChange={(event) => { setTeamCode(event.target.value); setForceCap(false); setRoleMinimumConfirmed(false); }}>
          {teams.map((item) => <option value={item.code} key={item.code}>{formatTeamName(item.name)}</option>)}
        </select>
      </label>

      <div className="team-accordion-content roster-correction-content">
        {groups.map((group) => {
          const rows = sortEntries(
            teamEntries.filter((entry) => placementOf(entry) === group.key),
            drafts,
            sort,
          );
          const activeCount = preview.projectedEntries.filter((entry) => placementOf(entry) === group.key).length;
          return (
            <section className="accordion-data-section roster-correction-section" key={group.key}>
              <p>{group.label} ({activeCount}{group.limit ? `/${group.key === "two_way" ? getRosterSlotLimits({ twoWaySlotLimit }).two_way : group.limit}` : ""})</p>
              <div className="roster-correction-table">
                <div className="roster-correction-head">
                  <SortButton label="Giocatore" sortKey="name" sort={sort} onClick={changeSort} />
                  <SortButton label="Ruolo" sortKey="role" sort={sort} onClick={changeSort} />
                  <SortButton label="Scadenza" sortKey="contract" sort={sort} onClick={changeSort} />
                  <SortButton label="Costo" sortKey="cost" sort={sort} onClick={changeSort} />
                  <span>Rimuovi</span>
                </div>
                {rows.map((entry) => {
                  const draft = drafts[entry.sourceIndex];
                  const invalidContract = !draft.remove && normalizeRosterCorrectionContract(draft.contract) === null;
                  const invalidCost = !draft.remove && !validCost(draft.cost);
                  return (
                    <div className={`roster-correction-row ${draft.remove ? "removed" : ""}`} key={entry.sourceIndex}>
                      <strong>{entry.name}</strong>
                      <span className="roster-correction-role">{entry.role ?? "X"}</span>
                      <select
                        className={invalidContract ? "invalid" : ""}
                        value={draft.contract}
                        disabled={draft.remove || draft.contract === "PENDING"}
                        onChange={(event) => updateDraft(entry.sourceIndex, { contract: event.target.value })}
                        aria-label={`Scadenza di ${entry.name}`}
                        aria-invalid={invalidContract}
                      >
                        {draft.contract === "PENDING"
                          ? <option value="PENDING">Da assegnare</option>
                          : correctionOptionsForCurrentValue(contractOptions, draft.contract).map((option) => (
                            <option value={option.value} key={option.value}>{option.label}</option>
                          ))}
                      </select>
                      <input
                        className={invalidCost ? "invalid" : ""}
                        type="number"
                        min="0"
                        step="1"
                        value={draft.cost}
                        disabled={draft.remove}
                        onChange={(event) => updateDraft(entry.sourceIndex, { cost: event.target.value })}
                        aria-label={`Costo di ${entry.name}`}
                        aria-invalid={invalidCost}
                      />
                      <button
                        className="roster-correction-remove"
                        type="button"
                        onClick={() => updateDraft(entry.sourceIndex, { remove: !draft.remove })}
                        aria-label={draft.remove ? `Ripristina ${entry.name}` : `Rimuovi ${entry.name}`}
                      >{draft.remove ? "↶" : "×"}</button>
                    </div>
                  );
                })}
                {!rows.length && <div className="data-empty">—</div>}
              </div>
            </section>
          );
        })}

        <section className="accordion-data-section roster-correction-section roster-correction-addition">
          <p>Aggiungi free agent</p>
          <div className="roster-correction-add-grid">
            <label>
              <span>Giocatore</span>
              <input
                type="search"
                list="roster-correction-free-agents"
                value={addition.playerName}
                placeholder="Cerca nel listone…"
                onChange={(event) => { setAddition((current) => ({ ...current, playerName: event.target.value })); setForceCap(false); setRoleMinimumConfirmed(false); }}
              />
              <datalist id="roster-correction-free-agents">
                {[...freeAgents]
                  .sort((left, right) => left.name.localeCompare(right.name, "it", { sensitivity: "base" }))
                  .map((player) => <option value={player.name} key={player.name} />)}
              </datalist>
            </label>
            <label><span>Ruolo</span><strong>{preview.additionPlayer?.role ?? "X"}</strong></label>
            <label>
              <span>Scadenza</span>
              <select value={addition.contract} onChange={(event) => { setAddition((current) => ({ ...current, contract: event.target.value })); setForceCap(false); setRoleMinimumConfirmed(false); }}>
                <option value="">Seleziona</option>
                {contractOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label>
              <span>Costo</span>
              <input type="number" min="0" step="1" value={addition.cost} onChange={(event) => { setAddition((current) => ({ ...current, cost: event.target.value })); setForceCap(false); setRoleMinimumConfirmed(false); }} />
            </label>
            <label>
              <span>Slot</span>
              <select value={addition.slot} onChange={(event) => { setAddition((current) => ({ ...current, slot: event.target.value as RosterEntry["slot"] })); setForceCap(false); setRoleMinimumConfirmed(false); }}>
                <option value="regular">Roster</option>
                <option value="two_way">Two-way</option>
                <option value="g_league">G-League</option>
                <option value="dpe">DPE</option>
              </select>
            </label>
          </div>
        </section>

        <section className="roster-correction-recap">
          <div className="auction-modal-summary cap-three-years">
            {seasonNames.map((name, index) => (
              <Metric label={`Cap libero ${name}`} value={`${preview.spacesBefore[index]} → ${preview.spacesAfter[index]}`} key={name} />
            ))}
          </div>
          <div className="auction-modal-summary operation-comparison-summary">
            <Metric label="Ruoli" value={`${formatRoles(preview.rolesBefore)} → ${formatRoles(preview.roles)}`} />
            <Metric label="Slot" value={`${formatSlots(preview.slotsBefore, twoWaySlotLimit)} → ${formatSlots(preview.slots, twoWaySlotLimit)}`} />
          </div>
          {preview.errors.map((error) => <p className="validation error" key={error}>{error}</p>)}
          {preview.roleWarnings.map((warning) => <p className="validation warning" key={warning}>{warning}</p>)}
          {preview.roleMinimumSlotError && <p className="validation error">{preview.roleMinimumSlotError}</p>}
          {preview.roleWarnings.length > 0 && !preview.roleMinimumSlotError && (
            <label className="operation-check role-minimum-check">
              <input type="checkbox" checked={roleMinimumConfirmed} onChange={(event) => setRoleMinimumConfirmed(event.target.checked)} />
              Confermo che assegnerò in seguito i free agent casuali da 1 credito necessari per ripristinare i ruoli.
            </label>
          )}
          <CapForceControl warnings={preview.capWarnings} checked={forceCap} onChange={setForceCap} />
        </section>
      </div>

      <button
        className="button primary roster-correction-save"
        type="submit"
        disabled={preview.errors.length > 0 || (preview.corrections.length === 0 && !preview.addition) || (preview.capWarnings.length > 0 && !forceCap) || preview.roleMinimumSlotError !== null || (preview.roleWarnings.length > 0 && !roleMinimumConfirmed)}
      >Salva rettifiche roster</button>
    </form>
  );
}

function buildPreview({
  teamEntries,
  drafts,
  teamCode,
  seasonNames,
  seasonName,
  phase,
  leagueMoment,
  countTeamOptions,
  twoWaySlotLimit,
  addition,
  freeAgents,
}: {
  teamEntries: CorrectionEntry[];
  drafts: Record<number, Draft>;
  teamCode: string;
  seasonNames: string[];
  seasonName: string;
  phase: LeaguePhase;
  leagueMoment: LeagueMoment;
  countTeamOptions: boolean;
  twoWaySlotLimit?: number;
  addition: AdditionDraft;
  freeAgents: PlayerListEntry[];
}) {
  const rosterSlotLimits = getRosterSlotLimits({ twoWaySlotLimit });
  const errors: string[] = [];
  const corrections = teamEntries.flatMap((entry) => {
    const draft = drafts[entry.sourceIndex];
    const normalizedContract = normalizeRosterCorrectionContract(draft.contract);
    const initialContract = normalizeRosterCorrectionContract(entry.contract);
    if (!draft.remove && !normalizedContract) errors.push(`${entry.name}: scadenza “${draft.contract || "vuota"}” non riconosciuta.`);
    if (!draft.remove && normalizedContract === "PENDING" && initialContract !== "PENDING") {
      errors.push(`${entry.name}: non puoi assegnare PENDING a un contratto già pubblicato.`);
    }
    if (!draft.remove && !validCost(draft.cost)) errors.push(`${entry.name}: il costo deve essere un intero non negativo.`);
    const cost = Number(draft.cost);
    const changed = draft.remove || cost !== entry.cost || normalizedContract !== initialContract;
    return changed ? [{
      sourceIndex: entry.sourceIndex,
      playerName: entry.name,
      cost,
      contract: normalizedContract ?? draft.contract,
      remove: draft.remove,
    }] : [];
  });
  let projectedEntries = teamEntries.flatMap((entry): RosterEntry[] => {
    const draft = drafts[entry.sourceIndex];
    if (draft.remove) return [];
    return [{
      ...entry,
      cost: validCost(draft.cost) ? Number(draft.cost) : entry.cost,
      contract: normalizeRosterCorrectionContract(draft.contract) ?? entry.contract,
    }];
  });
  const additionPlayer = freeAgents.find((player) => normalizeName(player.name) === normalizeName(addition.playerName));
  const additionRequested = Boolean(addition.playerName.trim() || addition.cost.trim() || addition.contract.trim());
  let validAddition: { playerName: string; cost: number; contract: string; slot: RosterEntry["slot"] } | null = null;
  if (additionRequested) {
    if (!additionPlayer) errors.push("Nuova aggiunta: seleziona un free agent dall’elenco.");
    const contract = normalizeRosterCorrectionContract(addition.contract);
    if (!contract || contract === "PENDING") errors.push("Nuova aggiunta: scadenza non riconosciuta.");
    if (!validCost(addition.cost)) errors.push("Nuova aggiunta: il costo deve essere un intero non negativo.");
    if (additionPlayer && contract && contract !== "PENDING" && validCost(addition.cost)) {
      validAddition = { playerName: additionPlayer.name, cost: Number(addition.cost), contract, slot: addition.slot };
      projectedEntries = [...projectedEntries, {
        name: additionPlayer.name,
        role: additionPlayer.role === "X" ? undefined : additionPlayer.role,
        cost: Number(addition.cost),
        contract,
        state: "active",
        slot: addition.slot,
        teamCode,
        contractStartSeason: seasonName,
      }];
    }
  }
  const spacesBefore = capSpaces(teamEntries, seasonNames, seasonName, countTeamOptions);
  const spacesAfter = capSpaces(projectedEntries, seasonNames, seasonName, countTeamOptions);
  const capWarnings = salaryCapWarningsForSpaces({ before: spacesBefore, after: spacesAfter, seasonNames, phase, currentMoment: leagueMoment });
  const slotsBefore = countActiveRosterSlots(teamEntries, teamCode);
  const slots = countActiveRosterSlots(projectedEntries, teamCode);
  (Object.keys(rosterSlotLimits) as (keyof typeof rosterSlotLimits)[]).forEach((slot) => {
    if (slots[slot] > rosterSlotLimits[slot]) errors.push(`Slot ${slotLabel(slot)} oltre il limite: ${slots[slot]}/${rosterSlotLimits[slot]}.`);
  });
  const rolesBefore = countRoles(teamEntries, leagueMoment);
  const roles = countRoles(projectedEntries, leagueMoment);
  const roleMinimumsApply = roleMinimumChecksApply(phase, leagueMoment);
  const missingRoles = roleMinimumDeficits(roles);
  const roleWarnings = roleMinimumsApply
    ? (["G", "A", "C"] as const).flatMap((role) => {
      return missingRoles[role] > 0 ? [`Minimo di ruolo ${role} non rispettato: ${roles[role]}/${roleMinimums[role]}.`] : [];
    })
    : [];
  const roleMinimumMissing = roleMinimumsApply
    ? missingRoles.G + missingRoles.A + missingRoles.C
    : 0;
  const freeRoleRecoverySlots = Math.max(0, 15 - slots.regular) + Math.max(0, rosterSlotLimits.two_way - slots.two_way);
  const roleMinimumSlotError = roleMinimumMissing > freeRoleRecoverySlots
    ? `Servono ${roleMinimumMissing} slot tra roster e Two-way per ripristinare i minimi di ruolo, ma ne restano ${freeRoleRecoverySlots}.`
    : null;
  return {
    corrections,
    addition: validAddition,
    additionPlayer,
    projectedEntries,
    spacesBefore,
    spacesAfter,
    capWarnings: [...new Set(capWarnings)],
    slotsBefore,
    slots,
    rolesBefore,
    roles,
    errors: [...new Set(errors)],
    roleWarnings,
    roleMinimumSlotError,
    removedCount: corrections.filter((correction) => correction.remove).length,
    changedCount: corrections.filter((correction) => !correction.remove).length,
  };
}

function countRoles(entries: RosterEntry[], leagueMoment: LeagueMoment) {
  return entries
    .filter((entry) => entry.state === "active" && (entry.slot !== "dpe" || dpeCountsForRoleMinimums(leagueMoment)))
    .reduce((counts, entry) => {
      if (entry.role) counts[entry.role] += 1;
      return counts;
    }, { G: 0, A: 0, C: 0 });
}

function formatRoles(roles: Record<"G" | "A" | "C", number>) {
  return `${roles.G}/5 G · ${roles.A}/5 A · ${roles.C}/3 C`;
}

function formatSlots(slots: ReturnType<typeof countActiveRosterSlots>, twoWaySlotLimit?: number) {
  return `${slots.regular}/15 · ${slots.two_way}/${getRosterSlotLimits({ twoWaySlotLimit }).two_way} · ${slots.g_league}/3 · ${slots.dpe} DPE`;
}

function correctionOptionsForCurrentValue(
  options: ReturnType<typeof rosterCorrectionContractOptions>,
  currentValue: string,
) {
  if (!currentValue) return [{ value: "", label: "Seleziona" }, ...options];
  if (options.some((option) => option.value === currentValue)) return options;
  return [{ value: currentValue, label: `${formatContractOptionLabel(currentValue)} · valore esistente` }, ...options];
}

function formatContractOptionLabel(value: string) {
  const qualifyingOffer = value.match(/^(\d{2}) \(Q\)$/);
  if (qualifyingOffer) return `${qualifyingOffer[1]} → Q.O.`;
  const extension = value.match(/^(\d{2}) \(E\)$/);
  if (extension) return `${extension[1]} EXT`;
  return value;
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("it-IT");
}

function capSpaces(entries: RosterEntry[], seasonNames: string[], optionSeasonName: string, countTeamOptions: boolean) {
  return seasonNames.map((name, distance) => calculateCapSpace({
    entries: entriesForDpeAdjustedCap(entries, distance),
    seasonName: name,
    optionSeasonName,
    countTeamOptions,
  }));
}

function sortEntries(entries: CorrectionEntry[], drafts: Record<number, Draft>, sort: SortState) {
  const direction = sort.direction === "asc" ? 1 : -1;
  return [...entries].sort((left, right) => {
    const leftDraft = drafts[left.sourceIndex];
    const rightDraft = drafts[right.sourceIndex];
    let comparison = 0;
    if (sort.key === "name") comparison = left.name.localeCompare(right.name, "it");
    if (sort.key === "role") comparison = roleOrder(left.role) - roleOrder(right.role);
    if (sort.key === "contract") comparison = contractOrder(leftDraft.contract) - contractOrder(rightDraft.contract);
    if (sort.key === "cost") comparison = Number(leftDraft.cost) - Number(rightDraft.cost);
    return comparison * direction || left.name.localeCompare(right.name, "it");
  });
}

function SortButton({ label, sortKey, sort, onClick }: { label: string; sortKey: SortKey; sort: SortState; onClick: (key: SortKey) => void }) {
  const active = sort.key === sortKey;
  return <button type="button" onClick={() => onClick(sortKey)}>{label}{active ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</button>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function validCost(value: string) {
  const cost = Number(value);
  return value.trim() !== "" && Number.isSafeInteger(cost) && cost >= 0;
}

function placementOf(entry: RosterEntry): GroupKey {
  return entry.state === "cut" ? "cut" : entry.slot;
}

function roleOrder(role: RosterEntry["role"]) {
  return role === "G" ? 0 : role === "A" ? 1 : role === "C" ? 2 : 3;
}

function contractOrder(contract: string) {
  if (contract.trim().toLocaleUpperCase("it-IT") === "T.O.") return 998;
  return Number(contract.match(/^\d{2}/)?.[0] ?? 999);
}

function slotLabel(slot: RosterEntry["slot"]) {
  if (slot === "two_way") return "Two-way";
  if (slot === "g_league") return "G-League";
  if (slot === "dpe") return "DPE";
  return "Roster";
}

function formatTeamName(name: string) {
  return name.toLocaleLowerCase("it-IT").replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toLocaleUpperCase("it-IT"));
}
