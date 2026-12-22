import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader, PageStack } from "../../../components/admin-shell/page-layout.tsx";
import { CustomThemesPanel } from "../../../components/themes/custom/CustomThemesPanel.tsx";
import { getAdminSession } from "../../../lib/session.ts";
import { themePermission } from "../../../lib/theme-editor.ts";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "System Configuration" };

/**
 * COW-190 (M3) — platform-level theme editor.
 *
 * The Worker is the write boundary: this page only chooses which controls are
 * visible. System admins manage drafts, publication and restoration; system
 * support gets a read-only console; tenant admins have no system configuration.
 */
export default async function SystemConfigurationPage() {
  const session = await getAdminSession();
  if (!session) notFound();

  const permission = themePermission(session);
  if (permission === "none") {
    return (
      <PageStack>
        <PageHeader title="System Configuration" description="Platform-level theme configuration." />
        <div role="alert" className="rounded-md border border-border p-4">
          <h2 className="text-lg font-semibold">Insufficient role</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            System Configuration is limited to REVREBEL system administrators and support staff. No theme data was loaded.
          </p>
        </div>
      </PageStack>
    );
  }

  return (
    <PageStack>
      <PageHeader
        title="System Configuration"
        description="Manage platform default and tenant theme tokens, live previews, revisions and publication."
      />
      <CustomThemesPanel permission={permission} />
    </PageStack>
  );
}
