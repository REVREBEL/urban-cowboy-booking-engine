import {
  DASHBOARD_NAV,
  isDashboardRoute,
  type DashboardRouteId,
} from "../../src/dashboard/navigation.ts";
import type { AdminCapability } from "./auth.ts";
import {
  getBlueprintPageBySlug,
  type BlueprintPage,
  type BlueprintSlug,
} from "./blueprint-nav.ts";

/** App Router paths mirror the delivered dashboard route ids or blueprint slugs at the root. */
export function routePath(id: DashboardRouteId | BlueprintSlug | string): string {
  return `/${id}`;
}

export function routeIdFromSegment(segment: string): DashboardRouteId | null {
  return isDashboardRoute(segment) ? segment : null;
}

export function blueprintRouteFromSegment(segment: string): BlueprintPage | null {
  return getBlueprintPageBySlug(segment) ?? null;
}

/**
 * Read routes stay viewer-accessible. Sections whose panels perform content
 * mutations require the admin role in the app as well as at the Worker API.
 */
export const ROUTE_CAPABILITY: Readonly<Record<DashboardRouteId, AdminCapability>> &
  Readonly<Record<string, AdminCapability>> = {
  rooms: "edit",
  hotspots: "edit",
  amenities: "edit",
  icons: "edit",
  media: "read",
  rates: "read",
  policies: "read",
  events: "read",
  "add-ons": "read",
  upgrades: "read",
  recovery: "recovery",
  analytics: "read",
  settings: "settings",
  // Additional blueprint route capabilities
  locations: "read",
  buildings: "read",
  highlights: "edit",
  outlets: "read",
  "menu-builder": "read",
  "local-insights": "read",
  targeting: "read",
  wordsmith: "read",
  "social-feed": "read",
  messaging: "read",
  "design-layout": "read",
  "rate-cards": "read",
  themes: "read",
  "guest-behavior": "read",
  "users-access": "settings",
  "data-sync": "settings",
  "audit-log": "settings",
};

export const ADMIN_ROUTE_IDS: readonly DashboardRouteId[] = DASHBOARD_NAV.map((item) => item.id);

export function getRouteCapability(route: string): AdminCapability {
  return ROUTE_CAPABILITY[route] ?? "read";
}

