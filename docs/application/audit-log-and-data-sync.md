# COW-166 — Audit Log and Data Sync

**Status:** implemented locally and verified. Delivers the read-only Audit Log console (`/audit-log`, `GET /api/admin/audit-logs`) and the Data Sync status and control console (`/data-sync`, `GET /api/admin/data-sync`, `POST /api/admin/data-sync/mews-references`, `POST /api/admin/data-sync/cdn-images`).

## 1. Architecture & Authority Boundaries

| Domain | Authority | Storage / Service | Notes |
| --- | --- | --- | --- |
| Administrative audit ledger | D1 (`audit_logs`) | `worker/audit-sync.ts:listAuditLogs` | Append-only system ledger; strictly read-only at the API (`GET` only; mutations return `405 audit_log_read_only`). |
| Metadata redaction | Worker (`src/types/audit-sync-contracts.ts`) | `redactAuditMetadata` | Recursively redacts secret/credential/crypto keys, PII keys, and embedded JWT/Bearer/email/phone strings before any response leaves the Worker. |
| Stable Mews references | D1 (`mews_reference_sync`, `mews_mappings`) | `worker/audit-sync.ts:getDataSyncStatus`, `triggerMewsReferenceSync` | Restricted to stable reference types (`hotel`, `rate_group`, `product`, `room_category`, `age_category`) fetched through the existing `mewsJson(env, "configuration/get", ...)` distributor service. |
| Live ARI & reservations | Mews (`transactionalAuthority: 'mews'`) | `worker/mews/*` | Availability, pricing, service restrictions, reservations, and payment links are never stored or overridden in D1. Requests supplying transactional types return `400 transactional_authority_violation`. |

## 2. API Endpoints (`worker/audit-sync.ts`)

| Endpoint | Method | Authorization Gate | Behavior |
| --- | --- | --- | --- |
| `/api/admin/audit-logs` | `GET` | `authorizeScopedRequest(admin)` | Returns tenant- and property-scoped audit history ordered newest-first (`created_at DESC, id DESC`), with redacted `metadata`, `redactedKeys`, resolved `locationId`/`locationName`, and `targetExists` for historical referents. Supports `location`, `action`, `targetType`, `targetId`, `actor`, `q`, `limit`, and `cursor`. Non-`GET` methods return `405 audit_log_read_only`. |
| `/api/admin/data-sync` | `GET` | `authorizeScopedRequest(admin)` | Returns scoped Mews reference sync status (`healthy`, `stale`, `unreconciled`, `failed`), `mews_mappings` status (`mapped`, `stale`), unsynced canonical drift across `locations`/`room_types`/`rates`/`extras`, and recent sync execution audit logs. |
| `/api/admin/data-sync/mews-references` | `POST` | `authorizeScopedRequest(admin)` + `canManageUsers !== false` | Triggers an idempotent reference sync via `mewsJson(env, "configuration/get", ...)`. Strips all commercial `Prices`/`Pricing` fields, reconciles canonical D1 entities and `mews_mappings`, marks absent references/mappings as retired/stale, supports `Idempotency-Key` replay, and records `mews_reference_synced` or `mews_reference_sync_failed` in `audit_logs`. |
| `/api/admin/data-sync/cdn-images` | `POST` | `authorizeScopedRequest(admin)` + `canManageUsers !== false` + `verifyLocationAuthorized` | COW-212 manual **Sync CDN Images**: resolves the tenant's `images.storage_provider` server-side and calls that provider's inventory API (Squarespace Products v2, Cloudinary Admin Resources, or R2 `MEDIA_BUCKET`). Matches stable provider identifiers and URLs, registers new images, reconciles changed URLs/technical metadata without altering editorial metadata, publication state or assignments, reports missing external assets without deleting D1 rows, and records `cdn_images_synced` or `cdn_images_sync_failed` in `audit_logs`. |

## 3. Scoping & Security Invariants

1. **Tenant isolation:** Every query binds `principal.tenantId`; `?tenant=` spoofing is rejected with `403 forbidden` before any D1 access.
2. **Property scoping:**
   - Portfolio admins (`authorizedProperties === "all"`) view tenant-wide records or filter to a specific tenant location.
   - Property-scoped principals view only records resolved to their `authorizedProperties` (across `locations`, `buildings`, `room_types`, `rates`, `extras`, `events`, `outlets`, `content_items`, `editorial_entity_links`, `users`, `mews_reference_sync`, and `metadata_json.locationId`); requesting `all` or an out-of-scope property returns `403 forbidden`.
3. **Sync trigger tier separation:** Directory `editor` accounts (`canManageUsers === false`) are content administrators only and receive `403 sync_requires_admin` on `POST /api/admin/data-sync/mews-references` and `POST /api/admin/data-sync/cdn-images`. For CDN image sync, the provider is always resolved from the authenticated tenant's `images.storage_provider`; unsupported or unconfigured providers and failed provider inventory requests return explicit errors (`400`/`503`/`502`) with a `cdn_images_sync_failed` audit entry, never a fabricated success.
4. **Idempotency & Completeness:** Repeated sync runs preserve existing `mews_reference_sync.id` and `created_at` values with zero duplicate rows, and `Idempotency-Key` retries return `idempotentReplay: true` without duplicating audit records. Upstream `configuration/get` responses are validated for requested property representation and collection completeness before any retirement or mapping-stale write is scheduled (`502 mews_incomplete_response` on `{}` or partial collections).
5. **Batched Scan-Cursor Pagination & Mapping Correspondence:** Property-scoped `GET /api/admin/audit-logs` and `recentSyncEvents` in `GET /api/admin/data-sync` advance an internal scan cursor across ordered batches until `limit + 1` (or 25) property-scoped matches are collected or the table is exhausted, preventing history truncation under sparse/interleaved multi-property activity. Mapping reconciliation and stale-mapping detection enforce `doesMappingTypeMatchReferenceType` and property scope, and `failedCount` deduplicates paired `mews_reference_sync` error rows and `mews_reference_sync_failed` audit events.

## 4. Files

```
src/types/audit-sync-contracts.ts                   Zod schemas, redaction & payload sanitizers
src/types/cdn-image-sync-contracts.ts               COW-212 CDN image sync request/response contracts
worker/audit-sync.ts                                Scoped audit reader, sync status & idempotent sync
worker/cdn-image-sync.ts                            Provider inventory adapters & D1 reconciliation
worker/squarespace-products.ts                      Squarespace Products v2 inventory reader
worker/index.ts                                     Route registration
admin-app/components/audit-sync/AuditLogPanel.tsx   Read-only Audit Log console
admin-app/components/audit-sync/DataSyncPanel.tsx   Mews Reference & CDN Image Data Sync console
admin-app/app/(admin)/[section]/page.tsx            Section routing for /audit-log and /data-sync
admin-app/components/admin-shell/blueprint-section-view.tsx
admin-app/lib/blueprint-nav.ts                      Delivered route metadata
admin-app/lib/schema-registry.ts                    Table mapping for data-sync
tests/auditLogAndDataSync.test.ts                   Unit, integration, schema & UI suite
tests/cdnImageSync.test.ts                          Dynamic provider, idempotency & authorization suite
tests/cdnImageSyncProxyPersistence.test.ts          Proxy + Worker + D1 read-back proof
```
