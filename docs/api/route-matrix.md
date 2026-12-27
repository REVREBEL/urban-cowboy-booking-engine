# API route matrix

> GENERATED FILE — do not edit by hand. Regenerate with `node scripts/api/generate-route-matrix.mjs`.
> Source of truth: `docs/api/route-inventory.json`, extracted from `worker/index.ts`, `worker/system-admin.ts`, `worker/audit-sync.ts` and `admin-app/lib/api-proxy.ts`.

Canonical contract: [`openapi.yaml`](./openapi.yaml) · machine-readable inventory: [`route-inventory.json`](./route-inventory.json) · runtime evidence: [`route-evidence.md`](./route-evidence.md) · usage: [`README.md`](./README.md) · interactive reference: [`reference.html`](./reference.html).

**166 paths / 245 operations / 146 write operations.**

## Environments

| Column | Meaning |
| --- | --- |
| **Prod** | Deployed Cloudflare Worker (`wrangler.toml`, `cloudflare.config.ts`) backed by production D1 and server-side Mews/Squarespace credentials; guest editorial reads are D1-only. |
| **Local** | Local Cloudflare Vite Worker on `127.0.0.1:8787` (`scripts/dev-worker.mjs`), reached through the admin local-preview proxy. `conditional` = the route is registered but a required binding (`DB`, upload credential or seeded data) may be absent; the handler must then return an explicit error. |
| **Admin** | `admin-app/app/api/[...path]/route.ts` same-origin proxy allows the path (requires admin session + Cloudflare Access assertion). |

Unsupported combinations are called out explicitly: `/api/mews/*` is **not** reachable through the admin proxy (not in `ALLOWED_PREFIXES`); the local preview never forwards an Access assertion, cookies or authorization headers and its upstream origin is a constant loopback address; administrative writes are not exposed on public guest origins. Unmatched `/api/*` paths and unsupported methods fail explicitly with `404 not_found` (or `405 method_not_allowed` where a handler owns the guard) before the ASSETS/SPA fallback; the per-operation runtime evidence is in [`route-evidence.md`](./route-evidence.md).

**Availability key:** `yes` = implemented and available; `conditional` = registered but depends on a local binding; `no` = not exposed in that environment.

## SVG upload / check routes (COW-211 acceptance)

The SVG upload episode exposed missing local handlers and fabricated mock success responses. These routes are accounted for explicitly; a missing implementation is flagged, never documented as functional.

| Path | Methods | Role | Prod / Local / Admin | Source |
| --- | --- | --- | --- | --- |
| `/api/admin/media/upload` | POST | Squarespace image intake (real storage operation) | yes / conditional / yes | `worker/index.ts:483` |
| `/api/admin/icons/check` | POST | Read-only duplicate/preview check — no mutation | yes / conditional / yes | `worker/index.ts:397` |
| `/api/admin/icons` | GET, POST | List / create icon | yes / conditional / yes | `worker/index.ts:406` |
| `/api/admin/icons/{iconId}/svg` | PUT | Replace existing SVG bytes | yes / conditional / yes | `worker/index.ts:376` |
| `/api/icons/{iconId}.svg` | GET, HEAD | Public SVG bytes (GET/HEAD only) | yes / yes / yes | `worker/index.ts:370` |

Notes on the flagged combinations:

- `/api/admin/media/upload` — COW-186 Squarespace image upload. Registered before the media item route so 'upload' is never read as a media id. Local preview depends on seeded local D1 and the Squarespace upload credentials; missing credentials must produce an explicit error, never a fabricated success. _(source: `worker/index.ts:475-480; worker/media-upload.ts`)_
- `/api/admin/icons/check` — Duplicate/preview check for an SVG icon (iconDuplicatePreview). Returns a read-only duplicate preview; it does NOT persist an icon. The check and the upload/create are separate operations. _(source: `worker/index.ts:391-394; worker/icon-registry.ts`)_
- `/api/admin/icons` — GET lists icons; POST creates an icon (createIcon). The 'check' route above must be called first for duplicate preview. _(source: `worker/index.ts:400-404; worker/icon-registry.ts`)_
- `/api/admin/icons/{iconId}/svg` — PUT replaces the SVG bytes for an existing icon (replaceIconSvg). No 'upload' alias exists on this path; clients must use /api/admin/media/upload for Squarespace asset intake. _(source: `worker/index.ts:370-374; worker/icon-registry.ts`)_
- `/api/icons/{iconId}.svg` — Public SVG bytes. GET and HEAD only; admin proxy enforces GET/HEAD via method_not_allowed. The proxy allowlist has an explicit UUID-shaped regex for this path. _(source: `worker/index.ts:364-369; admin-app/lib/api-proxy.ts:61,108`)_

