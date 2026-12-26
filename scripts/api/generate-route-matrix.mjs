#!/usr/bin/env node
// Generate docs/api/route-matrix.md from the canonical inventory so every
// discovered route/method is accounted for and cannot silently drift.
//
//   node scripts/api/generate-route-matrix.mjs [--check]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const INVENTORY = resolve(root, "docs/api/route-inventory.json");
const OUTPUT = resolve(root, "docs/api/route-matrix.md");
const check = process.argv.includes("--check");

const inventory = JSON.parse(readFileSync(INVENTORY, "utf8"));

function availability(route) {
  const a = route.availability;
  const mark = (value) => value === true ? "yes" : value === false ? "no" : value;
  return `${mark(a.production)} / ${mark(a.localPreview)} / ${mark(a.adminPortal)}`;
}

function escape(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
}

const groups = new Map();
for (const route of inventory.routes) {
  if (!groups.has(route.group)) groups.set(route.group, []);
  groups.get(route.group).push(route);
}

const lines = [];
lines.push("# API route matrix");
lines.push("");
lines.push("> GENERATED FILE — do not edit by hand. Regenerate with `node scripts/api/generate-route-matrix.mjs`.");
lines.push("> Source of truth: `docs/api/route-inventory.json`, extracted from `worker/index.ts`, `worker/system-admin.ts`, `worker/audit-sync.ts` and `admin-app/lib/api-proxy.ts`.");
lines.push("");
lines.push("Canonical contract: [`openapi.yaml`](./openapi.yaml) · machine-readable inventory: [`route-inventory.json`](./route-inventory.json) · runtime evidence: [`route-evidence.md`](./route-evidence.md) · usage: [`README.md`](./README.md) · interactive reference: [`reference.html`](./reference.html).");
lines.push("");
lines.push(`**${inventory.counts.paths} paths / ${inventory.counts.operations} operations / ${inventory.counts.writes} write operations.**`);
lines.push("");
lines.push("## Environments");
lines.push("");
lines.push("| Column | Meaning |");
lines.push("| --- | --- |");
lines.push("| **Prod** | Deployed Cloudflare Worker (`wrangler.toml`, `cloudflare.config.ts`) backed by production D1 and server-side Mews/Squarespace credentials; guest editorial reads are D1-only. |");
lines.push("| **Local** | Local Cloudflare Vite Worker on `127.0.0.1:8787` (`scripts/dev-worker.mjs`), reached through the admin local-preview proxy. `conditional` = the route is registered but a required binding (`DB`, upload credential or seeded data) may be absent; the handler must then return an explicit error. |");
lines.push("| **Admin** | `admin-app/app/api/[...path]/route.ts` same-origin proxy allows the path (requires admin session + Cloudflare Access assertion). |");
lines.push("");
lines.push("Unsupported combinations are called out explicitly: `/api/mews/*` is **not** reachable through the admin proxy (not in `ALLOWED_PREFIXES`); the local preview never forwards an Access assertion, cookies or authorization headers and its upstream origin is a constant loopback address; administrative writes are not exposed on public guest origins. Unmatched `/api/*` paths and unsupported methods fail explicitly with `404 not_found` (or `405 method_not_allowed` where a handler owns the guard) before the ASSETS/SPA fallback; the per-operation runtime evidence is in [`route-evidence.md`](./route-evidence.md).");
lines.push("");
lines.push("**Availability key:** `yes` = implemented and available; `conditional` = registered but depends on a local binding; `no` = not exposed in that environment.");
lines.push("");
lines.push("## SVG upload / check routes (COW-211 acceptance)");
lines.push("");
lines.push("The SVG upload episode exposed missing local handlers and fabricated mock success responses. These routes are accounted for explicitly; a missing implementation is flagged, never documented as functional.");
lines.push("");
lines.push("| Path | Methods | Role | Prod / Local / Admin | Source |");
lines.push("| --- | --- | --- | --- | --- |");
for (const path of [
  "/api/admin/media/upload",
  "/api/admin/icons/check",
  "/api/admin/icons",
  "/api/admin/icons/{iconId}/svg",
  "/api/icons/{iconId}.svg",
]) {
  const route = inventory.routes.find((r) => r.path === path);
  if (!route) throw new Error(`SVG route missing from inventory: ${path}`);
  const role = path === "/api/admin/media/upload" ? "Squarespace image intake (real storage operation)"
    : path === "/api/admin/icons/check" ? "Read-only duplicate/preview check — no mutation"
    : path === "/api/admin/icons" ? "List / create icon"
    : path === "/api/admin/icons/{iconId}/svg" ? "Replace existing SVG bytes"
    : "Public SVG bytes (GET/HEAD only)";
  lines.push(`| \`${route.path}\` | ${route.methods.join(", ")} | ${role} | ${availability(route)} | \`${route.source}\` |`);
}
lines.push("");
lines.push("Notes on the flagged combinations:");
lines.push("");
for (const path of ["/api/admin/media/upload", "/api/admin/icons/check", "/api/admin/icons", "/api/admin/icons/{iconId}/svg", "/api/icons/{iconId}.svg"]) {
  const route = inventory.routes.find((r) => r.path === path);
  lines.push(`- \`${path}\` — ${route.notes} _(source: \`${route.annotationReason ?? route.source}\`)_`);
}
lines.push("");
lines.push("The SVG upload/check pair is a **two-step flow**, not an upload route: `POST /api/admin/icons/check` (`{name, slug, category, svgContent}` → `{matches, hash, normalizedHash, viewBox}`, no persistence), then `POST /api/admin/icons` with `confirmUnique: true` (201) or `PUT /api/admin/icons/{iconId}/svg` with `expectedHash` for an optimistic-concurrency replace. `scripts/import-svg-icons.mjs:53` implements exactly this flow.");
lines.push("");
lines.push("There is **no** `POST /api/admin/icons/upload` route and **no** mock/local-only success handler. `POST /api/admin/icons/check` is a read-only preview, not an upload; `PUT /api/admin/icons/{iconId}/svg` replaces bytes for an existing icon only. If a local handler or credential is missing, the route returns an explicit error (`not_found`, `method_not_allowed`, `503` or a domain error) — never `{ ok: true }` / `{ success: true }` for an unperformed mutation.");
lines.push("");
lines.push("### Explicitly unsupported SVG/environment combinations");
lines.push("");
lines.push("- **SVG via `/api/admin/media/upload` is structurally impossible.** `sniffImageMime()` (`worker/media-upload.ts:91-109`) accepts only JPEG/PNG/WebP; SVG returns `invalid_file_type` (400). SVG intake belongs to the icon-registry JSON routes above, not the Squarespace image upload.");
lines.push("- **Local `/api/admin/media/upload` fails closed.** Without `SQUARESPACE_API_KEY` it returns `503 squarespace_not_configured` (`worker/media-upload.ts:406-413`); without a `squarespace_room_products` mapping it returns `400 room_product_mapping_not_found` (`worker/media-upload.ts:156-159`). Local icon-registry routes are `conditional` on seeded local D1.");
lines.push("- **Remote (staging/production) SVG import bypasses the Worker.** `scripts/import-svg-icons.mjs:33` swaps in `createIconImportApi(createD1Client(...))` from `scripts/lib/icon-import-d1.mjs` — a client-side D1 reimplementation, not these HTTP routes. Its `/check` is computed locally, `PUT /svg` is refused with 409 (line 34), and create performs a real D1 INSERT (line 43) while skipping the Worker's `audit_logs`, slug-batch uniqueness and `refreshAmenitySnapshots` behaviour (`worker/icon-registry.ts:298-314`). Remote replacement is rejected up front (`scripts/import-svg-icons.mjs:35`). This is a **flagged, unsupported environment combination**, not a functional equivalent of the Worker API.");
lines.push("- **Proxy test gap.** `tests/adminProxyAccessIntegration.test.ts` has no icon/SVG/media-upload cases; `tests/adminApiProxy.test.ts:251-266` covers only the public UUID-regex path and its 405. Tracked as a follow-up, not documented as coverage that exists.");
lines.push("");
lines.push("## Full matrix");
lines.push("");
lines.push("Columns: **Methods** (all accepted HTTP methods), **Prod / Local / Admin** availability, **Source** (`file:line` of the routing guard or nested handler), **Writes** (mutation methods), **Storage** (where the operation reads/writes).");
lines.push("");

