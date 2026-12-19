import { PageHeader, PageStack } from "../../../components/admin-shell/page-layout.tsx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  DashboardPanelHost,
  type CollectionScope,
} from "../../../components/DashboardPanelHost.tsx";
import { BlueprintSectionView } from "../../../components/admin-shell/blueprint-section-view.tsx";
import { can, getAdminSession } from "../../../lib/session.ts";
import {
  ROUTE_CAPABILITY,
  routeIdFromSegment,
  blueprintRouteFromSegment,
} from "../../../lib/routes.ts";
import { DASHBOARD_NAV } from "../../../../src/dashboard/navigation.ts";
import { PropertyEditorialPanel } from "../../../components/property/PropertyEditorialPanel.tsx";
import { UsersAccessPanel } from "../../../components/users/UsersAccessPanel.tsx";
import { AuditLogPanel } from "../../../components/audit-sync/AuditLogPanel.tsx";
import { DataSyncPanel } from "../../../components/audit-sync/DataSyncPanel.tsx";
import { InstagramFeedPanel } from "../../../components/social-feed/InstagramFeedPanel.tsx";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Admin section" };

export default async function SectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;

  // Highlights delivers via the amenities panel with [Property, Outlet, Location, Other] scope
  if (section === "highlights") {
    const session = await getAdminSession();
    if (!session) notFound();

    if (!can(session, ROUTE_CAPABILITY["highlights"] ?? "edit")) {
      return (
        <div role="alert" className="rounded-md border border-border p-4">
          <h2 className="text-lg font-semibold">Insufficient role</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your Access session does not include the admin role required for Highlights.
            No content was loaded.
          </p>
        </div>
      );
    }

    const highlightsScope: CollectionScope = {
      slug: "highlights",
      label: "Highlights",
      filterCategories: ["Property", "Outlet", "Location", "Other"],
    };

    return (
      <PageStack>
        <PageHeader title="Highlights" description="Location-level feature highlights, grounds attractions, and signature estate amenities." />
        <DashboardPanelHost route="amenities" collectionScope={highlightsScope} />
      </PageStack>
    );
  }

  // Delivered amenities route represents "The Benefits" scoped to [Rooms]
  if (section === "amenities") {
    const session = await getAdminSession();
    if (!session) notFound();

    if (!can(session, ROUTE_CAPABILITY["amenities"] ?? "edit")) {
      return (
        <div role="alert" className="rounded-md border border-border p-4">
          <h2 className="text-lg font-semibold">Insufficient role</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your Access session does not include the admin role required for Amenities.
            No content was loaded.
          </p>
        </div>
      );
    }

    const benefitsScope: CollectionScope = {
      slug: "amenities",
      label: "The Benefits",
      filterCategories: ["Rooms"],
    };

    return (
      <PageStack>
        <PageHeader title="The Benefits" description="Room and property amenities, category groupings, and D1 icon registry links." />
        <DashboardPanelHost route="amenities" collectionScope={benefitsScope} />
      </PageStack>
    );
  }

  const route = routeIdFromSegment(section);
  const blueprintPage = !route ? blueprintRouteFromSegment(section) : null;
  if (!route && !blueprintPage) notFound();

  const session = await getAdminSession();
  if (!session) notFound();

  if (route) {
    const item = DASHBOARD_NAV.find((entry) => entry.id === route);
    if (!item) notFound();

    return (
      <PageStack>
        <PageHeader title={route === "settings" ? "Engine Options" : route === "analytics" ? "Performance Insights" : item.label} description={route === "settings" ? "Configure booking engine features, application settings, and property defaults." : item.description} />
        {can(session, ROUTE_CAPABILITY[route]) ? (
          <DashboardPanelHost route={route} />
        ) : (
          <div role="alert" className="rounded-md border border-border p-4">
            <h2 className="text-lg font-semibold">Insufficient role</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Your Access session does not include the admin role required for this section.
              No content was loaded.
            </p>
          </div>
        )}
      </PageStack>
    );
  }

  if (blueprintPage) {
    const requiredCapability = ROUTE_CAPABILITY[blueprintPage.slug] ?? "read";
    if (!can(session, requiredCapability)) {
      return (
        <div role="alert" className="rounded-md border border-border p-4">
          <h2 className="text-lg font-semibold">Insufficient role</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Your Access session does not include the role required for this blueprint section.
            No content was loaded.
          </p>
        </div>
      );
    }

    if (blueprintPage.slug === "locations" || blueprintPage.slug === "buildings") {
      return <PropertyEditorialPanel entity={blueprintPage.slug} />;
    }
    // COW-163 delivers the real Users & Access console; the Worker remains the
    // authorization boundary and this gate only hides controls.
    if (blueprintPage.slug === "users-access") {
      return <UsersAccessPanel canManage={can(session, "settings")} />;
    }
    // COW-166 delivers the read-only Audit Log and Mews reference Data Sync consoles.
    if (blueprintPage.slug === "audit-log") {
      return <AuditLogPanel />;
    }
    if (blueprintPage.slug === "data-sync") {
      return <DataSyncPanel canTriggerProp={can(session, "settings")} />;
    }

    // COW-160 delivers the curated Instagram feed editor. Slug/shortcode
    // uniqueness, media identity, sanitization and publication are enforced at
    // the Worker; this panel only renders controls and scoped input state.
    if (blueprintPage.slug === "social-feed") {
      return <InstagramFeedPanel />;
    }

    return <BlueprintSectionView page={blueprintPage} />;
  }

  notFound();
}