The SVG upload/check pair is a **two-step flow**, not an upload route: `POST /api/admin/icons/check` (`{name, slug, category, svgContent}` → `{matches, hash, normalizedHash, viewBox}`, no persistence), then `POST /api/admin/icons` with `confirmUnique: true` (201) or `PUT /api/admin/icons/{iconId}/svg` with `expectedHash` for an optimistic-concurrency replace. `scripts/import-svg-icons.mjs:53` implements exactly this flow.

There is **no** `POST /api/admin/icons/upload` route and **no** mock/local-only success handler. `POST /api/admin/icons/check` is a read-only preview, not an upload; `PUT /api/admin/icons/{iconId}/svg` replaces bytes for an existing icon only. If a local handler or credential is missing, the route returns an explicit error (`not_found`, `method_not_allowed`, `503` or a domain error) — never `{ ok: true }` / `{ success: true }` for an unperformed mutation.

### Explicitly unsupported SVG/environment combinations

- **SVG via `/api/admin/media/upload` is structurally impossible.** `sniffImageMime()` (`worker/media-upload.ts:91-109`) accepts only JPEG/PNG/WebP; SVG returns `invalid_file_type` (400). SVG intake belongs to the icon-registry JSON routes above, not the Squarespace image upload.
- **Local `/api/admin/media/upload` fails closed.** Without `SQUARESPACE_API_KEY` it returns `503 squarespace_not_configured` (`worker/media-upload.ts:406-413`); without a `squarespace_room_products` mapping it returns `400 room_product_mapping_not_found` (`worker/media-upload.ts:156-159`). Local icon-registry routes are `conditional` on seeded local D1.
- **Remote (staging/production) SVG import bypasses the Worker.** `scripts/import-svg-icons.mjs:33` swaps in `createIconImportApi(createD1Client(...))` from `scripts/lib/icon-import-d1.mjs` — a client-side D1 reimplementation, not these HTTP routes. Its `/check` is computed locally, `PUT /svg` is refused with 409 (line 34), and create performs a real D1 INSERT (line 43) while skipping the Worker's `audit_logs`, slug-batch uniqueness and `refreshAmenitySnapshots` behaviour (`worker/icon-registry.ts:298-314`). Remote replacement is rejected up front (`scripts/import-svg-icons.mjs:35`). This is a **flagged, unsupported environment combination**, not a functional equivalent of the Worker API.
- **Proxy test gap.** `tests/adminProxyAccessIntegration.test.ts` has no icon/SVG/media-upload cases; `tests/adminApiProxy.test.ts:251-266` covers only the public UUID-regex path and its 405. Tracked as a follow-up, not documented as coverage that exists.

## Full matrix

Columns: **Methods** (all accepted HTTP methods), **Prod / Local / Admin** availability, **Source** (`file:line` of the routing guard or nested handler), **Writes** (mutation methods), **Storage** (where the operation reads/writes).

### amenities (4 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/amenities` | GET | yes / conditional / yes | `worker/index.ts:777` | — | D1 (amenities_features, editorial overlays) |
| `/api/admin/amenities-features` | GET, POST | yes / conditional / yes | `worker/index.ts:386` | POST | D1 (amenities_features, editorial overlays) |
| `/api/admin/amenities-features/{featureId}/icon` | PATCH | yes / conditional / yes | `worker/index.ts:391` | PATCH | D1 (amenities_features, editorial overlays) |
| `/api/admin/amenities-features/{featureId}/scope` | PATCH | yes / conditional / yes | `worker/index.ts:391` | PATCH | D1 (amenities_features, editorial overlays) |

