import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/session.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../components/ui/card.tsx";

export const dynamic = "force-dynamic";
export default async function SystemAccessPage() {
  const session = await getAdminSession();
  if (!session || session.systemRole !== "system_admin") redirect("/");
  return <section className="flex flex-col gap-6">
    <header><h1 className="text-2xl font-semibold">Internal Access</h1><p className="text-sm text-muted-foreground">REVREBEL personnel and tenant-scoped support access.</p></header>
    <Card><CardHeader><CardTitle>Access model</CardTitle><CardDescription>Internal identities are separate from tenant user accounts.</CardDescription></CardHeader><CardContent className="space-y-2 text-sm"><p><strong>System Administrator:</strong> unrestricted platform access across tenants.</p><p><strong>REVREBEL Support:</strong> access only to assigned tenants, with explicit permission grants.</p><p className="text-muted-foreground">Provisioning and permission editing require the protected system-access management API, which is the next implementation layer.</p></CardContent></Card>
  </section>;
}
