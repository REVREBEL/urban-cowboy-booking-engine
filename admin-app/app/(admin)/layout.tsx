import { redirect } from "next/navigation";
import { AdminShell } from "../../components/admin-shell/admin-shell.tsx";
import { can, getAdminSession, publicSession } from "../../lib/session.ts";

export const dynamic = "force-dynamic";

/**
 * Every route in this group is protected by a verified Access session. UI
 * hiding is not authorization: capability checks are repeated at the API
 * boundary in W1.4. Booking Studio enablement is unrelated to this guard.
 */
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await getAdminSession();
  if (!session) redirect("/login?next=%2F");
  const viewer = publicSession(session);

  const isPortfolio = session.authorizedProperties === "all";
  const authorizedPropertyId = isPortfolio
    ? "all"
    : (session.authorizedProperties[0] ?? null);
  const isSwitchingDelivered = isPortfolio;

  return (
    <AdminShell
      userEmail={viewer?.email}
      isAdmin={can(session, "settings")}
      isSwitchingDelivered={isSwitchingDelivered}
      authorizedPropertyId={authorizedPropertyId}
    >
      {children}
    </AdminShell>
  );
}

