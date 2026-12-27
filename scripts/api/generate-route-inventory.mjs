#!/usr/bin/env node
// Generate the canonical, machine-readable API route inventory.
//
//   node scripts/api/generate-route-inventory.mjs          # write docs/api/route-inventory.json
//   node scripts/api/generate-route-inventory.mjs --check  # fail if the file is stale
//
// The route/method/source facts are extracted mechanically from the Worker
// routing table (scripts/api/lib/route-extractor.mjs). Only the *interpretation*
// (auth tier, storage, environment availability, flagged gaps) is curated here,
// and every curated exception carries a reason. CI runs --check so a new route
// cannot be merged without regenerating the contract.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractRoutes, readSources, HTTP_METHODS, WORKER_SOURCE, PROXY_SOURCE } from "./lib/route-extractor.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT = resolve(root, "docs/api/route-inventory.json");
const check = process.argv.includes("--check");

const { workerSource, proxySource } = readSources();
const { entries, proxy } = extractRoutes(workerSource, proxySource);

/** Prefix rules for the interpretation layer. Most specific prefix wins. */
const PREFIX_RULES = [
  ["/api/admin/system-", { group: "system-administration", auth: "cloudflare-access + system_admin role", storage: "D1 (directory, audit_logs)", scope: "platform (no tenant scope)" }],
  ["/api/admin/recovery/", { group: "booking-recovery", auth: "cloudflare-access (admin)", storage: "D1 (recovery state)", scope: "tenant + location" }],
  ["/api/admin/users", { group: "users-access", auth: "cloudflare-access (admin)", storage: "D1 (directory, grants)", scope: "tenant + location grants" }],
  ["/api/admin/audit-logs", { group: "audit-sync", auth: "cloudflare-access (admin)", storage: "D1 (audit_logs)", scope: "tenant" }],
  ["/api/admin/data-sync/cdn-images", { group: "audit-sync", auth: "cloudflare-access (admin)", storage: "D1 (media_assets, media_versions, media_aliases, media_revisions, audit_logs) + configured CDN inventory API", scope: "tenant + location" }],
  ["/api/admin/data-sync", { group: "audit-sync", auth: "cloudflare-access (admin)", storage: "D1 + Mews reference sync", scope: "tenant" }],
  ["/api/admin/icons", { group: "icons-svg", auth: "cloudflare-access (admin)", storage: "D1 (icons, amenities_features) + asset registry", scope: "tenant + location overrides" }],
  ["/api/admin/media", { group: "media", auth: "cloudflare-access (admin)", storage: "D1 (media_assets, versions) + Squarespace asset URL", scope: "tenant + location" }],
  ["/api/admin/themes", { group: "themes-typography", auth: "cloudflare-access (admin)", storage: "D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS", scope: "tenant" }],
  ["/api/admin/rooms", { group: "rooms", auth: "cloudflare-access (admin)", storage: "D1 (room_types, galleries, hotspots)", scope: "tenant + location" }],
  ["/api/admin/room-", { group: "rooms", auth: "cloudflare-access (admin)", storage: "D1 (room_types, lookups)", scope: "tenant + location" }],
  ["/api/admin/rate-cards", { group: "rates-rate-cards", auth: "cloudflare-access (admin)", storage: "D1 (rates, rate_cards) + ASSETS artwork", scope: "tenant + location" }],
  ["/api/admin/rates", { group: "rates-rate-cards", auth: "cloudflare-access (admin)", storage: "D1 (rates, ref_geo_rules)", scope: "tenant + location" }],
  ["/api/admin/polic", { group: "policies", auth: "cloudflare-access (admin)", storage: "D1 (policies, assignments, ref_geo_rules)", scope: "tenant + location" }],
  ["/api/admin/app-copy", { group: "wordsmith", auth: "cloudflare-access (admin/viewer)", storage: "D1 (sys_app_copy, sys_app_copy_groups, app_copy, app_copy_locations)", scope: "tenant + property override" }],
  ["/api/admin/app-settings", { group: "engine-options", auth: "cloudflare-access (admin)", storage: "D1 (app_settings registry)", scope: "tenant" }],
  ["/api/admin/engine-options", { group: "engine-options", auth: "cloudflare-access (admin)", storage: "D1 (app_settings)", scope: "tenant" }],
  ["/api/admin/instagram-posts", { group: "social-feed", auth: "cloudflare-access (admin)", storage: "D1 (instagram_posts)", scope: "tenant + location" }],
  ["/api/admin/outlet", { group: "outlets-events", auth: "cloudflare-access (admin)", storage: "D1 (outlets, outlet_types, activities)", scope: "tenant + location" }],
  ["/api/event-images/", { group: "outlets-events", auth: "public (guest) for published events; Cloudflare Access admin for drafts", storage: "Cloudflare R2 + D1 events", scope: "published event or authorized tenant + location" }],
  ["/api/admin/events", { group: "outlets-events", auth: "cloudflare-access (admin)", storage: "D1 (events)", scope: "tenant + location" }],
  ["/api/admin/activities", { group: "outlets-events", auth: "cloudflare-access (admin)", storage: "D1 (activities, activity locations)", scope: "tenant + location" }],
  ["/api/admin/property-", { group: "property-scope", auth: "cloudflare-access (admin)", storage: "D1 (locations, buildings, property editor)", scope: "tenant + location" }],
  ["/api/admin/references", { group: "property-scope", auth: "cloudflare-access (admin)", storage: "D1 reference lookups", scope: "tenant + authorized properties" }],
  ["/api/admin/site-settings", { group: "property-settings", auth: "cloudflare-access (admin)", storage: "D1 (site_settings content revisions)", scope: "tenant + location" }],
  ["/api/admin/amenities", { group: "amenities", auth: "cloudflare-access (admin)", storage: "D1 (amenities_features, editorial overlays)", scope: "tenant + location" }],
  ["/api/admin/", { group: "admin", auth: "cloudflare-access (admin)", storage: "D1", scope: "tenant + location" }],
  ["/api/content/editor/", { group: "content-editor", auth: "cloudflare-access (editor/admin)", storage: "D1 (content_items, content_revisions, editorial_entity_links)", scope: "tenant + location" }],
  ["/api/content/snapshots", { group: "published-snapshots", auth: "cloudflare-access (admin) / public current snapshot read", storage: "D1 published snapshots", scope: "tenant + location" }],
  ["/api/content/events/occurrences", { group: "outlets-events", auth: "cloudflare-access (viewer, portfolio)", storage: "D1 events", scope: "tenant + location" }],
  ["/api/content/events/preview", { group: "outlets-events", auth: "cloudflare-access (admin, portfolio)", storage: "D1 events (read-only preview)", scope: "tenant + location" }],
  ["/api/content/events/venues", { group: "outlets-events", auth: "cloudflare-access (admin, portfolio)", storage: "D1 buildings + outlets", scope: "tenant" }],
  ["/api/content/events", { group: "outlets-events", auth: "cloudflare-access (viewer)", storage: "D1 events", scope: "tenant + location" }],
  ["/api/content/offers", { group: "guest-content", auth: "cloudflare-access (viewer)", storage: "D1 rates read model", scope: "tenant + location" }],
  ["/api/content/upgrades", { group: "guest-content", auth: "cloudflare-access (viewer)", storage: "D1 upgrades read model", scope: "tenant + location" }],
  ["/api/content/parity", { group: "published-snapshots", auth: "cloudflare-access (admin, portfolio)", storage: "D1 parity reports", scope: "tenant" }],
  ["/api/content/", { group: "guest-content", auth: "public (guest)", storage: "canonical D1 read model", scope: "tenant + location" }],
  ["/api/themes", { group: "custom-themes", auth: "cloudflare-access (admin/sys-admin)", storage: "D1 (custom themes, revisions) + generated CSS asset", scope: "tenant / platform" }],
  ["/api/mews/calendar", { group: "mews-proxy", auth: "public (guest); studio referer blocked", storage: "Mews API proxy + KV CALENDAR_CACHE snapshots", scope: "Mews enterprise/hotel ids from env" }],
  ["/api/mews/", { group: "mews-proxy", auth: "public (guest); studio referer blocked", storage: "Mews API proxy (server-side credentials)", scope: "Mews enterprise/hotel ids from env" }],
  ["/api/d1/", { group: "d1-preview", auth: "cloudflare-access (viewer) / local-preview marker", storage: "D1 read model", scope: "tenant + location" }],
  ["/api/analytics/", { group: "analytics", auth: "cloudflare-access (admin)", storage: "D1 reporting read model", scope: "tenant" }],
  ["/api/icons/", { group: "icons-svg", auth: "public (guest)", storage: "D1 icon registry (SVG bytes)", scope: "tenant + location override" }],
  ["/api/engine-options", { group: "engine-options", auth: "public flags / cloudflare-access admin", storage: "D1 (app_settings)", scope: "tenant" }],
  ["/api/theme.css", { group: "custom-themes", auth: "public (hostname-resolved)", storage: "generated CSS asset", scope: "trusted request hostname" }],
  ["/api/studio/", { group: "studio", auth: "public (studio config only)", storage: "D1 location binding and site_settings", scope: "tenant + property" }],
  ["/api/recovery", { group: "booking-recovery", auth: "cloudflare-access (admin)", storage: "D1 read model", scope: "tenant + location" }],
  ["/assets/", { group: "static-assets", auth: "public (guest)", storage: "ASSETS binding / rate-card artwork", scope: "none" }],
];

