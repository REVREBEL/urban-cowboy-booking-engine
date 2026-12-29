/**
 * Typed contract for `sys_app_settings` definitions.
 *
 * Legacy values mirror the v10 system seeds; new definitions are registered by migrations.
 * They are the single source of truth for the admin Worker resolver and the
 * Engine Options UI. No tenant or property row is implied by a definition:
 * overrides are sparse and only created when an administrator saves one.
 */

export type EngineOptionValueType = "boolean" | "string";
export type EngineOptionValue = boolean | string;

export interface EngineOptionDefinition {
  readonly settingKey: string;
  readonly groupName: string;
  readonly portalName: string;
  readonly description: string;
  readonly valueType: EngineOptionValueType;
  readonly defaultValue: EngineOptionValue;
  readonly isGlobal: boolean;
}

export const CONFIGURABLE_RATE_CARDS_KEY = "booking.configurable_rate_cards";
export const ENABLE_FEATURE_SECTION_KEY = "booking.enable_feature_section";
export const AUTO_PUBLISH_EVENTS_KEY = "events.auto_publish";
export const LAYOUT_OPTIONS = ["card", "photo"] as const;
export type LayoutOption = (typeof LAYOUT_OPTIONS)[number];

/** Tenant-global and property-capable engine settings. */
export const ENGINE_OPTION_DEFINITIONS: readonly EngineOptionDefinition[] = Object.freeze([
  {
    settingKey: "amenities_features.new_icon_global_default",
    groupName: "Icons",
    portalName: "New uploads are global",
    description: "Default scope for newly uploaded SVG icons in Amenities & Features.",
    valueType: "boolean",
    defaultValue: true,
    isGlobal: true,
  },
  {
    settingKey: CONFIGURABLE_RATE_CARDS_KEY,
    groupName: "Rates",
    portalName: "Configurable Rate Cards",
    description: "Enable configurable rate cards, rate-card assignment and their presentation surfaces.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: true,
  },
  {
    settingKey: "booking.member_rates",
    groupName: "Rates",
    portalName: "Member Rates",
    description: "Enable member rate products for the selected location.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: false,
  },
  {
    settingKey: "booking.rate_geo_targeting",
    groupName: "Rates",
    portalName: "Rate Geo Targeting",
    description: "Enable geographic targeting for rate products at the selected location.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: false,
  },
  {
    settingKey: ENABLE_FEATURE_SECTION_KEY,
    groupName: "Booking Engine",
    portalName: "Enable Feature Section",
    description: "Enables or disables the three feature highlight cards at the bottom of the date selection page.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: true,
  },
  {
    settingKey: "booking.production_layout",
    groupName: "Booking Engine",
    portalName: "Production Layout",
    description: "Select Card Layout or Photo Layout for the production booking engine.",
    valueType: "string",
    defaultValue: "card",
    isGlobal: true,
  },
  {
    settingKey: "booking.demo_layout",
    groupName: "Booking Engine",
    portalName: "Demo Layout",
    description: "Select Card Layout or Photo Layout for the demo booking engine.",
    valueType: "string",
    defaultValue: "card",
    isGlobal: true,
  },
  {
    settingKey: "booking.enable_demo_engine",
    groupName: "Booking Engine",
    portalName: "Enable Demo Engine",
    description: "Enable the demo booking engine for the selected location.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: false,
  },
  {
    settingKey: "booking.enable_event_dates_quick_selection",
    groupName: "Booking Engine",
    portalName: "Enable Event Dates Quick Selection",
    description: "Enable quick event-date selection for the selected location.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: false,
  },
  {
    settingKey: AUTO_PUBLISH_EVENTS_KEY,
    groupName: "Events",
    portalName: "Auto Publish Events",
    description: "Choose whether newly synchronized events are published automatically or saved as drafts.",
    valueType: "boolean",
    defaultValue: false,
    isGlobal: true,
  },
]);

export const ENGINE_OPTION_KEYS: ReadonlySet<string> = new Set(
  ENGINE_OPTION_DEFINITIONS.map((definition) => definition.settingKey),
);

const DEFINITION_BY_KEY = new Map(
  ENGINE_OPTION_DEFINITIONS.map((definition) => [definition.settingKey, definition]),
);

export function getEngineOptionDefinition(settingKey: string): EngineOptionDefinition | null {
  return DEFINITION_BY_KEY.get(settingKey) ?? null;
}

/** Boolean JSON is true/false, never the integers 0/1; layouts are card/photo. */
export function isValidEngineOptionValue(
  definition: EngineOptionDefinition,
  value: unknown,
): value is EngineOptionValue {
  if (definition.valueType === "boolean") return typeof value === "boolean";
  return typeof value === "string" && (LAYOUT_OPTIONS as readonly string[]).includes(value);
}

/** Lets the admin panel tell sidebar/landing flag consumers to refresh after a save. */
export const ENGINE_OPTIONS_CHANGE_EVENT = "engine-options-changed";

export function notifyEngineOptionsChanged(): void {
  // Shared by browser-only panels and the Worker, so avoid DOM-only globals.
  const scope = globalThis as any;
  if (scope.window && scope.Event) {
    scope.window.dispatchEvent(new scope.Event(ENGINE_OPTIONS_CHANGE_EVENT));
  }
}

const LOCATION_SUFFIX = ".locations.";

/**
 * Compatibility key for a property override on the deployed D1 schema, whose
 * `app_settings_locations` table stores assignments only (no value column).
 * The parent `app_settings` row keeps the same-tenant, non-global scope.
 */
export function locationOverrideKey(settingKey: string, locationId: string): string {
  return `${settingKey}${LOCATION_SUFFIX}${locationId}`;
}

export function parseLocationOverrideKey(
  settingKey: string,
): { settingKey: string; locationId: string } | null {
  const index = settingKey.lastIndexOf(LOCATION_SUFFIX);
  if (index <= 0) return null;
  const locationId = settingKey.slice(index + LOCATION_SUFFIX.length);
  return locationId ? { settingKey: settingKey.slice(0, index), locationId } : null;
}
