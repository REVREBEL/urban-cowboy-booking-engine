# Squarespace Image Uploads (COW-186)

Admin Portal image upload pipeline: `POST /api/admin/media/upload` uploads each
image to the approved production Squarespace image destination, then registers
the result in the existing D1 media registry. This is the media-storage
integration for the room-photo workflow — not a Squarespace commerce/booking
integration.

## Approved destination

One hidden, non-selling Squarespace 7.1 **Service product** per room type,
grouped by building. The room type's **Mews room category UUID is the product
SKU** and the stable mapping key. Products are image containers only; the
booking engine continues to read published gallery data from D1 and never calls
Squarespace.

D1 migration **0035** owns the mapping:

| table | key | notes |
|---|---|---|
| `squarespace_room_products` | `(tenant_id, room_type_id)` | `UNIQUE (tenant_id, mews_sku)` and `UNIQUE (tenant_id, squarespace_product_id)` so a mis-keyed backfill row cannot silently steal another room's product |

The Worker **never creates products** and never syncs the catalog. The
production products already exist; the mapping is only recorded.

## Secret and environment configuration

| binding | kind | provisioning |
|---|---|---|
| `SQUARESPACE_API_KEY` | Worker secret | Add to `.env`, then deploy. `scripts/deploy-worker.mjs` uploads it with the allowlisted `--secrets-file`. An unset key makes the upload endpoint fail closed with `503 squarespace_not_configured`. |
| `SQUARESPACE_API_BASE_URL` | optional `[vars]` | Defaults to `https://api.squarespace.com`. Omit from `.env` to use the default. |
| `SQUARESPACE_UPLOAD_POLL_BUDGET_MS` | optional `[vars]` | Per-request status-poll budget; default `5000`, clamped 500–25000. |
| `API_REQUEST_TIMEOUT_MS` (admin app) | deploy env | Proxy timeout, default `8000`, allowed 1000–60000. |

Squarespace image processing is **asynchronous** (`202 Accepted`), so the poll
budget must fit inside the proxy window. With the defaults (5s budget + ~2.5s
overhead for the upload POST and product read) a full cycle fits the 8s proxy
timeout. For larger files or slower links, raise `API_REQUEST_TIMEOUT_MS` (e.g.
`30000`) and `SQUARESPACE_UPLOAD_POLL_BUDGET_MS` (e.g. `25000`) **together**.

## Product mapping backfill

`scripts/sync-squarespace-products.mjs` reconciles the pre-built products into
the mapping table. Read-only by default; it paginates
`GET /v2/commerce/products?type=SERVICE` (50 per page, cursor-based) and matches
`variants[].sku` against `room_types.mews_room_category_id` exactly. Zero or
several matches both fail for that room; nothing is invented.

```bash
# 1. Export room types from D1 (required before generating SQL)
wrangler d1 execute urban-cowboy-content --remote --json \
  --command "SELECT id, name, mews_room_category_id FROM room_types" > room-types.json

# 2. Read-only reconciliation plan (uses SQUARESPACE_API_KEY from env or .env)
node scripts/sync-squarespace-products.mjs --room-types room-types.json

# 3. Reviewable SQL (offline option: --products captured-products.json)
node scripts/sync-squarespace-products.mjs --room-types room-types.json \
  --sql-out /tmp/squarespace-products.sql

# 4. Apply explicitly (production needs its own approval)
wrangler d1 execute urban-cowboy-content --remote --file /tmp/squarespace-products.sql
```

After migration 0035 + backfill, local/staging/prod D1 are in sync and the
admin upload flow works end to end.

## Upload behavior

`POST /api/admin/media/upload` (admin role, tenant fail-closed, property scope
enforced):

1. **Validate** — JPEG/PNG/WebP only, checked by MIME type **and** magic bytes;
   10 MB per file; at most 10 files per request (the UI sends one file per
   request for progress and failure isolation).
2. **Dedupe (create path)** — sha256 (and filename) against the existing
   registry before any provider call. A hit returns the existing asset
   (`duplicate` result); nothing is uploaded. The replace path skips dedupe:
   replacing an asset with content that also exists elsewhere is legitimate.
3. **Resolve product (server-side only)** — `roomTypeId` (create) or the
   `replaceMediaId` asset's own room placements (replace) resolve to the mapped
   product. A client-supplied `productId` is never read, so a `pendingImageId`
   can only ever be polled against a product the authorized tenant maps to.
4. **Upload + bounded poll** — `POST .../products/{id}/images` → `202 {imageId}`
   → poll `.../images/{imageId}/status` until `READY`/`ERROR` or the budget
   expires. `ERROR` aborts with zero D1 writes. Budget expiry returns
   `processing` + `pendingImageId`; the client retries the **same file** with
   `pendingImageId`, which skips the upload and resumes at poll+register
   (sha256 dedupe still runs first, so a lost response cannot double-register).
