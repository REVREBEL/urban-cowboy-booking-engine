/** Explicit list of routes implemented in the migrated Worker (Slice 01). */
export const MIGRATED_BOOTSTRAP_ROUTES = [
  { method: "GET", path: "/api/theme.css", openapiPath: "/api/theme.css" },
  { method: "GET", path: "/api/icons/:id.svg", openapiPath: "/api/icons/{iconId}.svg" },
  { method: "GET", path: "/api/engine-options/flags", openapiPath: "/api/engine-options/flags" },
  { method: "GET", path: "/api/content/site-settings", openapiPath: "/api/content/site-settings" },
  { method: "GET", path: "/api/content/locations", openapiPath: "/api/content/locations" },
  { method: "GET", path: "/api/studio/config", openapiPath: "/api/studio/config" },
  { method: "GET", path: "/api/mews/hotel", openapiPath: "/api/mews/hotel" },
] as const;

/** Explicit list of routes implemented in Slice 02 (Arrival & Dates). */
export const MIGRATED_ARRIVAL_ROUTES = [
  { method: "POST", path: "/api/mews/calendar", openapiPath: "/api/mews/calendar" },
  { method: "GET", path: "/api/content/app-copy", openapiPath: "/api/content/app-copy" },
  { method: "POST", path: "/api/mews/voucher", openapiPath: "/api/mews/voucher" },
] as const;

/** Explicit list of routes implemented in Slice 03 (Room Selection). */
export const MIGRATED_ROOMS_ROUTES = [
  { method: "POST", path: "/api/mews/availability", openapiPath: "/api/mews/availability" },
  { method: "GET", path: "/api/content/buildings", openapiPath: "/api/content/buildings" },
  { method: "GET", path: "/api/content/room-type-reviews", openapiPath: "/api/content/room-type-reviews" },
] as const;

/** Explicit list of routes implemented in Slice 04 (Rate Selection). */
export const MIGRATED_RATES_ROUTES = [
  { method: "GET", path: "/api/content/policy-language", openapiPath: "/api/content/policy-language" },
  { method: "GET", path: "/api/content/rate-cards", openapiPath: "/api/content/rate-cards" },
] as const;

/** Explicit list of routes implemented in Slice 05 (Extras & Upgrades). */
export const MIGRATED_EXTRAS_ROUTES = [
  { method: "GET", path: "/api/content/add-ons", openapiPath: "/api/content/add-ons" },
] as const;

/** Combined manifest of every route implemented in the migrated Worker. */
export const MIGRATED_ROUTES = [
  ...MIGRATED_BOOTSTRAP_ROUTES,
  ...MIGRATED_ARRIVAL_ROUTES,
  ...MIGRATED_ROOMS_ROUTES,
  ...MIGRATED_RATES_ROUTES,
  ...MIGRATED_EXTRAS_ROUTES,
] as const;