function interpretation(path) {
  const rule = PREFIX_RULES.find(([prefix]) => path.startsWith(prefix));
  return rule ? rule[1] : { group: "other", auth: "public (guest)", storage: "D1", scope: "tenant" };
}

/**
 * Curated exceptions: gaps, non-obvious availability, and the SVG upload/check
 * pair called out by COW-211. `reason` is required so a reviewer can audit it.
 */
const EXCEPTIONS = {
  "/api/admin/data-sync/cdn-images": {
    status: "implemented",
    availability: { production: true, localPreview: "conditional", adminPortal: true },
    notes: "COW-212 manual CDN image reconciliation. Resolves the tenant's images.storage_provider dynamically and calls the configured provider's inventory API (Squarespace Products v2, Cloudinary Admin Resources, or R2 MEDIA_BUCKET). Requires admin tier and property authorization; missing/unsupported providers or credentials fail explicitly. Local preview depends on seeded local D1 and configured provider credentials.",
    reason: "worker/index.ts; worker/cdn-image-sync.ts",
  },
  "/api/admin/media/upload": {
    status: "implemented",
    availability: { production: true, localPreview: "conditional", adminPortal: true },
    notes: "COW-186 Squarespace image upload. Registered before the media item route so 'upload' is never read as a media id. Local preview depends on seeded local D1 and the Squarespace upload credentials; missing credentials must produce an explicit error, never a fabricated success.",
    reason: "worker/index.ts:475-480; worker/media-upload.ts",
  },
  "/api/admin/icons/check": {
    status: "implemented",
    availability: { production: true, localPreview: "conditional", adminPortal: true },
    notes: "Duplicate/preview check for an SVG icon (iconDuplicatePreview). Returns a read-only duplicate preview; it does NOT persist an icon. The check and the upload/create are separate operations.",
    reason: "worker/index.ts:391-394; worker/icon-registry.ts",
  },
  "/api/admin/icons": {
    status: "implemented",
    availability: { production: true, localPreview: "conditional", adminPortal: true },
    notes: "GET lists icons; POST creates an icon (createIcon). The 'check' route above must be called first for duplicate preview.",
    reason: "worker/index.ts:400-404; worker/icon-registry.ts",
  },
  "/api/admin/icons/{iconId}/svg": {
    status: "implemented",
    availability: { production: true, localPreview: "conditional", adminPortal: true },
    notes: "PUT replaces the SVG bytes for an existing icon (replaceIconSvg). No 'upload' alias exists on this path; clients must use /api/admin/media/upload for Squarespace asset intake.",
    reason: "worker/index.ts:370-374; worker/icon-registry.ts",
  },
  "/api/icons/{iconId}.svg": {
    status: "implemented",
    availability: { production: true, localPreview: true, adminPortal: true },
    notes: "Public SVG bytes. GET and HEAD only; admin proxy enforces GET/HEAD via method_not_allowed. The proxy allowlist has an explicit UUID-shaped regex for this path.",
    reason: "worker/index.ts:364-369; admin-app/lib/api-proxy.ts:61,108",
  },
};

