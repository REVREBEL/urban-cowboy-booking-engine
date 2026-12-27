import { redirect } from "next/navigation";
import { ImageConfigProvider } from "@/components/global";
import { getAdminImageConfig } from "@admin/lib/image-config.ts";
import { AdminShell } from "../../components/admin-shell/admin-shell.tsx";
import { can, getAdminSession, getAdminPropertyOptions, publicSession } from "../../lib/session.ts";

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

  const properties = await getAdminPropertyOptions(session);
  if (!properties.length) return <main><h1>Property access unavailable</h1><p>No verified property scope is available for this session.</p></main>;
  const authorizedPropertyId = properties.length === 1 ? properties[0].id : null;
  const isSwitchingDelivered = properties.length > 1;

  const imageConfig = await getAdminImageConfig(session);
  return (
    <ImageConfigProvider config={imageConfig}>
      <AdminShell
        userEmail={viewer?.email}
        isAdmin={can(session, "settings")}
        systemRole={session.systemRole ?? null}
        isSwitchingDelivered={isSwitchingDelivered}
        authorizedPropertyId={authorizedPropertyId}
        properties={properties}
        tenantId={session.tenantId}
        initialPropertyId={properties[0].id}
      >
        {children}
      </AdminShell>
    </ImageConfigProvider>
  );
}