5. **Register** — create: `createMediaAsset` with media id `sqsp-{imageId}`,
   `squarespace_asset_id` / `squarespace_url` aliases, and a `media_revisions`
   audit row (actor from the verified Access principal, product/image ids in
   `metadata_json`). Replace: `replaceMediaVersion` appends a version to the
   **same** `media_assets.id`, so placements, hotspot mappings, amenity
   associations and exclusions all survive. Width/height come from the
   provider's `originalSize`.
6. **Publish (separate)** — uploads never write placements. Gallery inclusion,
   ordering and primary status stay behind the existing COW-38 draft → publish
   gate; only published D1 data is ever read by the guest experience.

### Tenant image provider settings (COW-207)

Uploads resolve `images.storage_provider` server-side from the authenticated
tenant before any Squarespace API call:

- missing, disabled, malformed or `"none"` (the platform default) → `400 storage_provider_none`
- any other value without an upload adapter (e.g. `"cloudinary"`, `"r2"`) → `400 unsupported_storage_provider`
- `"squarespace"` → the upload proceeds

The five tenant-global keys are `images.storage_provider`, `images.provider`
(delivery, independent of storage), `images.quality`, `images.widths` and
`images.cloudinary_cloud_name`. Migration 0036 seeds existing tenants (Urban
Cowboy explicitly selects `"squarespace"`; the platform default is `"none"`),
and migration 0045 provisions the neutral defaults for new tenants through an
`AFTER INSERT ON tenants` trigger plus a forward-only backfill. The client
fallback `DEFAULT_IMAGE_CONFIG` in `src/lib/imageConfig.ts` is neutral
(`"none"` for delivery and storage).

### Error codes

| code | meaning / action |
|---|---|
| `squarespace_not_configured` | `SQUARESPACE_API_KEY` missing on the Worker. |
| `squarespace_auth_failed` | Key rejected; check key and Commerce API permissions. |
| `squarespace_rate_limited` | Provider 429; `retryAfterMs` from `Retry-After`. Retry the same file. |
| `squarespace_image_limit_reached` | 100 images on one product; curate in Squarespace (see below). |
| `squarespace_image_error` | Provider reported `ERROR`; nothing was registered. Retry the same file. |
| `room_product_mapping_not_found` | Run the backfill for that room type. |
| `storage_provider_none` | Tenant `images.storage_provider` is missing, disabled, malformed or `"none"`. Set it to `"squarespace"` for the tenant. |
| `unsupported_storage_provider` | Tenant `images.storage_provider` has no implemented upload adapter. |
| `duplicate_detected` (per-file `duplicate` status) | Identical content already registered; select it or retry with `allowDuplicate`. |
| `processing` + `pendingImageId` | Still processing; retry the same file with the `pendingImageId`. |

## Limits, replacement and recovery

- **100 images per product (provider limit).** Replacing an image adds a new
  Squarespace image and leaves the old one untouched (no automatic deletion),
  so repeated replacements accumulate. On `409`, curate the product's images
  manually in Squarespace — the pipeline never deletes.
- **No auto-delete anywhere:** a failed upload, sync or source lookup never
  deletes Squarespace images or D1 media. `processing` uploads are idempotent to
  retry; partial multi-file failures keep every already-registered file.
- **Replacement geometry:** replacing image *content* keeps hotspot coordinates
  keyed to the same media id. If the framing changed, re-verify hotspots in the
  hotspot editor (COW-34 geometry review policy) — they are never auto-deleted.

## Staging end-to-end test

1. Deploy staging Worker (migrations applied, key configured).
2. In the staging Admin Portal → Media Library → **Upload Images**: pick a room
   type, upload one JPEG. Expect a per-file `registered` result with a
   `images.squarespace-cdn.com` URL.
3. Confirm D1 rows: `media_assets` (`sqsp-{imageId}`), `media_versions` v1,
   `media_aliases` (asset id + URL), `media_revisions` (actor + product/image ids).
4. Add the asset to the room's gallery in the Rooms panel and publish.
5. Load the staging guest room page and confirm the image renders from
   **published D1** data (no Squarespace call from the guest path).
6. Replace the image via `replaceMediaId`; confirm the same media id gains v2,
   placements/hotspots survive, and the old Squarespace image still exists.
7. Clean up any deliberately uploaded test images in Squarespace manually.

## Files

| area | file |
|---|---|
| Adapter (Products API v2) | `worker/squarespace-products.ts` |
| Upload endpoint | `worker/media-upload.ts` (route: `worker/index.ts`) |
| Mapping table | `migrations/0037_squarespace_room_products.sql` |
| Backfill | `scripts/sync-squarespace-products.mjs` |
| Upload UI (shared) | `admin-app/components/media/media-upload-form.tsx` |
| Picker tab / Library dialog | `media-asset-picker.tsx`, `MediaLibraryPanel.tsx` |
| API client method | `src/dashboard/api.ts` (`uploadAdminMediaForm`) |
| Tests | `tests/squarespaceProducts.test.ts`, `tests/mediaUpload.test.ts` |