### analytics (1 path)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/analytics/summary` | GET | yes / yes / yes | `worker/index.ts:1187` | — | D1 reporting read model |

### audit-sync (3 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/audit-logs` | GET | yes / conditional / yes | `worker/audit-sync.ts:844` | — | D1 (audit_logs) |
| `/api/admin/data-sync` | GET | yes / conditional / yes | `worker/index.ts:292` | — | D1 + Mews reference sync |
| `/api/admin/data-sync/mews-references` | POST | yes / conditional / yes | `worker/audit-sync.ts:2004` | POST | D1 + Mews reference sync |

### booking-recovery (14 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/recovery/campaigns` | GET, POST | yes / conditional / yes | `worker/index.ts:1097` | POST | D1 (recovery state) |
| `/api/admin/recovery/campaigns/{campaignId}` | GET, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:1102` | PUT, PATCH, DELETE | D1 (recovery state) |
| `/api/admin/recovery/carts` | GET, POST | yes / conditional / yes | `worker/index.ts:1112` | POST | D1 (recovery state) |
| `/api/admin/recovery/carts/{cartId}` | GET, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:1152` | PUT, PATCH, DELETE | D1 (recovery state) |
| `/api/admin/recovery/carts/{cartId}/reservation-link` | POST, PUT | yes / conditional / yes | `worker/index.ts:1136` | POST, PUT | D1 (recovery state) |
| `/api/admin/recovery/carts/{cartId}/revalidate` | POST | yes / conditional / yes | `worker/index.ts:1144` | POST | D1 (recovery state) |
| `/api/admin/recovery/carts/{cartId}/tokens` | POST | yes / conditional / yes | `worker/index.ts:1128` | POST | D1 (recovery state) |
| `/api/admin/recovery/carts/{cartId}/tokens/{tokenId}` | DELETE | yes / conditional / yes | `worker/index.ts:1117` | DELETE | D1 (recovery state) |
| `/api/admin/recovery/consent` | POST | yes / conditional / yes | `worker/index.ts:1166` | POST | D1 (recovery state) |
| `/api/admin/recovery/contacts` | POST | yes / conditional / yes | `worker/index.ts:1162` | POST | D1 (recovery state) |
| `/api/admin/recovery/deliveries` | GET, POST | yes / conditional / yes | `worker/index.ts:1170` | POST | D1 (recovery state) |
| `/api/admin/recovery/deliveries/{deliveryId}/dispatch` | POST | yes / conditional / yes | `worker/index.ts:1175` | POST | D1 (recovery state) |
| `/api/admin/recovery/redeem` | POST | yes / conditional / yes | `worker/index.ts:1183` | POST | D1 (recovery state) |
| `/api/recovery` | GET | yes / yes / yes | `worker/index.ts:1093` | — | D1 read model |

### content-editor (7 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/content/editor/items` | GET, POST | yes / yes / yes | `worker/index.ts:474` | POST | D1 (content_items, content_revisions, editorial_entity_links) |
| `/api/content/editor/items/{itemId}` | GET, PATCH | yes / yes / yes | `worker/index.ts:467` | PATCH | D1 (content_items, content_revisions, editorial_entity_links) |
| `/api/content/editor/items/{itemId}/archive` | PATCH | yes / yes / yes | `worker/index.ts:456` | PATCH | D1 (content_items, content_revisions, editorial_entity_links) |
| `/api/content/editor/items/{itemId}/discard` | DELETE | yes / yes / yes | `worker/index.ts:450` | DELETE | D1 (content_items, content_revisions, editorial_entity_links) |
| `/api/content/editor/items/{itemId}/metadata` | PATCH | yes / yes / yes | `worker/index.ts:462` | PATCH | D1 (content_items, content_revisions, editorial_entity_links) |
| `/api/content/editor/items/{itemId}/publish` | POST | yes / yes / yes | `worker/index.ts:442` | POST | D1 (content_items, content_revisions, editorial_entity_links) |
| `/api/content/editor/items/{itemId}/rollback` | POST | yes / yes / yes | `worker/index.ts:442` | POST | D1 (content_items, content_revisions, editorial_entity_links) |

