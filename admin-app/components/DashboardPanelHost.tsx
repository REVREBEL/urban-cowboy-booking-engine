"use client";

import { useMemo } from "react";
import {
  DASHBOARD_NAV,
  type DashboardRouteId,
} from "../../src/dashboard/navigation.ts";
import { EventsCalendarPanel } from "../../src/dashboard/EventsCalendarPanel.tsx";
import { AdminAmenityCreateForm } from "./AdminAmenityCreateForm.tsx";
import { RoomAmenitiesPanel } from "../../src/dashboard/RoomAmenitiesPanel.tsx";
import { RoomHotspotsPanel } from "../../src/dashboard/RoomHotspotsPanel.tsx";
import { RoomPhotosPanel } from "../../src/dashboard/RoomPhotosPanel.tsx";
import { SiteSettingsPanel } from "../../src/dashboard/SiteSettingsPanel.tsx";
import { AppSettingsRegistryPanel } from "../../src/dashboard/AppSettingsRegistryPanel.tsx";
import { EngineOptionsPanel } from "../../src/dashboard/EngineOptionsPanel.tsx";
import { IconRegistryPanel } from "../../src/dashboard/IconRegistryPanel.tsx";
import { WordsmithPanel } from "../../src/dashboard/WordsmithPanel.tsx";
import { MediaLibraryPanel } from "./media/MediaLibraryPanel.tsx";
import { ThemesAndTypographyPanel } from "./themes/ThemesAndTypographyPanel.tsx";
import { RoomsEditorPanel } from "./rooms/RoomsEditorPanel.tsx";
import { PoliciesPanel } from "./policies/PoliciesPanel.tsx";
import { RateTargetingPanel } from "./policies/RateTargetingPanel.tsx";
import { EventsAdminPanel } from "./outlets-events/OutletsEventsInsightsPanels.tsx";
import { BookingRecoveryAdminPanel } from "./recovery/BookingRecoveryAdminPanel.tsx";
import { AnalyticsPanel } from "../../src/dashboard/AnalyticsPanel.tsx";
import { AdminResourcePanel } from "./AdminResourcePanel.tsx";
import { RESOURCE_SECTIONS } from "../lib/resource-fields.ts";
import { createAdminDashboardApi } from "../lib/dashboard-api.ts";
import { scopeAmenityApi, type CollectionScope } from "../lib/amenity-collection.ts";
import { useAdminProperty } from "../lib/property-context.tsx";
import { Sparkles, Building } from "lucide-react";

type HostApi = ReturnType<typeof createAdminDashboardApi>;
type PanelComponent = (props: {
  api: HostApi;
  collectionScope?: CollectionScope;
}) => React.JSX.Element;

export type { CollectionScope } from "../lib/amenity-collection.ts";

/** Reuse the delivered panels verbatim; only the API origin and scope are adapted. */
const REUSED_PANELS: Partial<Record<DashboardRouteId, PanelComponent>> = {
  rooms: ({ api }) => <RoomsEditorPanel api={api} />,
  hotspots: RoomHotspotsPanel,
  amenities: props => <RoomAmenitiesPanel {...props} CreateForm={AdminAmenityCreateForm} />,
  icons: IconRegistryPanel,
  media: MediaLibraryPanel,
  wordsmith: WordsmithPanel,
  themes: ({ api }) => <ThemesAndTypographyPanel api={api} />,
  rates: ({ api }) => (
    <div className="space-y-6">
      <AdminResourcePanel api={api} section="rates" />
      <RateTargetingPanel api={api} />
    </div>
  ),
  policies: ({ api }) => (
    <div className="space-y-6">
      <PoliciesPanel api={api} />
      <AdminResourcePanel api={api} section="policies" />
    </div>
  ),
  events: ({ api }) => (
    <div className="space-y-6">
      <EventsCalendarPanel api={api} />
      <EventsAdminPanel api={api} />
      <AdminResourcePanel api={api} section="events" />
    </div>
  ),
  recovery: ({ api }) => (
    <div className="space-y-6">
      <BookingRecoveryAdminPanel api={api} />
      <AdminResourcePanel api={api} section="recovery" />
    </div>
  ),
  analytics: ({ api }) => <AnalyticsPanel api={api} />,
  settings: ({ api }) => (
    <div className="space-y-6">
      <EngineOptionsPanel api={api} />
      <AppSettingsRegistryPanel api={api} />
      <SiteSettingsPanel api={api} />
    </div>
  ),
};

export function DashboardPanelHost({
  route,
  collectionScope,
}: {
  route: DashboardRouteId;
  collectionScope?: CollectionScope;
}) {
  const { currentProperty, tenantId } = useAdminProperty();
  const rawApi = useMemo(
    () =>
      createAdminDashboardApi({
        locationId: currentProperty.isPortfolio ? undefined : currentProperty.id,
      }),
    [currentProperty.id, currentProperty.isPortfolio],
  );

  const api = useMemo(
    () => (collectionScope ? scopeAmenityApi(rawApi, collectionScope) : rawApi),
    [rawApi, collectionScope],
  );

  const Panel = REUSED_PANELS[route];
  // Read-only panels and resource sections with verified server filtering are delivered for selected properties.
  const scopedRead = ["rooms", "media", "wordsmith", "rates", "add-ons", "upgrades", "recovery", "events", "analytics"].includes(route);
  if (!currentProperty.id || (!currentProperty.isPortfolio && !scopedRead)) {
    return <section role="status">This workflow is unavailable in the selected property scope. Portfolio access is required until property-specific ownership is supported.</section>;
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Property or Collection Scope Indicator Banner */}
      {(collectionScope || !currentProperty.isPortfolio) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3.5 py-2 text-xs">
          {collectionScope ? (
            <div className="flex items-center gap-2 text-foreground">
              <Sparkles className="h-4 w-4 text-primary shrink-0" />
              <span className="font-semibold">{collectionScope.label} Collection:</span>
              <span className="text-muted-foreground">
                Blueprint Category Scope: [{collectionScope.filterCategories.join(", ")}]
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-foreground">
              <Building className="h-4 w-4 text-primary shrink-0" />
              <span className="font-semibold">Scoped to:</span>
              <span className="text-muted-foreground">{currentProperty.name}</span>
            </div>
          )}

          {!currentProperty.isPortfolio && collectionScope && (
            <span className="rounded bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
              Property: {currentProperty.shortName}
            </span>
          )}
        </div>
      )}

      {Panel ? (
        <Panel key={tenantId + ":" + currentProperty.id} api={api} collectionScope={collectionScope} />
      ) : RESOURCE_SECTIONS[route] ? (
        <AdminResourcePanel key={tenantId + ":" + currentProperty.id} api={api} section={route} />
      ) : (
        <section className="flex flex-col gap-2 rounded-md border border-border p-4">
          <h2 className="text-lg font-semibold">
            {DASHBOARD_NAV.find((entry) => entry.id === route)?.label ?? route}
          </h2>
          <p className="text-sm text-muted-foreground">
            {DASHBOARD_NAV.find((entry) => entry.id === route)?.description ??
              "Admin section"}
            . This section is in the W1.1 parity matrix as a remaining port (W1.6);
            navigation and route protection are already active.
          </p>
        </section>
      )}
    </div>
  );
}
