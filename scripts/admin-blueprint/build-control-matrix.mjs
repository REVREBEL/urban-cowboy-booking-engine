#!/usr/bin/env node
/**
 * Build the COW-141 control matrix from the sanitized v2.9 registry.
 *
 * The registry (docs/admin-blueprint/v2.9/registry.json) is the sanitized
 * data-mapping contract from the owner-supplied Admin Master Blueprint v2.9.
 * This script only joins it to the repository route map in `pageMap` below; it
 * never invents columns, tables or permissions.
 *
 *   node scripts/admin-blueprint/build-control-matrix.mjs
 *
 * Output: docs/admin-blueprint/v2.9/reports/<stamp>/ (control-matrix.json +
 * control-matrix.md) with `reports/current` switched atomically.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publishReportSet } from "./lib/d1-capture.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const version = "v2.9";
const dir = join(root, "docs", "admin-blueprint", version);
const registry = JSON.parse(readFileSync(join(dir, "registry.json"), "utf8"));

/** Repository surface per blueprint page. `route` is an admin-app path. */
const pageMap = {
  Themes: { route: null, surface: "none", classification: "backend-only", issue: "COW-156" },
  Locations: { route: null, surface: "guest read API only", classification: "backend-only", issue: "COW-150" },
  Buildings: { route: null, surface: "guest read API only", classification: "backend-only", issue: "COW-150" },
  Highlights: { route: "/amenities", surface: "RoomAmenitiesPanel (catalog slice)", classification: "editable", issue: "COW-151" },
  Rooms: { route: "/rooms", surface: "RoomPhotosPanel (gallery slice)", classification: "editable", issue: "COW-152" },
  Hotspots: { route: "/hotspots", surface: "RoomHotspotsPanel", classification: "editable", issue: "COW-153" },
  Amenities: { route: "/amenities", surface: "RoomAmenitiesPanel", classification: "editable", issue: "COW-153" },
  Rates: { route: "/rates", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-155" },
  Targeting: { route: null, surface: "rate_geo_targets + app_settings flags", classification: "backend-only", issue: "COW-157" },
  Policies: { route: "/policies", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-157" },
  Upgrades: { route: "/upgrades", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-158" },
  "Add-ons": { route: "/add-ons", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-158" },
  "Booking Recovery": { route: "/recovery", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-164" },
  Outlets: { route: null, surface: "outlets + outlet_types tables", classification: "backend-only", issue: "COW-161" },
  "Menu Builder": { route: null, surface: "no schema", classification: "backend-only", issue: "COW-162" },
  Wordsmith: { route: null, surface: "app_copy tables, no UI", classification: "inherited", issue: "COW-159" },
  "Design + Layout": { route: null, surface: "landing page, no UI", classification: "inherited", issue: "COW-156" },
  Messaging: { route: null, surface: "email_captures, guest_email_deliveries", classification: "backend-only", issue: "COW-164" },
  Media: { route: "/media", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-147" },
  "Icon Library": { route: "/icons", surface: "IconRegistryPanel", classification: "editable", issue: "COW-148" },
  "Social Feed": { route: null, surface: "instagram_posts absent from deployed D1", classification: "backend-only", issue: "COW-160" },
  Events: { route: "/events", surface: "EventsCalendarPanel", classification: "editable", issue: "COW-161" },
  "Local Insights": { route: null, surface: "no UI", classification: "backend-only", issue: "COW-161" },
  "Performance Insights": { route: "/analytics", surface: "AdminResourcePanel (read-only)", classification: "read-only", issue: "COW-165" },
  "Guest Behavior": { route: null, surface: "analytics_events, no UI", classification: "backend-only", issue: "COW-165" },
  "Users & Access": { route: null, surface: "users table empty, no UI", classification: "backend-only", issue: "COW-163" },
  "Engine Options": { route: "/settings", surface: "AppSettingsRegistryPanel + SiteSettingsPanel", classification: "editable", issue: "COW-146" },
  "Audit Log": { route: null, surface: "audit_logs written, never read by UI", classification: "system", issue: "COW-166" },
  "Data Sync": { route: null, surface: "mews_reference_sync + CLI scripts", classification: "backend-only", issue: "COW-166" },
  "Rate Cards": { route: null, surface: "rate_card_configuration, schema change required", classification: "backend-only", issue: "COW-155" },
};

const classificationOf = {
  editable: "Editable — a server-authorized editor writes this page's records.",
  "read-only": "Read-only — the page renders Worker data; no write path exists.",
  inherited: "Inherited — values resolve from system/tenant/property scope, not from a page-local row.",
  system: "System — owned by the platform (definitions, audit, seeds); never tenant-editable.",
  "backend-only": "Backend-only — no admin UI; records are changed by API, CLI or migration.",
};

const permissionCounts = (tables) => {
  const counts = {};
  for (const table of tables) {
    for (const field of registry.tables[table]?.fields ?? []) {
      const key = field.permission ?? "unknown";
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
};

const pages = Object.entries(registry.pages).map(([name, page]) => {
  const map = pageMap[name];
  if (!map) throw new Error(`No repository mapping for blueprint page ${name}`);
  const tables = page.tables.filter((table) => registry.tables[table]);
  return {
    name,
    label: page.label,
    navigation: page.navigation,
    registryStatus: page.status,
    tables,
    fieldCount: tables.reduce((total, table) => total + (registry.tables[table]?.fields?.length ?? 0), 0),
    permissionCounts: permissionCounts(tables),
    repoRoute: map.route,
    repoSurface: map.surface,
    classification: map.classification,
    classificationMeaning: classificationOf[map.classification],
    unresolved: page.unresolved,
    issue: map.issue,
  };
});

const rollup = pages.reduce((acc, page) => {
  acc[page.classification] = (acc[page.classification] ?? 0) + 1;
  return acc;
}, {});

const matrix = {
  schema: "cow.admin-blueprint.control-matrix.v1",
  generatedBy: "scripts/admin-blueprint/build-control-matrix.mjs",
  blueprintVersion: version,
  registrySource: "docs/admin-blueprint/v2.9/registry.json",
  classificationDefinitions: classificationOf,
  rollup,
  pages,
};

const lines = [
  "# COW-141 — Control classification matrix (blueprint v2.9)",
  "",
  "Generated by `scripts/admin-blueprint/build-control-matrix.mjs`; do not edit by hand.",
  "",
  `Pages: **${pages.length}**. Classification rollup: ` +
    Object.entries(rollup)
      .map(([key, value]) => `${key} ${value}`)
      .join(" · ") +
    ".",
  "",
  "| Page | Navigation | Repo route | Surface today | Class | Fields |",
  "| --- | --- | --- | --- | --- | ---: |",
  ...pages.map(
    (page) =>
      `| ${page.name} | ${page.navigation} | ${page.repoRoute ?? "—"} | ${page.repoSurface} | ${page.classification} | ${page.fieldCount} |`,
  ),
  "",
  "## Class definitions",
  "",
  ...Object.entries(classificationOf).map(([key, value]) => `- **${key}** — ${value}`),
  "",
  "## Unresolved controls carried from the registry",
  "",
  ...pages
    .filter((page) => page.unresolved.length > 0)
    .map((page) => `- **${page.name}** — ${page.unresolved.join(" ")}`),
  "",
];

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
publishReportSet(
  dir,
  "control-matrix",
  {
    "control-matrix.json": JSON.stringify(matrix, null, 2) + "\n",
    "control-matrix.md": lines.join("\n"),
  },
  stamp,
);

console.log(`control matrix: ${pages.length} pages, rollup ${JSON.stringify(rollup)}`);