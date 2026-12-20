import { adminOperationError } from "@/lib/admin-operation-error";
import { PostAuctionContractForm } from "@/app/admin/operation-forms";
import { getAdminOperationContext } from "@/lib/admin-operation-data";
import { operationWindows } from "@/lib/league-moments";
import { loadPostAuctionContractDrafts } from "@/lib/post-auction-contract-store";
import { contractDraftSnapshot } from "@/lib/contract-draft-version";
import { loadEditableLeagueState } from "@/lib/league-state";

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string }> }) {
  const query = await searchParams;
  const context = await getAdminOperationContext();
  const contractAssignmentOpen = operationWindows.contractAssignment(context.leagueMoment);
  const [state, contractDrafts] = await Promise.all([
    loadEditableLeagueState(),
    contractAssignmentOpen ? loadPostAuctionContractDrafts(context.seasonName) : [],
  ]);
  const versions = Object.fromEntries(context.teams.map(({ code }) => [
    code, contractDraftSnapshot(context.seasonName, code, state, contractDrafts).version,
  ]));
  return <section className="section page-top admin-dashboard">
    {query.updated !== undefined && <p className="notice success">Bozza privata salvata: {query.updated} contratti.</p>}
    {query.error && <p className="notice error">{adminOperationError(query.error, "Operazione non riuscita")}</p>}
    {contractAssignmentOpen
      ? <PostAuctionContractForm {...context} contractDrafts={contractDrafts} versions={versions} />
      : <p className="notice"><strong>Pannello assegnazione contratti chiuso.</strong> È disponibile dal Termine asta fino alla consegna dei contratti.</p>}
  </section>;
}
