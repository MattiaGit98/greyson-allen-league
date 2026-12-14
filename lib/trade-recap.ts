import type { TradeSlot, TradePlayerMove, TradePickMove, TradePickClauseAgreement, TradeExistingClauseChange, TradeQualifyingOfferMove, TradeCut, TradePromotion } from "./rules/trade";
import type { ExistingTradeClauseAgreement } from "./trade-state";
import type { TradeStretchMove } from "./trade-stretch";

type RecapTeam = { code: string; name: string };
type RecapClause = TradePickClauseAgreement & {
  pickTitle: string;
  counterpartyTitle: string | null;
  counterpartyTeamCode: string | null;
};

export function formatTeamName(name: string) {
  return name
    .toLocaleLowerCase("it-IT")
    .replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toLocaleUpperCase("it-IT"));
}

export function teamName(code: string, teams: RecapTeam[]) {
  return formatTeamName(teams.find((team) => team.code === code)?.name ?? code);
}

export function slotLabel(slot: TradeSlot) {
  if (slot === "two_way") return "Two-way";
  if (slot === "g_league") return "G-League";
  if (slot === "dpe") return "DPE";
  return "Roster";
}

export function tradeSimulationRecap({
  stretches = [],
  teams,
  participantCodes,
  playerMoves,
  pickMoves,
  pickClauses,
  existingClauseChanges,
  qualifyingOfferMoves,
  cuts,
  promotions,
  existingClauseAgreements,
}: {
  teams: RecapTeam[];
  participantCodes: string[];
  playerMoves: (TradePlayerMove & { name: string })[];
  pickMoves: (TradePickMove & { originOrOverall: string | number })[];
  pickClauses: RecapClause[];
  existingClauseChanges: TradeExistingClauseChange[];
  qualifyingOfferMoves: (TradeQualifyingOfferMove & { playerName: string; amount: number })[];
  cuts: (TradeCut & { name: string })[];
  promotions: (TradePromotion & { name: string })[];
  existingClauseAgreements: ExistingTradeClauseAgreement[];
  stretches?: TradeStretchMove[];
}) {
  const lines: string[] = [];
  const movedPickIds = new Set(pickMoves.map((move) => move.id));
  const describeStretch = (name: string, years: number, total: number) => {
    const installment = Math.ceil(total / years);
    return `${name}: ${years} rate da ${installment} ${installment === 1 ? "credito" : "crediti"}`;
  };

  participantCodes.forEach((teamCode) => {
    const outgoing = [
      ...playerMoves
        .filter((move) => move.fromTeamCode === teamCode)
        .map((move) => move.name),
      ...pickMoves
        .filter((move) => move.fromTeamCode === teamCode)
        .map((move) => `Scelta ${pickTitle(move)}`),
      ...qualifyingOfferMoves
        .filter((move) => move.fromTeamCode === teamCode)
        .map((move) => `Q.O. ${move.playerName} (${move.amount} crediti)`),
    ];
    const incoming = [
      ...playerMoves
        .filter((move) => move.toTeamCode === teamCode)
        .map((move) => move.name),
      ...pickMoves
        .filter((move) => move.toTeamCode === teamCode)
        .map((move) => `Scelta ${pickTitle(move)}`),
      ...qualifyingOfferMoves
        .filter((move) => move.toTeamCode === teamCode)
        .map((move) => `Q.O. ${move.playerName} (${move.amount} crediti)`),
    ];
    const clauses = [
      ...pickClauses.flatMap((clause) => {
        const subjectMoved = movedPickIds.has(clause.pickId);
        const subjectNote = `${subjectMoved ? "scelta ceduta" : "scelta"} ${clause.pickTitle}`;
        const subjectOwner = pickMoves.find((move) => move.id === clause.pickId)?.toTeamCode ?? clause.pickOwnerTeamCode;
        const counterpartOwner = pickMoves.find((move) => move.id === clause.counterpartyPickId)?.toTeamCode ?? clause.counterpartyTeamCode;
        if (subjectOwner === teamCode) {
          return [`Clausola inserita sulla ${subjectNote}: ${pickClauseAgreementLabel({ ...clause, counterpartyPostTradeOwnerTeamCode: counterpartOwner }, teams)}`];
        }
        if (counterpartOwner === teamCode && clause.counterpartyTitle) {
          return [clause.clause === "swap"
            ? `Controparte dello swap: ${clause.counterpartyTitle}, collegata alla ${subjectNote} (${teamName(subjectOwner, teams)})`
            : `Protezione top ${clause.clause.replace("protected_top_", "")} sulla ${subjectNote} (${teamName(subjectOwner, teams)}); contropartita: ${clause.counterpartyTitle}`];
        }
        return [];
      }),
    ];
    const removedClauses = existingClauseChanges.flatMap((change) => {
      const agreement = existingClauseAgreements.find((item) => item.agreementId === change.agreementId);
      if (!agreement || (agreement.subjectOwnerTeamCode !== teamCode && agreement.counterpartyOwnerTeamCode !== teamCode)) return [];
      return [agreement.label];
    });

    if (lines.length) lines.push("", "");
    lines.push(teamName(teamCode, teams).toUpperCase());
    const appendCategory = (title: string, items: string[]) => {
      lines.push("", `${title}:`, "", ...(items.length ? items.map((item) => `- ${item}`) : ["—"]));
    };
    appendCategory("Cede", outgoing);
    appendCategory("Riceve", incoming);
    const teamCuts = cuts.filter((cut) => cut.teamCode === teamCode);
    const teamMovements = [
      ...promotions.filter((move) => move.teamCode === teamCode),
      ...playerMoves.filter((move) => move.toTeamCode === teamCode && move.sourceSlot !== move.destinationSlot),
    ].map((move) => `${move.name}: ${slotLabel(move.sourceSlot)} → ${slotLabel(move.destinationSlot)}`);
    const teamStretches = [
      ...stretches.filter((stretch) => stretch.teamCode === teamCode)
        .map((stretch) => describeStretch(stretch.name, stretch.years, stretch.residualCost)),
      ...teamCuts.flatMap((cut) => cut.stretchYears ? [describeStretch(cut.name, cut.stretchYears, cut.stretchResidualCost ?? cut.cost)] : []),
    ];
    if (teamCuts.length) appendCategory("Tagli contestuali", teamCuts.map((cut) => cut.name));
    if (teamMovements.length) appendCategory("Spostamenti contestuali", teamMovements);
    if (teamStretches.length) appendCategory("Stretch contestuali", teamStretches);
    if (clauses.length) appendCategory("Clausole inserite", clauses);
    if (removedClauses.length) appendCategory("Clausole rimosse", removedClauses);
  });
  return lines.join("\n");
}

export function pickTitle(pick: Pick<TradePickMove, "year" | "round"> & { originOrOverall: string | number }) {
  return `${pick.year} · ${pick.round} · ${pick.originOrOverall}`;
}

export function pickClauseAgreementLabel(agreement: RecapClause, teams: RecapTeam[]) {
  if (agreement.clause === "none") return "";
  const counterpartyOwner = agreement.counterpartyPostTradeOwnerTeamCode ?? agreement.counterpartyTeamCode;
  const counterparty = agreement.counterpartyTitle && counterpartyOwner
    ? `${agreement.counterpartyTitle} (${teamName(counterpartyOwner, teams)})`
    : null;
  if (agreement.clause === "swap") return `Diritto di swap con ${counterparty ?? "—"}`;
  const protectedThrough = agreement.clause.replace("protected_top_", "");
  return counterparty
    ? `Protetta top ${protectedThrough}; contropartita: ${counterparty}`
    : `Protetta top ${protectedThrough}`;
}