### custom-themes (8 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/theme.css` | GET | yes / yes / no | `worker/index.ts:561` | — | generated CSS asset |
| `/api/themes` | GET, POST | yes / conditional / yes | `worker/index.ts:620` | POST | D1 (custom themes, revisions) + generated CSS asset |
| `/api/themes/{id}` | GET, PATCH | yes / conditional / yes | `worker/index.ts:609` | PATCH | D1 (custom themes, revisions) + generated CSS asset |
| `/api/themes/{id}/draft` | PUT, DELETE | yes / conditional / yes | `worker/index.ts:568` | PUT, DELETE | D1 (custom themes, revisions) + generated CSS asset |
| `/api/themes/{id}/publish` | POST | yes / conditional / yes | `worker/index.ts:577` | POST | D1 (custom themes, revisions) + generated CSS asset |
| `/api/themes/{id}/revalidate` | POST | yes / conditional / yes | `worker/index.ts:585` | POST | D1 (custom themes, revisions) + generated CSS asset |
| `/api/themes/{id}/revisions` | GET | yes / conditional / yes | `worker/index.ts:593` | — | D1 (custom themes, revisions) + generated CSS asset |
| `/api/themes/{id}/rollback` | POST | yes / conditional / yes | `worker/index.ts:601` | POST | D1 (custom themes, revisions) + generated CSS asset |

### d1-preview (1 path)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/d1/add-ons` | GET | yes / yes / yes | `worker/index.ts:1081` | — | D1 read model |

### engine-options (4 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/app-settings` | GET, POST | yes / conditional / yes | `worker/index.ts:428` | POST | D1 (app_settings registry) |
| `/api/admin/app-settings/{settingKey}` | PATCH | yes / conditional / yes | `worker/index.ts:423` | PATCH | D1 (app_settings registry) |
| `/api/admin/engine-options` | GET, PATCH | yes / conditional / yes | `worker/index.ts:417` | PATCH | D1 (app_settings) |
| `/api/engine-options/flags` | GET | yes / yes / yes | `worker/index.ts:412` | — | D1 (app_settings) |

### guest-content (12 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/content/add-ons` | GET | yes / yes / yes | `worker/index.ts:350` | — | canonical D1 read model |
| `/api/content/app-copy` | GET | yes / yes / yes | `worker/index.ts:330` | — | canonical D1 read model |
| `/api/content/buildings` | GET | yes / yes / yes | `worker/index.ts:362` | — | canonical D1 read model |
| `/api/content/instagram-posts` | GET | yes / yes / yes | `worker/index.ts:772` | — | canonical D1 read model |
| `/api/content/items` | GET | yes / yes / yes | `worker/index.ts:437` | — | canonical D1 read model |
| `/api/content/locations` | GET | yes / yes / yes | `worker/index.ts:358` | — | canonical D1 read model |
| `/api/content/offers` | GET | yes / yes / yes | `worker/index.ts:1085` | — | D1 rates read model |
| `/api/content/policy-language` | GET | yes / yes / yes | `worker/index.ts:325` | — | canonical D1 read model |
| `/api/content/rate-cards` | GET | yes / yes / yes | `worker/index.ts:346` | — | canonical D1 read model |
| `/api/content/room-type-reviews` | GET | yes / yes / yes | `worker/index.ts:354` | — | canonical D1 read model |
| `/api/content/site-settings` | GET | yes / yes / yes | `worker/index.ts:366` | — | canonical D1 read model |
| `/api/content/upgrades` | GET | yes / yes / yes | `worker/index.ts:1089` | — | D1 upgrades read model |

### icons-svg (6 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/icons` | GET, POST | yes / conditional / yes | `worker/index.ts:406` | POST | D1 (icons, amenities_features) + asset registry |
| `/api/admin/icons/{iconId}/scope` | PATCH | yes / conditional / yes | `worker/index.ts:381` | PATCH | D1 (icons, amenities_features) + asset registry |
| `/api/admin/icons/{iconId}/status` | PATCH | yes / conditional / yes | `worker/index.ts:401` | PATCH | D1 (icons, amenities_features) + asset registry |
| `/api/admin/icons/{iconId}/svg` | PUT | yes / conditional / yes | `worker/index.ts:376` | PUT | D1 (icons, amenities_features) + asset registry |
| `/api/admin/icons/check` | POST | yes / conditional / yes | `worker/index.ts:397` | POST | D1 (icons, amenities_features) + asset registry |
| `/api/icons/{iconId}.svg` | GET, HEAD | yes / yes / yes | `worker/index.ts:370` | — | D1 icon registry (SVG bytes) |

