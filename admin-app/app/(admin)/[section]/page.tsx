import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  DashboardPanelHost,
  type CollectionScope,
} from "../../../components/DashboardPanelHost.tsx";
import { BlueprintSectionView } from "../../../components/admin-shell/blueprint-section-view.tsx";
import { LocationPolicyPanel } from "../../../components/policies/LocationPolicyPanel.tsx";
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
      <section className="flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold">Highlights</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Location-level feature highlights, grounds attractions, and signature estate amenities.
          </p>
        </div>
        <DashboardPanelHost route="amenities" collectionScope={highlightsScope} />
      </section>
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
      <section className="flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold">The Benefits</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Room and property amenities, category groupings, and D1 icon registry links.
          </p>
        </div>
        <DashboardPanelHost route="amenities" collectionScope={benefitsScope} />
      </section>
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
      <section className="flex flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold">{item.label}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
        </div>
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
      </section>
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

    // Locations keeps its editorial panel (COW-150) and additionally owns
    // property-level policy assignments (COW-157).
    if (blueprintPage.slug === "locations") {
      return (
        <div className="flex flex-col gap-6">
          <PropertyEditorialPanel entity="locations" />
          <LocationPolicyPanel />
        </div>
      );
    }
    if (blueprintPage.slug === "buildings") {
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