function environment(entry) {
  const isAdmin = entry.path.startsWith("/api/admin/") || entry.path.startsWith("/api/themes");
  return {
    production: true,
    localPreview: isAdmin ? "conditional" : true,
    adminPortal: entry.adminProxy,
  };
}

const routes = entries.map((entry) => {
  const info = interpretation(entry.path);
  const exception = EXCEPTIONS[entry.path] ?? {};
  const mutations = entry.methods.filter((m) => ["POST", "PUT", "PATCH", "DELETE"].includes(m));
  return {
    path: entry.path,
    methods: entry.methods,
    group: info.group,
    auth: info.auth,
    scope: info.scope,
    storage: info.storage,
    writes: mutations,
    source: entry.source,
    sources: entry.sources,
    methodGuard: entry.methodGuard,
    adminProxy: entry.adminProxy,
    availability: exception.availability ?? environment(entry),
    status: exception.status ?? "implemented",
    notes: exception.notes ?? null,
    ...(exception.reason ? { annotationReason: exception.reason } : {}),
  };
});

// The system-admin nested router is described by a curated overlay rather than
// extracted. Pin its content so any change to its dispatch table fails
// verification until the overlay is reviewed and regenerated.
const nestedRouterSource = readFileSync(resolve(root, "worker/system-admin.ts"), "utf8");
const nestedRouterSha256 = createHash("sha256").update(nestedRouterSource).digest("hex");