Flagged / annotated: `/api/admin/icons`, `/api/admin/icons/{iconId}/svg`, `/api/admin/icons/check`, `/api/icons/{iconId}.svg`.

### media (7 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/media` | GET, POST | yes / conditional / yes | `worker/index.ts:509` | POST | D1 (media_assets, versions) + Squarespace asset URL |
| `/api/admin/media/{mediaId}` | GET | yes / conditional / yes | `worker/index.ts:501` | — | D1 (media_assets, versions) + Squarespace asset URL |
| `/api/admin/media/{mediaId}/aliases` | POST | yes / conditional / yes | `worker/index.ts:488` | POST | D1 (media_assets, versions) + Squarespace asset URL |
| `/api/admin/media/{mediaId}/placements` | POST | yes / conditional / yes | `worker/index.ts:488` | POST | D1 (media_assets, versions) + Squarespace asset URL |
| `/api/admin/media/{mediaId}/replace` | POST | yes / conditional / yes | `worker/index.ts:488` | POST | D1 (media_assets, versions) + Squarespace asset URL |
| `/api/admin/media/{mediaId}/retire` | POST | yes / conditional / yes | `worker/index.ts:488` | POST | D1 (media_assets, versions) + Squarespace asset URL |
| `/api/admin/media/upload` | POST | yes / conditional / yes | `worker/index.ts:483` | POST | D1 (media_assets, versions) + Squarespace asset URL |

Flagged / annotated: `/api/admin/media/upload`.

### mews-proxy (13 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/mews/availability` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/calendar` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy + KV CALENDAR_CACHE snapshots |
| `/api/mews/content` | GET | yes / yes / no | `worker/index.ts:228` | — | Mews API proxy (server-side credentials) |
| `/api/mews/geo` | GET | yes / yes / no | `worker/index.ts:228` | — | Mews API proxy (server-side credentials) |
| `/api/mews/hotel` | GET, POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/payment-link` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/pricing` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/products-debug` | GET | yes / yes / no | `worker/index.ts:228` | — | Mews API proxy (server-side credentials) |
| `/api/mews/reservation` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/reservation-price` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/reservation-status` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/track` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |
| `/api/mews/voucher` | POST | yes / yes / no | `worker/index.ts:228` | POST | Mews API proxy (server-side credentials) |

