import { adminOperationError } from "@/lib/admin-operation-error";
import { SlotMoveForm } from "@/app/admin/operation-forms";
import { getAdminOperationContext } from "@/lib/admin-operation-data";

export default async function SlotPage({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string }> }) {
  const query = await searchParams;
  const context = await getAdminOperationContext();
  return <section className="section page-top admin-dashboard slot-management-page">
    {query.updated && <p className="notice success">Spostamento registrato: {query.updated}</p>}
    {query.error && <p className="notice error">{adminOperationError(query.error, "Operazione non riuscita")}</p>}
    <SlotMoveForm {...context} />
  </section>;
}
