# Canonical API contract

This directory is the **single canonical API contract** for `urban-cowboy-booking-engine` and the Admin Portal (`admin-app/`). It replaces feature-specific, fragmented API notes. Builder agents must start here before implementing or calling any endpoint.

| Artifact | Purpose |
| --- | --- |
| [`openapi.yaml`](./openapi.yaml) | OpenAPI 3.1 specification. Every discovered route/method, with security, tenant/property scope, storage, availability and source references. |
| [`route-inventory.json`](./route-inventory.json) | Machine-readable canonical inventory. Generated from the Worker routing table. |
| [`route-matrix.md`](./route-matrix.md) | Full route/method matrix with production / local-preview / admin-proxy availability and `file:line` source references. |
| [`route-evidence.md`](./route-evidence.md) | Runtime exercise runs every operation against the bundled Worker and a migrated SQLite fixture: identity, representative request, observed status and response shape, source reference, and explicit unsupported-environment outcomes. |
| [`d1-audit-evidence.md`](./d1-audit-evidence.md) | Per-operation D1 read and mutation evidence: seeded fixture surfaced by each read, canonical tables changed by each write, independent read-back and persistence across fresh requests, fail-closed outcomes and non-persisting operations. |
| [`reference.html`](./reference.html) | Self-hosted [Scalar API Reference](https://github.com/scalar/scalar) for browsing and authorized testing. |

Both repositories reference this directory: the root [`AGENTS.md`](../../AGENTS.md) and [`admin-app/AGENTS.md`](../../admin-app/AGENTS.md) require route discovery here. The admin portal is a **consumer** of these routes through a same-origin proxy; it is not a second router.

## Discoverability and regeneration

```bash
node scripts/api/generate-route-inventory.mjs   # worker source -> docs/api/route-inventory.json
node scripts/api/generate-openapi.mjs           # inventory     -> docs/api/openapi.yaml
node scripts/api/generate-route-matrix.mjs      # inventory     -> docs/api/route-matrix.md
node scripts/api/generate-route-evidence.mjs    # runtime probe -> docs/api/route-evidence.md
node scripts/api/generate-d1-evidence.mjs       # D1 read/mutation audit -> docs/api/d1-audit-evidence.md
node scripts/api/verify-api-contract.mjs        # CI gate (static checks)
```

### Automated contracts (Wordsmith pilot)

The four Wordsmith operations are registered in `worker/wordsmith-routes.ts` with Hono, Chanfana and Zod. The canonical generator incorporates their runtime schemas while retaining the inventory and access metadata. Legacy operations remain inventory-backed until individually migrated.

- `pnpm run api:generate` regenerates the canonical contract.
- `pnpm run api:toolchain:generate` replays SQL migrations into a disposable SQLite database, introspects the physical tables with Drizzle Kit, exports typed read projections for Wordsmith, and generates the shared Orval fetch client. SQL remains the authority for constraints, defaults, views and writes; never use the read projections for migrations.
- `pnpm run api:toolchain:check` checks schema and client drift. Both applications consume the generated Wordsmith contracts through their existing scoped transports. Generated URL builders do not encode path segments automatically; encode individual path arguments at the call site.
- Do not expose generated CRUD or documentation routes outside existing authorization boundaries.
- `GET /api/admin/app-copy` intentionally returns `tenantOverride: AppCopyOverride | null` and `propertyOverride: AppCopyOverride | null` (`null` when unset or cleared via `inherit: true`), matching `worker/app-copy.ts` (`overrideFrom`), `src/types/app-copy.ts` (`AppCopyDefinitionView`), `src/dashboard/app-copy-mapper.ts` (`overrideState`), and the Orval client (`src/lib/api/generated/client.ts`). The Zod contract in `worker/wordsmith-routes.ts` corrects the legacy hand-curated `AppCopyOverrideView` schema that omitted `"null"`.

Convenience scripts: `pnpm run api:generate`, `pnpm run api:evidence`, `pnpm run api:d1-evidence`, `pnpm run api:d1-verify`, `pnpm run api:verify`, `pnpm run api:test`. `.github/workflows/api-contract.yml` runs `node scripts/api/generate-d1-evidence.mjs --check` and `node --test tests/d1ApiAudit.test.ts`, so stale D1 evidence or a failing D1 read/mutation check fails CI. Use `--check` on any generator to verify the checked-in output is current. **Never hand-edit generated files**: add or change the route in `worker/index.ts` (or a nested handler), then regenerate. Generated output is byte-for-byte reproducible (no timestamps). The evidence generator requires `esbuild` and Node's `node:sqlite` (installed dev dependencies); the runtime test exercises every operation, all unsupported path/method pairs, unknown `/api/*` paths, handler guards, nested-router authorization and admin-proxy exposure.

The extractor (`scripts/api/lib/route-extractor.mjs`) reads `worker/index.ts`, expands the `/api/mews/*` `ROUTES` table into concrete paths, and reads the `ALLOWED_PREFIXES` / `ALLOWED_EXACT_PATHS` allowlist from `admin-app/lib/api-proxy.ts`. `worker/system-admin.ts` (a nested router behind `requireSystemAdmin`) and the two handler-enforced method guards in `worker/audit-sync.ts` are listed as explicit, source-referenced overlays. `scripts/api/lib/openapi-contract.mjs` holds the curated schemas and representative operation contracts.

## What CI detects

`node scripts/api/verify-api-contract.mjs` (wired into `.github/workflows/api-contract.yml`) checks:

- **Specification validity** — YAML parse, OpenAPI 3.1 structure, JSON Schema 2020-12 dialect, resolvable `$ref`s, declared path parameters, unique `operationId`s, responses on every operation, plus an independent `@redocly/cli lint --extends=minimal` pass (open-source, self-hosted, no paid service).
- **Undocumented routes** — live route discovery from `worker/index.ts` compared against the canonical inventory and the specification.
- **Contract drift** — regeneration checks for the inventory, spec and matrix; spec-only operations; stale `x-source` references (file and line); admin-proxy allowlist changes.
- **False-success fallback behaviour** — unknown Mews routes must return `not_found` (404), unmatched `/api/*` paths and unsupported API methods return explicit `404`/`405` JSON errors before the `ASSETS` fallback (only non-API paths reach `ASSETS`), the proxy must reject disallowed paths/methods explicitly, and no API routing/proxy layer or `catch` block may return `ok: true` / `success: true` for a mutation that did not happen.
- **Discoverability** — the deliverables exist (including the per-operation evidence matrix), `AGENTS.md` names the contract, the matrix lists every path, and the evidence lists every operation with its explicit unsupported-environment outcome.

`tests/apiRouteAudit.test.ts` runs the independent runtime audit: it bundles the real Worker, replays every migration, invokes every supported path/method with a representative request and identity, verifies 912 unsupported path/method pairs plus unknown `/api/*` paths fail explicitly with no `ASSETS` fallthrough, checks handler method guards and the nested system-admin router, exercises the Mews `ROUTES` table and studio `Referer` block, and compares admin-proxy allowlist exposure for every discovered route.

**Scope boundary:** this runtime exercise is dispatch/status/response-shape evidence only; it does **not** certify domain correctness, persistence, configured external-provider behavior or frontend data binding, and must not be represented as exhaustive functional certification. D1 reads/mutations/persistence are audited endpoint by endpoint under COW-215 in [`d1-audit-evidence.md`](./d1-audit-evidence.md) and `tests/d1ApiAudit.test.ts`; runtime parity and false-success elimination under COW-216; external-provider operations under COW-217 (including `POST /api/admin/recovery/redeem`, which cannot currently succeed because no live Mews cart validator is wired to the Worker route and returns an explicit 409); and Wordsmith group catalog/frontend binding is verified end to end under COW-218 (see the Wordsmith section below). Nested-router completeness is exercised for every overlay operation and independently scanned against `worker/system-admin.ts` literal path/method guards, while dynamic handler dispatch beyond those literals still relies on the reviewed overlay and pinned source hash.

## Environments

| Environment | Base | Notes |
| --- | --- | --- |
| Production Worker | `https://book.urbancowboy.revrebel.io` (also `https://book.urbancowboy.com`) | `BOOKING_API_ORIGIN` in `admin-app/lib/env.ts`; custom-domain routes in `wrangler.toml` on zone `revrebel.io`. `workers_dev = false`. Production D1 and server-side Mews/Squarespace credentials; editorial guest routes are D1-only. |
| Staging Worker | `https://book-staging.urbancowboy.com` | `cloudflare.config.ts` staging route, separate D1 database. |
| Local Worker / preview | `http://localhost:8787` / `http://127.0.0.1:8787` | `scripts/dev-worker.mjs` runs the *same* `worker/index.ts` through `@cloudflare/vite-plugin`; the proxy uses `LOCAL_BOOKING_API_ORIGIN = http://localhost:8787`. Gated by `LOCAL_DEV_PREVIEW=1`, a loopback host and `x-local-preview: 1`; reads seeded local D1. |
| Admin Portal proxy | `http://127.0.0.1:3001` (local) | `admin-app/app/api/[...path]/route.ts` → `admin-app/lib/api-proxy.ts`. Same-origin; requires a verified Cloudflare Access identity, then forwards the assertion server-side. |

`conditional` in the matrix means the route is registered locally but a required binding (`DB`, upload credential or seeded data) may be absent. In that case the handler must return an explicit error. There is no mock API server and no local-only success shim.

### COW-216 runtime parity snapshot

The Worker must run before SPA asset handling for API paths; otherwise an unknown API URL can be rewritten to `index.html` and falsely look successful. The `/api*` asset pattern sends the bare path, descendants and percent-encoded separators to the Worker. This is configured with `runWorkerFirst` in `cloudflare.config.ts` (development, staging and production) and mirrored as `run_worker_first` in `wrangler.toml` for production and staging.

| Environment / path | Observed behavior | Evidence |
| --- | --- | --- |
| Bundled Worker + migrated local SQLite | 245 supported operations dispatch; 917 unsupported path/method pairs and unknown API paths fail explicitly. Authenticated media retirement and icon creation persist and read back; tenant/property-denied writes/reads do not mutate data. | `tests/apiRouteAudit.test.ts`; `tests/apiRuntimePersistence.test.ts` |
| Admin Portal proxy → bundled Worker | Signed test Access assertion is forwarded server-side; independent D1 readback confirms writes. Local preview with `DB` removed returns `503 D1 not configured`. | `tests/apiRuntimePersistence.test.ts` |
| Production, `GET /api/no-cow216-runtime-parity` | **Current deployed version fails parity:** `200 text/html` (SPA body), not the Worker’s canonical `404 {"error":"not_found"}`. Active version asset config reports `run_worker_first=false`. | Read-only probe on 2026-12-25; Cloudflare Worker version metadata |
| Staging, `GET /api/no-cow216-runtime-parity` | **Current deployed version fails parity:** `200 text/html` (SPA body), not the Worker’s canonical `404 {"error":"not_found"}`. Active version asset config reports `run_worker_first=false`. | Read-only probe on 2026-12-25; Cloudflare Worker version metadata |

The source/configuration fix is covered by `tests/apiContract.test.mjs`, but staging and production remain **unverified after the fix until redeployed**. No authenticated mutation was sent to either remote database; remote write/readback requires authorized test data and must be run after deployment. Do not treat the current remote `200 text/html` as a successful API response.

Unsupported combinations are explicit: `/api/mews/*` is **not** in the admin proxy allowlist; local preview never forwards an Access assertion, cookie or authorization header and its upstream origin is a constant loopback address; admin writes are not exposed on public guest origins.

## Authentication

| Scheme | Where | Detail |
| --- | --- | --- |
| `cloudflareAccessAssertion` | Worker | `cf-access-jwt-assertion` header. Set by the admin-shell proxy after `getAdminSession()` / `assertionFromHeaders()`; browsers never send it. Verified by `worker/auth.ts`. |
| `adminBearerAssertion` | Admin Portal inbound | `Authorization: Bearer <cf-access-jwt-assertion>` alternative accepted by `assertionFromHeaders()` (`admin-app/lib/auth.ts:160`). `getAdminSession()` verifies the Access JWT with `verifyAccessJwt()` and hydrates scope from `GET /api/admin/property-scope`; there is no separate session cookie or identity provider. |
| `localPreviewMarker` | Local preview only | `x-local-preview: 1`. Plain marker, never a signed assertion. Honoured only on loopback hosts when `LOCAL_DEV_PREVIEW=1`; absent from `wrangler.toml` and the deploy script so a deployed Worker never has it. |

Roles are `viewer`, `editor`, `admin` (directory overlay, `Principal.directoryRole`) plus platform `system_admin` / `system_support` (`requireSystemAdmin`). `authorizeScopedRequest()` enforces the tier; `requireViewer` / `requireAdmin` are convenience wrappers. System-administration routes additionally require `systemRole === "system_admin"`.

Most `/api/content/*`, `/api/icons/*`, `/api/mews/*` and `/api/theme.css` routes are public guest routes requiring no credential. Exceptions in the canonical inventory are authoritative: `/api/content/events*` (`eventOccurrences` viewer, `preview`/`venues` admin), `/api/content/offers`, `/api/content/upgrades`, `/api/content/parity`, `/api/content/editor/*`, `/api/content/snapshots` refresh/rollback, `/api/d1/add-ons` and admin-surface routes require a verified Cloudflare Access assertion (viewer/admin as recorded per route); `/api/recovery` requires admin. `/api/content/snapshots/{collection}` is a public read in `d1` content mode. A `Referer` of `/booking/studio` is blocked from live Mews handlers with `studio_live_api_disabled` (403).

**CORS:** the Worker answers preflight only for three hardcoded `*.run.app` dev origins (`worker/index.ts:1281`), returning `Access-Control-Allow-Credentials: true` and allowing `Content-Type`, `Authorization`, `CF-Access-Client-Id`, `CF-Access-Client-Secret`. All other origins get no CORS headers, so browser consumers must use the same-origin admin proxy. Mutations through that proxy additionally require a same-origin `Origin` header (`admin-app/lib/auth.ts`).

## Tenant / property scope

- **Tenant is server-side bound.** `TENANT_ID` comes from `env` (`worker/auth.ts:196`), never from a request. `authorizeScopedRequest()` rejects `tenant_scope_not_configured` (503) when unset and `forbidden` (403) on mismatch.
- **Admin property scope** accepts `location`, `location_id`, or `locationId` aliases through `requestedProperty()` (`worker/auth.ts:745`); authorized admin handlers check `principal.authorizedProperties` (an array or `"all"`). **Public guest-content scope** accepts only the documented `location` or `property` query parameter and validates it against the Worker-bound tenant (`worker/guest-scope.ts`); rate-card reads without a selector resolve the sole configured property, and fail with `invalid_property_scope` if multiple properties are configured.
- **Inheritance** is domain-specific. Wordsmith, for example, resolves `system → tenant → property`, with blank overrides treated as inheritance and `is_global` definitions having no property override (`worker/app-copy.ts`, `src/types/app-copy.ts`).
- **RBAC is enforced in the Worker**, not the client. The admin proxy forwards only `accept` and `content-type` from the browser plus the server-side assertion; cookies, `authorization` and client-supplied assertion headers are never copied.

## Errors

Uniform envelope: `{ "error": "<code>" }`, optionally with `issues` (Zod validation) or an `Allow` header. Routing-layer errors use `json({ error }, status)` (`worker/index.ts:244`); handler errors use `fail(status, error)`. The full set of error codes actually returned by handlers is emitted as `x-error-codes` in [`openapi.yaml`](./openapi.yaml) and re-extracted from `worker/*.ts` on every regeneration.

| Status | Typical codes | Meaning |
| --- | --- | --- |
| 400 | `invalid_json`, `invalid_input`, `invalid_override`, `invalid_location`, `invalid_media_id` | Malformed request or failed validation. |
| 401 | `unauthorized` | No valid admin session / Access assertion. |
| 403 | `forbidden`, `forbidden_property_scope`, `system_admin_required`, `studio_live_api_disabled` | Authenticated but outside scope, role or origin. |
| 404 | `not_found`, `*_not_found` | Unknown route, method or resource. |
| 405 | `method_not_allowed` | Method not allowed (proxy returns `Allow`). |
| 409 | `conflict`, `duplicate_svg`, `concurrent_modification`, `edit_conflict`, `icon_not_available` | State/duplicate/concurrency conflict. |
| 502 | `upstream_unavailable`, `local_preview_worker_unavailable`, `upstream_redirect_rejected` | Admin proxy upstream failure. |
| 503 | `directory_unavailable`, `D1 not configured`, `api_proxy_not_configured`, `tenant_scope_not_configured` | Required binding missing. |
| 201 | — | Created (e.g. `POST /api/admin/system-users`). |

**Unknown or unimplemented routes must return an explicit error.** They must never return a fabricated successful mutation. The verifier enforces this statically.

## Storage operations

| Plane | Bindings / systems | Used by |
| --- | --- | --- |
| D1 (SQLite) | `env.DB`, Zod-validated contracts in `src/types/d1-contracts.ts` | Almost all `/api/admin/*`, `/api/content/*`, `/api/themes/*`, recovery, analytics, publication state. |
| ASSETS / static | `env.ASSETS`, generated `theme.css`, rate-card artwork | `/api/theme.css`, `/assets/rate-cards/*`, SPA fallback. |
| KV | `CALENDAR_CACHE` (`wrangler.toml`) | Calendar snapshots (`worker/mews/calendar-engine.ts`). Guest editorial content is D1-only; no Webflow content cache is configured or read. |
| R2 | `BUCKET` / `MEDIA_BUCKET` (`urban-cowboy-media-local`, local binding in `cloudflare.config.ts:105`) | Theme font files (`worker/themes-admin.ts`) and rate-card assets. Missing binding → `storage_binding_unavailable` (503). |
| Mews API | Server-side `MEWS_*` credentials, 12s timeout (`worker/mews/_lib.ts`) | `/api/mews/*` (availability, pricing, reservations — the ARI authority). |
| Squarespace | `SQUARESPACE_API_KEY` | `/api/admin/media/upload`; guest editorial content does not call Webflow. |
| Webhooks | `WEBHOOK_EVENTS` (n8n → Supabase) | Reservation/track handlers; side effect, not a route. |

SQL migrations in `migrations/` remain authoritative; `scripts/lib/d1-rest.mjs` is a build-time Cloudflare D1 REST client used by seeding/migration tooling, **not** an application route.

## SVG upload / check

The SVG upload episode exposed missing local handlers and fabricated mock success responses. The matrix has a dedicated section and every related route carries an explicit availability note.

| Operation | Path | Behaviour |
| --- | --- | --- |
| Check (read-only) | `POST /api/admin/icons/check` | `iconDuplicatePreview()` — duplicate/preview result, **no persistence**. |
| Create icon | `POST /api/admin/icons` | `createIcon()` — persists an icon. |
| Replace bytes | `PUT /api/admin/icons/{iconId}/svg` | `replaceIconSvg()` — existing icon only. |
| Squarespace intake | `POST /api/admin/media/upload` | `uploadAdminMedia()` — real storage operation. |
| Public read | `GET` / `HEAD /api/icons/{iconId}.svg` | `serveIcon()` — SVG bytes, optionally `?location=`. |

The pair is a **two-step flow**: `POST /api/admin/icons/check` (`{name, slug, category, svgContent}` → `{matches, hash, normalizedHash, viewBox}`, no persistence), then `POST /api/admin/icons` with `confirmUnique: true` (201) or `PUT /api/admin/icons/{iconId}/svg` with `expectedHash` for an optimistic-concurrency replace. `scripts/import-svg-icons.mjs:53` implements exactly this.

There is **no** `POST /api/admin/icons/upload` and **no** mock/local-only success handler. Local availability of the admin SVG/media routes is `conditional`. If a handler, binding or credential is missing, the route returns an explicit error; it does not report a successful mutation.

Explicitly unsupported combinations (also in the matrix):

- **SVG through `/api/admin/media/upload` is impossible** — `sniffImageMime()` accepts only JPEG/PNG/WebP, so SVG gets `invalid_file_type` (400). SVG intake uses the icon-registry JSON routes above.
- **Local media upload fails closed** without `SQUARESPACE_API_KEY` (`503 squarespace_not_configured`) or a `squarespace_room_products` mapping (`400 room_product_mapping_not_found`).
- **Remote staging/production SVG import bypasses the Worker.** `scripts/import-svg-icons.mjs:33` uses `createIconImportApi(createD1Client(...))` from `scripts/lib/icon-import-d1.mjs` — a client-side D1 reimplementation, not these HTTP routes. Its `/check` is computed locally, `PUT /svg` is refused with 409, and create does a real D1 INSERT while skipping the Worker's audit log, slug-batch uniqueness and amenity-snapshot refresh. Remote replacement is rejected up front. This is flagged as an unsupported environment combination, never documented as an equivalent API.

## D1 read and mutation audit (COW-215)

Every operation whose canonical inventory storage is D1 is exercised against a migrated SQLite fixture and seeded canonical rows (current read/write totals are recorded in the generated evidence). This generic matrix is **partial structural coverage**, not field-level certification of every operation; COW-215 remains open for remaining field-level coverage:

- **Reads (structural)** assert seeded string values appear in the real handler payload. Expectations per operation are in `tests/lib/d1ApiAudit.mjs` (`READ_EXPECTATIONS`). Reads whose fixture intentionally has no rows are listed in `EMPTY_FIXTURE_READS` with a reason and assert the documented envelope with the named collections empty (e.g. no seeded audit events or published locations snapshot); binary reads assert status only. Field-level path/record assertions live in the domain-specific tests listed in the generated evidence.
- **Writes (structural)** capture a pre-write baseline read, snapshot the whole database before and after the request, require at least one non-bookkeeping domain table to change (audit, migration and trigger-incremented `amenity_registry_revisions` excluded), then read back independently against the same database. The read-back must differ from the pre-write baseline (ignoring `updated_at` touch noise); a DELETE 404 only counts when that read returned 200 before; and a fresh GET must not mutate domain tables. Exact target table/key/value assertions live in domain-specific tests.
- **Fail-closed and non-persisting write exceptions** (missing provider credential, live Mews validation, read-only previews, R2-only font upload, no-op fixture drafts) are listed in the generated evidence and asserted to leave canonical domain tables unchanged.
- **Failure atomicity, cross-tenant denial and published/draft isolation** are asserted in `tests/d1ApiAudit.test.ts`. Malformed, denied and injected mid-batch failures leave canonical tables unchanged.

Regenerate endpoint evidence with `node scripts/api/generate-d1-evidence.mjs`; `--check` fails on drift or any audit failure. Defects found and fixed by this audit:

- `worker/published-hotspots.ts` and `worker/published-galleries.ts` hardcoded the legacy singular `media_asset_metadata` table; both now resolve the canonical schema through `resolveMediaMetadataTable()` in `worker/d1.ts`.
- `POST /api/admin/outlets` and outlet updates let a duplicate slug raise an uncaught `UNIQUE constraint failed`; they now return `409 slug_conflict`, and a location that does not belong to the tenant returns `403 forbidden`.
- `PUT /api/admin/rooms/{roomId}/amenities` and `PUT /api/admin/rooms/{roomId}/policies` treated a missing or malformed collection as `[]` and wiped existing assignments; they now return `400 invalid_input` before any write.

## End-to-end write / read-back verification

Before declaring any integration complete, verify persistence rather than trusting a `200`:

1. Discover the route in [`route-matrix.md`](./route-matrix.md) and read its `x-source` handler.
2. Authenticate with an authorized test principal (Cloudflare Access assertion server-side; `x-local-preview: 1` on loopback for local preview).
3. Write with authorized test data, then **read back** through the public/guest or admin read path and assert the value actually persisted.
4. Assert the reverse case too: an unimplemented or unsupported environment combination returns an explicit error, not a success body.

Wordsmith is the pilot with existing endpoint paths and tenant/property override persistence:

```bash
# Write a property-scoped override through the admin proxy. Mutations require a
# same-origin Origin header (isSameOriginMutation() in admin-app/lib/auth.ts);
# without it the proxy returns 403 origin_not_allowed before reaching the Worker.
curl --fail-with-body -X PUT 'http://127.0.0.1:3001/api/admin/app-copy/feature_section.headline_1' \
  -H 'origin: http://127.0.0.1:3001' \
  -H 'content-type: application/json' \
  -d '{"scope":"property","locationId":"<authorized-location-id>","text":"Verified headline"}'
# Assert the write succeeded: expect {"ok":true,...} and HTTP 200, not a mock success.

# Read back through the admin definition view (tenant/property inheritance resolved).
# Expect definitions[copyKey="feature_section.headline_1"].effectiveText === "Verified headline".
curl --fail-with-body 'http://127.0.0.1:3001/api/admin/app-copy?location=<authorized-location-id>'

# Read back through the published guest copy path.
# Expect items[copyKey="feature_section.headline_1"].text === "Verified headline".
curl --fail-with-body 'http://127.0.0.1:8787/api/content/app-copy?location=<authorized-location-id>'

# Negative case: an unsupported environment combination must fail loudly.
curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST 'http://127.0.0.1:3001/api/mews/hotel' -H 'origin: http://127.0.0.1:3001'
# /api/mews/* is not in ALLOWED_PREFIXES -> explicit 404, never a fabricated success.
```

Catalog metadata is surfaced by `GET /api/admin/app-copy`: the response returns the `sys_app_copy_groups` catalog (`groups`: `id`, `name`, `description`, `sortOrder`) alongside effective `definitions` (`groupId`, `subgroup`, `subgroupDescription`, `maxCharacters`, `contentSlot` in `AppCopyDefinitionView`), `locations` and `selectedLocationId`. The per-record limit comes from `sys_app_copy.max_characters` (currently **75** for Policy Language text fields, restored by migration `0042`), is enforced on writes by `worker/app-copy.ts` via `validateAppCopyText(groupName, text, maxCharacters)`, and drives the admin character counter in the shared Wordsmith panel. `APP_COPY_TEXT_MAX_LENGTH = 2000` is the global bound; `POLICY_LANGUAGE_MAX_LENGTH = 75` is only a legacy fallback for responses without catalog metadata. Policy Language remains single-line (CR/LF rejected). `0040` adds `content_slot` placement metadata; `0041` canonicalizes provisional metadata (`body` slots and tooltip descriptions), keeping tenant/property overrides and editorial links intact; `0042` restores the explicitly approved 75-character Policy Language limit. `inherit` clearing is unchanged. Authorized write/read-back is validated at 75 (accepted) versus 76 (`policy_language_too_long`) characters in `tests/appCopy.test.ts`.

**Frontend binding (COW-218):** the dedicated adapter `src/dashboard/app-copy-mapper.ts` (re-exported at `admin-app/lib/app-copy-mapper.ts`) groups by catalog `groupId` then `subgroup`, orders groups/cards/fields by metadata (`sortOrder`), and maps `contentSlot` to named props (`headline`, `body`, `icon`, `subheadline`, or any new slot token) without parsing `copyKey`. `copyKey` remains the opaque persistence identity. Each field supplies `label` (`portalName`), `tooltip` (`description`), `placeholder` (`defaultText`), saved tenant/property override values, the resolved effective value and source separately, `maxCharacters`, `valueType`, `iconSelector` and scope. The domain-agnostic reusable `src/components/content/ContentCatalog.tsx` renders a group-card index → selected group's subgroup cards → named slot placements (headline/subheadline/body/icon and any new `contentSlot` token bound via `slotProps`), with Feature Section rendering three subgroup cards even when overrides are empty. The active Admin Portal `/wordsmith` route renders `admin-app/components/wordsmith/AdminWordsmithPanel.tsx`, which passes `admin-app/lib/app-copy-mapper.ts` into the shared panel. End-to-end database → API → adapter → component → write → database → reload evidence, including a new subgroup/slot inserted in D1 and the active Admin route, is in `tests/appCopyMapper.test.ts`, `tests/wordsmithCatalogIntegration.test.ts` and `tests/adminWordsmithRoute.test.ts`.

**Local/production parity:** `node scripts/verify-wordsmith-catalog-parity.mjs` compares the migration-replayed local database against the approved D1 target: the full Wordsmith schema contract (columns/types/defaults, foreign keys, indexes and index SQL, triggers, views), catalog rows, and the actual Worker `listAppCopy` catalog projection. `--repair` performs the one-time forward repair for the pre-merge production rename (`subgroup_name` → `group_name`) and recreates the canonical views/index in a single atomic D1 batch; it never edits applied migrations or touches overrides/links. The repair lives in the guarded script because SQLite cannot conditionally rename a column in one migration that also replays on canonical schemas, and rebuilding `sys_app_copy` with child `app_copy` rows is rejected by foreign-key rules. Run it after applying migrations and before declaring Wordsmith work complete.

## Interactive reference

[`reference.html`](./reference.html) is a self-hosted Scalar API Reference page: open it from the same origin as the spec (or serve `docs/api/` statically) and pick a server from the dropdown. It loads `./openapi.yaml` and a **version-pinned** (`@scalar/api-reference@1.89.0`), **SRI-verified** MIT browser bundle from jsDelivr — no paid SaaS, no dedicated infrastructure. `verify-api-contract.mjs` enforces the pin and integrity hash so an unpinned script cannot be merged. The GitHub Pages deploy job copies `docs/api/` to `/api/` so the reference and spec are published together.

Access controls: the reference and the spec contain only public contract metadata (paths, schemas, handler locations), never credentials or tenant data, so publishing them on the existing docs origin is safe. Authorized testing still requires a real Cloudflare Access assertion / admin identity (or the loopback local-preview marker); the page never stores credentials and cannot bypass the Worker's RBAC. Deployments that require the reference itself to be private can place the same static `docs/api/` directory behind the existing Cloudflare Access application — no additional infrastructure is needed.

## Toolchain status and rollout

Steps 1 and 2 (canonical route inventory + baseline contracts, and the Wordsmith automated toolchain pilot) are complete.

| Tool | Status |
| --- | --- |
| Zod | Canonical runtime contract and validation source for migrated routes (`worker/wordsmith-routes.ts`, `worker/app-copy.ts`); legacy routes remain curated in `scripts/api/lib/openapi-contract.mjs` until migrated. |
| Drizzle ORM / Drizzle Kit | Implemented for Wordsmith (`scripts/api/introspect-d1.mjs` replays SQL migrations into disposable SQLite and generates read-only projections in `worker/db/schema.ts`; `worker/app-copy.ts` builds scoped override queries with Drizzle ORM). SQL migrations in `migrations/` remain authoritative. |
| Hono + Chanfana | Implemented for the 4 Wordsmith operations (`worker/wordsmith-routes.ts`) and merged into `docs/api/openapi.yaml` by `scripts/api/generate-openapi.mjs`. Remaining 241 operations across 25 route groups are tracked in domain-grouped Linear sub-issues for incremental migration. |
| Orval | Implemented (`orval.config.ts`, `scripts/api/generate-client.mjs`) generating `src/lib/api/generated/client.ts` for all 245 operations; both booking engine and Admin Portal consume the generated Wordsmith types and URL builders through their existing transports. |
| Scalar | Self-hosted, version-pinned, SRI-verified reference (`docs/api/reference.html`) bundled into `docs-app/out/api/` by `pnpm run docs:build` for both GitHub Pages and Cloudflare docs (`be-docs-urbancowboy`) deployments, verified by `pnpm run docs:smoke`. |
| GitHub Actions | `api-contract.yml` validates inventory/spec/matrix, D1 audit evidence, Redocly OpenAPI 3.1 lint, Drizzle/Orval drift (`pnpm run api:toolchain:check`), and rejects unapproved breaking OpenAPI changes on PRs (`pnpm run api:breaking-check`, bypassable only with the explicit `breaking-api-approved` review label). |

Steps 1 and 2 (inventory + Wordsmith pilot) are complete; step 3 (incremental migration of the remaining 241 operations across 25 route groups without automatic unrestricted table exposure) is tracked via domain-grouped Linear sub-issues under COW-211. Re-estimate effort per domain group based on the pilot. Cost target: open-source/self-hosted editions, no new paid SaaS subscription.