### outlets-events (13 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/activities` | GET, POST | yes / conditional / yes | `worker/index.ts:719` | POST | D1 (activities, activity locations) |
| `/api/admin/activities/{activityId}` | GET, POST, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:707` | POST, PUT, PATCH, DELETE | D1 (activities, activity locations) |
| `/api/admin/activities/{activityId}/locations/{locationId}` | POST, PUT | yes / conditional / yes | `worker/index.ts:694` | POST, PUT | D1 (activities, activity locations) |
| `/api/admin/events` | GET, POST | yes / conditional / yes | `worker/index.ts:741` | POST | D1 (events) |
| `/api/admin/events/{eventId}` | GET, POST, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:729` | POST, PUT, PATCH, DELETE | D1 (events) |
| `/api/admin/outlet-types` | GET | yes / conditional / yes | `worker/index.ts:673` | — | D1 (outlets, outlet_types, activities) |
| `/api/admin/outlets` | GET, POST | yes / conditional / yes | `worker/index.ts:689` | POST | D1 (outlets, outlet_types, activities) |
| `/api/admin/outlets/{outletId}` | GET, POST, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:677` | POST, PUT, PATCH, DELETE | D1 (outlets, outlet_types, activities) |
| `/api/content/events` | GET | yes / yes / yes | `worker/index.ts:1077` | — | D1 events |
| `/api/content/events/occurrences` | GET | yes / yes / yes | `worker/index.ts:1073` | — | D1 events |
| `/api/content/events/preview` | POST | yes / yes / yes | `worker/index.ts:1069` | POST | D1 events (read-only preview) |
| `/api/content/events/venues` | GET | yes / yes / yes | `worker/index.ts:1065` | — | D1 buildings + outlets |
| `/api/event-images/{imageId}` | GET, HEAD | yes / yes / yes | `worker/index.ts:724` | — | Cloudflare R2 + D1 events |

### policies (7 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/policies` | GET, POST | yes / conditional / yes | `worker/index.ts:1022` | POST | D1 (policies, assignments, ref_geo_rules) |
| `/api/admin/policies/{policyId}` | GET, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:1011` | PUT, PATCH, DELETE | D1 (policies, assignments, ref_geo_rules) |
| `/api/admin/policies/{policyId}/assignments` | GET, POST | yes / conditional / yes | `worker/index.ts:992` | POST | D1 (policies, assignments, ref_geo_rules) |
| `/api/admin/policies/{policyId}/assignments/{assignmentId}` | PATCH, DELETE | yes / conditional / yes | `worker/index.ts:979` | PATCH, DELETE | D1 (policies, assignments, ref_geo_rules) |
| `/api/admin/policies/{policyId}/availability` | PUT | yes / conditional / yes | `worker/index.ts:1002` | PUT | D1 (policies, assignments, ref_geo_rules) |
| `/api/admin/policies/lookups` | GET | yes / conditional / yes | `worker/index.ts:975` | — | D1 (policies, assignments, ref_geo_rules) |
| `/api/admin/policy-targets/{targetType}/{targetId}/assignments` | GET, PUT | yes / conditional / yes | `worker/index.ts:1027` | PUT | D1 (policies, assignments, ref_geo_rules) |

### property-scope (5 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/property-editor/buildings/{entityId}` | GET | yes / conditional / yes | `worker/index.ts:304` | — | D1 (locations, buildings, property editor) |
| `/api/admin/property-editor/locations/{entityId}` | GET | yes / conditional / yes | `worker/index.ts:304` | — | D1 (locations, buildings, property editor) |
| `/api/admin/property-editor/locations/{locationId}/publish` | POST | yes / conditional / yes | `worker/index.ts:296` | POST | D1 (locations, buildings, property editor) |
| `/api/admin/property-scope` | GET | yes / conditional / yes | `worker/index.ts:254` | — | D1 (locations, buildings, property editor) |
| `/api/admin/references` | GET | yes / conditional / yes | `worker/index.ts:250` | — | D1 reference lookups |

### property-settings (1 path)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/site-settings` | GET | yes / conditional / yes | `worker/index.ts:433` | — | D1 (site_settings content revisions) |

### published-snapshots (4 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/content/parity` | GET | yes / yes / yes | `worker/index.ts:1061` | — | D1 parity reports |
| `/api/content/snapshots` | POST | yes / yes / yes | `worker/index.ts:1052` | POST | D1 published snapshots |
| `/api/content/snapshots/{collection}` | GET | yes / yes / yes | `worker/index.ts:1056` | — | D1 published snapshots |
| `/api/content/snapshots/rollback` | POST | yes / yes / yes | `worker/index.ts:1048` | POST | D1 published snapshots |

### rates-rate-cards (8 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/rate-cards` | GET | yes / conditional / yes | `worker/index.ts:653` | — | D1 (rates, rate_cards) + ASSETS artwork |
| `/api/admin/rate-cards/{rateId}` | GET, POST, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:641` | POST, PUT, PATCH, DELETE | D1 (rates, rate_cards) + ASSETS artwork |
| `/api/admin/rate-cards/artwork/{file}` | GET, HEAD, POST | yes / conditional / yes | `worker/index.ts:633` | POST | D1 (rates, rate_cards) + ASSETS artwork |
| `/api/admin/rate-cards/artwork/upload` | POST | yes / conditional / yes | `worker/index.ts:633` | POST | D1 (rates, rate_cards) + ASSETS artwork |
| `/api/admin/rate-cards/lookups` | GET | yes / conditional / yes | `worker/index.ts:629` | — | D1 (rates, rate_cards) + ASSETS artwork |
| `/api/admin/rates` | GET, POST | yes / conditional / yes | `worker/index.ts:667` | POST | D1 (rates, ref_geo_rules) |
| `/api/admin/rates/{rateId}` | GET, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:657` | PUT, PATCH, DELETE | D1 (rates, ref_geo_rules) |
| `/api/admin/rates/{rateId}/geo-targeting` | GET, PUT | yes / conditional / yes | `worker/index.ts:1037` | PUT | D1 (rates, ref_geo_rules) |

