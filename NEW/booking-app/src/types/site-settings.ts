/** Typed property-scoped site settings for the Booking Engine shell. */

export const SITE_SETTINGS_KIND = "site_settings";
export const SITE_SETTINGS_SLUG = "site-settings";

export type BookingLayoutMode = "card" | "photo";
export type MultiRoomLayout = "list" | "fitted";

export interface SiteSettings {
  productionLayout: BookingLayoutMode;
  demoLayout: BookingLayoutMode;
  enableDemoEngine: boolean;
  enableEventDatesQuickSelection: boolean;
  enableFeatureSection: boolean;
  multiRoomLayout: MultiRoomLayout;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = Object.freeze({
  productionLayout: "card",
  demoLayout: "card",
  enableDemoEngine: false,
  enableEventDatesQuickSelection: false,
  enableFeatureSection: false,
  multiRoomLayout: "list",
});

function isLayoutMode(value: unknown): value is BookingLayoutMode {
  return value === "card" || value === "photo";
}

function isMultiRoomLayout(value: unknown): value is MultiRoomLayout {
  return value === "list" || value === "fitted";
}

/** Validates a stored site-settings payload; incomplete data returns null. */
export function parseSiteSettings(value: unknown): SiteSettings | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    !isLayoutMode(record.productionLayout) ||
    !isLayoutMode(record.demoLayout) ||
    typeof record.enableDemoEngine !== "boolean" ||
    typeof record.enableEventDatesQuickSelection !== "boolean" ||
    typeof record.enableFeatureSection !== "boolean"
  ) {
    return null;
  }
  const multiRoomLayout = record.multiRoomLayout ?? "list";
  if (!isMultiRoomLayout(multiRoomLayout)) return null;
  return {
    productionLayout: record.productionLayout,
    demoLayout: record.demoLayout,
    enableDemoEngine: record.enableDemoEngine,
    enableEventDatesQuickSelection: record.enableEventDatesQuickSelection,
    enableFeatureSection: record.enableFeatureSection,
    multiRoomLayout,
  };
}
