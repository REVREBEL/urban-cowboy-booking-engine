import { redirect } from "next/navigation";
import { getAdminSession } from "../../../lib/session.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../components/ui/card.tsx";

export const dynamic = "force-dynamic";
export default async function SystemAdminPage() {
  const session = await getAdminSession();
  if (!session || session.systemRole !== "system_admin") redirect("/");
  return <section className="flex flex-col gap-6">
    <header><h1 className="text-2xl font-semibold">System Administration</h1><p className="text-sm text-muted-foreground">REVREBEL platform administration, independent of tenant administration.</p></header>
    <div className="grid gap-4 md:grid-cols-2">
      <Card><CardHeader><CardTitle>Internal Access</CardTitle><CardDescription>Manage REVREBEL system administrators and tenant-scoped support assignments.</CardDescription></CardHeader><CardContent><a className="text-sm underline" href="/system-access">Manage internal access</a></CardContent></Card>
      <Card><CardHeader><CardTitle>System Configuration</CardTitle><CardDescription>Edit platform default and tenant theme tokens, previews, revisions and publication.</CardDescription></CardHeader><CardContent><a className="text-sm underline" href="/system-configuration">Manage themes</a></CardContent></Card>
      <Card><CardHeader><CardTitle>System Roles</CardTitle><CardDescription>System Administrator and REVREBEL Support are platform roles, not tenant roles.</CardDescription></CardHeader><CardContent><p className="text-sm text-muted-foreground">Role definitions are managed centrally.</p></CardContent></Card>
    </div>
  </section>;
}