### rooms (21 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/room-lookups` | GET | yes / conditional / yes | `worker/index.ts:781` | — | D1 (room_types, lookups) |
| `/api/admin/rooms` | GET | yes / conditional / yes | `worker/index.ts:888` | — | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}` | GET, PATCH | yes / conditional / yes | `worker/index.ts:964` | PATCH | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/amenities` | GET, PUT | yes / conditional / yes | `worker/index.ts:785` | PUT | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/components` | POST | yes / conditional / yes | `worker/index.ts:879` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/components/{parentId}/{compId}` | DELETE | yes / conditional / yes | `worker/index.ts:865` | DELETE | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/hotspots` | GET, POST | yes / conditional / yes | `worker/index.ts:940` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/hotspots/{mappingId}` | PATCH, DELETE | yes / conditional / yes | `worker/index.ts:923` | PATCH, DELETE | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/hotspots/apply` | POST | yes / conditional / yes | `worker/index.ts:909` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/hotspots/plan` | POST | yes / conditional / yes | `worker/index.ts:909` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/hotspots/publish` | POST | yes / conditional / yes | `worker/index.ts:909` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/hotspots/rollback` | POST | yes / conditional / yes | `worker/index.ts:909` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/matching` | PUT | yes / conditional / yes | `worker/index.ts:813` | PUT | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/mews-category` | POST | yes / conditional / yes | `worker/index.ts:954` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/photos` | GET, PUT | yes / conditional / yes | `worker/index.ts:895` | PUT | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/physical-rooms` | POST | yes / conditional / yes | `worker/index.ts:856` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/physical-rooms/{unitId}` | DELETE | yes / conditional / yes | `worker/index.ts:844` | DELETE | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/policies` | PUT | yes / conditional / yes | `worker/index.ts:795` | PUT | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/publish` | POST | yes / conditional / yes | `worker/index.ts:804` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/reviews` | POST | yes / conditional / yes | `worker/index.ts:835` | POST | D1 (room_types, galleries, hotspots) |
| `/api/admin/rooms/{roomId}/reviews/{reviewId}` | PATCH, DELETE | yes / conditional / yes | `worker/index.ts:822` | PATCH, DELETE | D1 (room_types, galleries, hotspots) |

### social-feed (3 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/instagram-posts` | GET, POST | yes / conditional / yes | `worker/index.ts:767` | POST | D1 (instagram_posts) |
| `/api/admin/instagram-posts/{postId}` | GET, POST, PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:755` | POST, PUT, PATCH, DELETE | D1 (instagram_posts) |
| `/api/admin/instagram-posts/{postId}/status` | POST | yes / conditional / yes | `worker/index.ts:747` | POST | D1 (instagram_posts) |

### static-assets (1 path)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/assets/rate-cards/{rateCardId}` | GET, HEAD | yes / yes / no | `worker/index.ts:637` | — | ASSETS binding / rate-card artwork |

### studio (1 path)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/studio/config` | GET | yes / yes / no | `worker/index.ts:321` | — | D1 location binding and site_settings |

