import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/session.ts";
import { SystemAccessPanel } from "../../../components/users/SystemAccessPanel.tsx";

export const dynamic = "force-dynamic";
export default async function SystemAccessPage() {
  const session = await getAdminSession();
  if (!session || session.systemRole !== "system_admin") redirect("/");
  return <section className="flex flex-col gap-6">
    <header><h1 className="text-2xl font-semibold">Internal Access</h1><p className="text-sm text-muted-foreground">REVREBEL personnel and tenant-scoped support access.</p></header>
    <SystemAccessPanel currentEmail={session.email} />
  </section>;
}