const inventory = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  contractVersion: "1.0.0",
  generator: "scripts/api/generate-route-inventory.mjs",
  canonicalSpec: "docs/api/openapi.yaml",
  description: "Canonical route inventory for the Urban Cowboy booking Worker. Generated from the Worker routing table; do not hand-edit.",
  sources: [WORKER_SOURCE, PROXY_SOURCE, "worker/system-admin.ts", "worker/audit-sync.ts"],
  nestedRouter: { source: "worker/system-admin.ts", sha256: nestedRouterSha256, note: "Curated NESTED_ROUTERS overlay in scripts/api/lib/route-extractor.mjs. Any change to this file must be reviewed against the overlay and the contract regenerated." },
  environments: {
    production: "Deployed Cloudflare Worker (wrangler.toml / cloudflare.config.ts), backed by production D1 and server-side Mews/Squarespace credentials. Guest editorial reads are D1-only; the Worker has no Webflow runtime client or credential.",
    localPreview: "Local Cloudflare Vite Worker on 127.0.0.1:8787 (scripts/dev-worker.mjs). Gated by LOCAL_DEV_PREVIEW=1, a loopback host and the x-local-preview marker header; reads seeded local D1. 'conditional' means the route exists but a required binding (DB, upload credential, or seed data) may be absent.",
    adminPortal: "admin-app same-origin server-side proxy at /api/[...path]. Requires an admin session and a Cloudflare Access assertion; allowlisted prefixes only.",
  },
  authTiers: [
    "cloudflare-access (admin/editor/system admin) - cf-access-jwt-assertion forwarded server-side by admin-app",
    "public (guest) - no credential; scoped by tenant/location derived from env and query parameters",
    "local-preview marker - loopback only, LOCAL_DEV_PREVIEW binding + x-local-preview header, never production credentials",
  ],
  errorShape: { error: "string error code", "optional detail": "see docs/api/README.md#errors" },
  counts: {
    paths: routes.length,
    operations: routes.reduce((sum, r) => sum + r.methods.length, 0),
    writes: routes.reduce((sum, r) => sum + r.writes.length, 0),
    adminProxyReachable: routes.filter((r) => r.adminProxy).length,
    flagged: routes.filter((r) => r.status !== "implemented").length,
  },
  httpMethods: HTTP_METHODS,
  proxyAllowlist: { prefixes: proxy.prefixes, exactPaths: [...proxy.exact], publicIconRegex: proxy.hasIconPattern },
  routes,
};

const serialized = JSON.stringify(inventory, null, 2) + "\n";

if (check) {
  let current = "";
  try { current = readFileSync(OUTPUT, "utf8"); } catch { current = ""; }
  if (current !== serialized) {
    console.error("Route inventory is stale. Run: node scripts/api/generate-route-inventory.mjs");
    process.exit(1);
  }
  console.log(`Route inventory is current (${inventory.counts.paths} paths, ${inventory.counts.operations} operations).`);
  process.exit(0);
}

writeFileSync(OUTPUT, serialized);
console.log(`Wrote ${OUTPUT} (${inventory.counts.paths} paths, ${inventory.counts.operations} operations).`);