### system-administration (7 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/system-permissions` | GET | yes / conditional / yes | `worker/system-admin.ts:22` | — | D1 (directory, audit_logs) |
| `/api/admin/system-roles` | GET | yes / conditional / yes | `worker/system-admin.ts:22` | — | D1 (directory, audit_logs) |
| `/api/admin/system-tenants` | GET | yes / conditional / yes | `worker/system-admin.ts:22` | — | D1 (directory, audit_logs) |
| `/api/admin/system-users` | GET, POST | yes / conditional / yes | `worker/system-admin.ts:21` | POST | D1 (directory, audit_logs) |
| `/api/admin/system-users/{id}` | PATCH | yes / conditional / yes | `worker/system-admin.ts:30` | PATCH | D1 (directory, audit_logs) |
| `/api/admin/system-users/{id}/access` | PUT | yes / conditional / yes | `worker/system-admin.ts:30` | PUT | D1 (directory, audit_logs) |
| `/api/admin/system-users/audit` | GET | yes / conditional / yes | `worker/system-admin.ts:22` | — | D1 (directory, audit_logs) |

### themes-typography (9 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/themes` | GET, POST | yes / conditional / yes | `worker/index.ts:555` | POST | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/{themeId}` | PUT, PATCH, DELETE | yes / conditional / yes | `worker/index.ts:548` | PUT, PATCH, DELETE | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/colors` | GET, POST | yes / conditional / yes | `worker/index.ts:543` | POST | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/colors/{code}` | PUT, PATCH | yes / conditional / yes | `worker/index.ts:537` | PUT, PATCH | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/font-pairs` | GET, POST | yes / conditional / yes | `worker/index.ts:532` | POST | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/fonts` | GET, POST | yes / conditional / yes | `worker/index.ts:527` | POST | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/fonts/file` | GET | yes / conditional / yes | `worker/index.ts:519` | — | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/fonts/upload` | POST | yes / conditional / yes | `worker/index.ts:523` | POST | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |
| `/api/admin/themes/lookups` | GET | yes / conditional / yes | `worker/index.ts:515` | — | D1 (themes, colors, fonts) + R2 BUCKET/MEDIA_BUCKET font files + ASSETS |

### users-access (4 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/users` | GET, POST | yes / conditional / yes | `worker/index.ts:280` | POST | D1 (directory, grants) |
| `/api/admin/users/{userId}` | PATCH | yes / conditional / yes | `worker/index.ts:272` | PATCH | D1 (directory, grants) |
| `/api/admin/users/{userId}/locations` | PUT | yes / conditional / yes | `worker/index.ts:264` | PUT | D1 (directory, grants) |
| `/api/admin/users/audit` | GET | yes / conditional / yes | `worker/index.ts:260` | — | D1 (directory, grants) |

### wordsmith (2 paths)

| Path | Methods | Prod / Local / Admin | Source | Writes | Storage |
| --- | --- | --- | --- | --- | --- |
| `/api/admin/app-copy` | GET | yes / conditional / yes | `worker/index.ts:342` | — | D1 (sys_app_copy, sys_app_copy_groups, app_copy, app_copy_locations) |
| `/api/admin/app-copy/{copyKey}` | PUT, PATCH | yes / conditional / yes | `worker/index.ts:334` | PUT, PATCH | D1 (sys_app_copy, sys_app_copy_groups, app_copy, app_copy_locations) |

## Method dispatch notes

- `router` (144 paths): method guards are explicit in `worker/index.ts`.
- `routes-table` (13 paths): concrete `/api/mews/*` paths expanded from the `ROUTES` table in `worker/index.ts:228`. Unknown Mews routes return `{ "error": "not_found" }` with 404.
- `nested-router` (7 paths): `worker/system-admin.ts` owns its own path/method table behind `requireSystemAdmin`.
- `handler` (2 paths): method enforced inside the handler (`worker/audit-sync.ts`), not in the routing layer.
- `mixed` (0 paths): more than one guard registered the same path; methods are the union.

## Admin proxy allowlist

Prefixes: `/api/admin/`, `/api/event-images/`, `/api/content/`, `/api/d1/`, `/api/analytics/`, `/api/themes/`.
Exact paths: `/api/recovery`, `/api/engine-options/flags`, `/api/themes`.
Public icon UUID regex: present (`admin-app/lib/api-proxy.ts`).

## Error codes

The full set of error codes returned by the Worker is emitted as `x-error-codes` in [`openapi.yaml`](./openapi.yaml) and is re-extracted from `worker/*.ts` on every regeneration. Common codes are described in [`README.md`](./README.md#errors).
