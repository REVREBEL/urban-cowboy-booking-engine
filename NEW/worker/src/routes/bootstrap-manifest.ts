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
