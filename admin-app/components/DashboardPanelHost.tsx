"use client";

import { useMemo } from "react";
import {
  DASHBOARD_NAV,
  type DashboardRouteId,
} from "../../src/dashboard/navigation.ts";
import { EventsCalendarPanel } from "../../src/dashboard/EventsCalendarPanel.tsx";
import { RoomAmenitiesPanel } from "../../src/dashboard/RoomAmenitiesPanel.tsx";
import { RoomHotspotsPanel } from "../../src/dashboard/RoomHotspotsPanel.tsx";
import { RoomPhotosPanel } from "../../src/dashboard/RoomPhotosPanel.tsx";
import { SiteSettingsPanel } from "../../src/dashboard/SiteSettingsPanel.tsx";
import { AppSettingsRegistryPanel } from "../../src/dashboard/AppSettingsRegistryPanel.tsx";
import { IconRegistryPanel } from "../../src/dashboard/IconRegistryPanel.tsx";
import { AdminResourcePanel } from "./AdminResourcePanel.tsx";
import { RESOURCE_SECTIONS } from "../lib/resource-fields.ts";
import { createAdminDashboardApi } from "../lib/dashboard-api.ts";
import { useAdminProperty } from "../lib/property-context.tsx";
import { Sparkles, Building } from "lucide-react";

type HostApi = ReturnType<typeof createAdminDashboardApi>;
type PanelComponent = (props: {
  api: HostApi;
  collectionScope?: CollectionScope;
}) => React.JSX.Element;

export interface CollectionScope {
  readonly slug: string;
  readonly label: string;
  readonly filterCategories: readonly string[];
}

/** Reuse the delivered panels verbatim; only the API origin and scope are adapted. */
const REUSED_PANELS: Partial<Record<DashboardRouteId, PanelComponent>> = {
  rooms: RoomPhotosPanel,
  hotspots: RoomHotspotsPanel,
  amenities: RoomAmenitiesPanel,
  icons: IconRegistryPanel,
  events: EventsCalendarPanel,
  settings: ({ api }) => (
    <div className="space-y-6">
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
  const { currentProperty } = useAdminProperty();
  const rawApi = useMemo(() => createAdminDashboardApi(), []);

  // Adapt API with collection scope and property scope
  const api = useMemo<HostApi>(() => {
    if (!collectionScope) return rawApi;

    const allowedCategories = collectionScope.filterCategories.map((c) =>
      c.trim().toLowerCase(),
    );

    return {
      ...rawApi,
      async getAdminAmenities<T>() {
        const items = await rawApi.getAdminAmenities<T>();
        // Strict category filtering: fail closed if category metadata is missing or unclassified
        return items.filter((item: unknown) => {
          const record = item as Record<string, unknown>;
          const category =
            record.category ||
            record.categoryId ||
            record.categoryCode ||
            record.category_id ||
            record.code;
          if (typeof category !== "string" || !category.trim()) return false;
          return allowedCategories.includes(category.trim().toLowerCase());
        });
      },
      async post<R>(path: string, body: unknown): Promise<R> {
        let payload = body;
        // Enforce permitted category on feature creation within collection scope without silent conversion
        if (
          path.startsWith("/api/admin/amenities-features") &&
          payload &&
          typeof payload === "object" &&
          !Array.isArray(payload)
        ) {
          const record = payload as Record<string, unknown>;
          const rawCat =
            typeof record.categoryId === "string"
              ? record.categoryId.trim().toLowerCase()
              : "";
          if (!rawCat || !allowedCategories.includes(rawCat)) {
            throw new Error(
              `Invalid category "${record.categoryId}". Permitted categories for ${collectionScope.label}: [${collectionScope.filterCategories.join(", ")}]`,
            );
          }
          payload = { ...record, categoryId: rawCat };
        }
        return rawApi.post<R>(path, payload);
      },
    };
  }, [rawApi, collectionScope]);

  const Panel = REUSED_PANELS[route];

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
        <Panel api={api} collectionScope={collectionScope} />
      ) : RESOURCE_SECTIONS[route] ? (
        <AdminResourcePanel api={api} section={route} />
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