for (const [group, routes] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
  lines.push(`### ${group} (${routes.length} ${routes.length === 1 ? "path" : "paths"})`);
  lines.push("");
  lines.push("| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  const ordered = [...routes].sort((a, b) => a.path.localeCompare(b.path));
  for (const route of ordered) {
    lines.push([
      `\`${route.path}\``,
      route.methods.join(", "),
      availability(route),
      `\`${route.source}\``,
      route.writes.length ? route.writes.join(", ") : "—",
      escape(route.storage),
    ].join(" | ").replace(/^/, "| ").replace(/$/, " |"));
  }
  lines.push("");
  const flagged = ordered.filter((r) => r.status !== "implemented" || r.notes);
  if (flagged.length) {
    lines.push(`Flagged / annotated: ${flagged.map((r) => `\`${r.path}\``).join(", ")}.`);
    lines.push("");
  }
}

lines.push("## Method dispatch notes");
lines.push("");
const byGuard = new Map();
for (const route of inventory.routes) {
  if (!byGuard.has(route.methodGuard)) byGuard.set(route.methodGuard, []);
  byGuard.get(route.methodGuard).push(route.path);
}
lines.push(`- \`router\` (${(byGuard.get("router") ?? []).length} paths): method guards are explicit in \`worker/index.ts\`.`);
lines.push(`- \`routes-table\` (${(byGuard.get("routes-table") ?? []).length} paths): concrete \`/api/mews/*\` paths expanded from the \`ROUTES\` table in \`worker/index.ts:228\`. Unknown Mews routes return \`{ "error": "not_found" }\` with 404.`);
lines.push(`- \`nested-router\` (${(byGuard.get("nested-router") ?? []).length} paths): \`worker/system-admin.ts\` owns its own path/method table behind \`requireSystemAdmin\`.`);
lines.push(`- \`handler\` (${(byGuard.get("handler") ?? []).length} paths): method enforced inside the handler (\`worker/audit-sync.ts\`), not in the routing layer.`);
lines.push(`- \`mixed\` (${(byGuard.get("mixed") ?? []).length} paths): more than one guard registered the same path; methods are the union.`);
lines.push("");
lines.push("## Admin proxy allowlist");
lines.push("");
lines.push(`Prefixes: ${inventory.proxyAllowlist.prefixes.map((p) => `\`${p}\``).join(", ")}.`);
lines.push(`Exact paths: ${inventory.proxyAllowlist.exactPaths.map((p) => `\`${p}\``).join(", ")}.`);
lines.push(`Public icon UUID regex: ${inventory.proxyAllowlist.publicIconRegex ? "present" : "absent"} (\`admin-app/lib/api-proxy.ts\`).`);
lines.push("");
lines.push("## Error codes");
lines.push("");
lines.push("The full set of error codes returned by the Worker is emitted as `x-error-codes` in [`openapi.yaml`](./openapi.yaml) and is re-extracted from `worker/*.ts` on every regeneration. Common codes are described in [`README.md`](./README.md#errors).");
lines.push("");

const output = lines.join("\n");
if (check) {
  let current = "";
  try { current = readFileSync(OUTPUT, "utf8"); } catch { current = ""; }
  if (current !== output) {
    console.error("Route matrix is stale. Run: node scripts/api/generate-route-matrix.mjs");
    process.exit(1);
  }
  console.log(`Route matrix is current (${inventory.counts.paths} paths).`);
  process.exit(0);
}
writeFileSync(OUTPUT, output);
console.log(`Wrote ${OUTPUT} (${inventory.counts.paths} paths).`);
