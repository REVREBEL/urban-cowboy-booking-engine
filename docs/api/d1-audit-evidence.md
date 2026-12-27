# D1 read and mutation audit evidence

> GENERATED FILE — do not edit by hand. Regenerate with `node scripts/api/generate-d1-evidence.mjs`.
> Endpoint-level proof from the bundled `worker/index.ts` and a migrated, seeded SQLite fixture. External HTTP is mocked.

Canonical contract: [`openapi.yaml`](./openapi.yaml) · inventory: [`route-inventory.json`](./route-inventory.json) · route dispatch evidence: [`route-evidence.md`](./route-evidence.md).

## Method

- **Database:** every migration in `migrations/manifest.json` is replayed into a fresh SQLite template and seeded with deterministic tenant/property fixtures. Each operation runs against its own copy so writes never leak between operations.
- **Reads (structural):** verify seeded string values appear somewhere in the payload returned by the actual read path. Reads with no seeded rows are listed as `documented empty fixture` and assert the documented envelope with the named collections empty. Field-level path/record correspondence is covered by the domain-specific tests listed below, not by this generic harness.
- **Mutations (structural):** capture a pre-write baseline read, snapshot the full database before and after the request, assert a non-bookkeeping table changed (audit/migration/trigger-counter tables excluded), then issue a second independent GET request against the same database. The read-back must differ from the pre-write baseline (ignoring `updated_at` touch timestamps), DELETE 404s require a 200 pre-write baseline, and a fresh GET must not mutate domain tables. Exact target table/key/value assertions remain in the domain-specific tests below.
- **No false success:** fail-closed operations (`media/upload` without provider credentials, `recovery/redeem` without live Mews validation) must exit with their explicit error and persist nothing.

**229 D1-backed operations** — 92 reads, 137 writes. Structural audit failures: 0.

> **Partial coverage notice:** this generated matrix is a broad structural regression harness. It does not by itself certify field-level canonical correctness for every operation; COW-215 remains open for remaining field-level coverage. Exact SQL/field assertions are maintained in the domain-specific tests listed below.

### Non-persisting write exceptions

These write-method operations are either read-only previews or fixture no-ops. Each is asserted to leave canonical domain tables unchanged:

- `POST /api/admin/data-sync/cdn-images` — fails closed (503) without SQUARESPACE_API_KEY (COW-217); configured inventory reconciliation and read-back are covered by tests/cdnImageSync.test.ts
- `POST /api/admin/icons/check` — read-only duplicate/preview check
- `POST /api/admin/media/upload` — fails closed (503) without Squarespace credentials (COW-217)
- `POST /api/admin/recovery/carts/{cartId}/revalidate` — external Mews revalidation; D1 changed only on successful refresh (COW-217)
- `POST /api/admin/recovery/redeem` — fails closed (409) until live Mews validation is wired (COW-217)
- `POST /api/admin/rooms/{roomId}/hotspots/apply` — fixture has no changed drafts; URL-only/no-change replacement is a no-op
- `POST /api/admin/rooms/{roomId}/hotspots/plan` — read-only geometry preview
- `POST /api/admin/rooms/{roomId}/hotspots/publish` — fixture has no staged hotspot drafts; publish is a no-op (only the sentinel fires)
- `POST /api/admin/themes/{id}/revalidate` — revalidates cached CSS only
- `POST /api/admin/themes/fonts/upload` — stores the font in R2, not D1
- `POST /api/content/events/preview` — read-only occurrence preview
- `POST /api/content/snapshots/rollback` — no previous version exists in the fixture (single snapshot)
- `POST /api/themes/{id}/revalidate` — revalidates cached CSS only

## Read verification

| Method | Path | Seeded fixture expectation | Status | Result |
| --- | --- | --- | --- | --- |
| GET | `/api/admin/activities` | `activity-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/activities/{activityId}` | `activity-1`, `Fly Fishing` | 200 | canonical fixture surfaced |
| GET | `/api/admin/amenities` | `feature-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/amenities-features` | `feature-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/app-copy` | `feature_section.headline_1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/app-settings` | `setting-custom-1`, `ui.custom.banner` | 200 | canonical fixture surfaced |
| GET | `/api/admin/audit-logs` | empty fixture — no audit_logs rows are seeded; only caller/scope envelope is present | 200 | documented empty envelope |
| GET | `/api/admin/data-sync` | `mews-ref-cat-alpine`, `Alpine Suite`, `mews-ref-cat-alpine-v2` | 200 | canonical fixture surfaced |
| GET | `/api/admin/engine-options` | `booking.configurable_rate_cards` | 200 | canonical fixture surfaced |
| GET | `/api/admin/events` | `event-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/events/{eventId}` | `event-1`, `Lobby Acoustic Sessions` | 200 | canonical fixture surfaced |
| GET | `/api/admin/icons` | `11111111-1111-4111-8111-111111111111` | 200 | canonical fixture surfaced |
| GET | `/api/admin/instagram-posts` | `post-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/instagram-posts/{postId}` | `post-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/media` | `media-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/media/{mediaId}` | `media-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/outlet-types` | `restaurant` | 200 | canonical fixture surfaced |
| GET | `/api/admin/outlets` | `outlet-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/outlets/{outletId}` | `outlet-1`, `The Public House` | 200 | canonical fixture surfaced |
| GET | `/api/admin/policies` | `policy-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/policies/{policyId}` | `policy-1`, `Standard Policy` | 200 | canonical fixture surfaced |
| GET | `/api/admin/policies/{policyId}/assignments` | `assignment-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/policies/lookups` | `policyTypes`, `property`, `locations` | 200 | canonical fixture surfaced |
| GET | `/api/admin/policy-targets/{targetType}/{targetId}/assignments` | `policy-1`, `assignment-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/property-editor/buildings/{entityId}` | `building-main`, `The Lodge` | 200 | canonical fixture surfaced |
| GET | `/api/admin/property-editor/locations/{entityId}` | `catskills`, `Urban Cowboy Catskills` | 200 | canonical fixture surfaced |
| GET | `/api/admin/property-scope` | `urban-cowboy`, `admin` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rate-cards` | `rate-flex` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rate-cards/{rateId}` | `rate-flex`, `Flexible Rate` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rate-cards/artwork/{file}` | binary response | 200 | bytes/headers returned |
| HEAD | `/api/admin/rate-cards/artwork/{file}` | binary response | 200 | bytes/headers returned |
| GET | `/api/admin/rate-cards/lookups` | `overlayPositions`, `normal` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rates` | `rate-flex` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rates/{rateId}` | `rate-flex`, `Flexible Rate` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rates/{rateId}/geo-targeting` | `rate-flex` | 200 | canonical fixture surfaced |
| GET | `/api/admin/recovery/campaigns` | `campaign-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/recovery/campaigns/{campaignId}` | `campaign-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/recovery/carts` | `cart-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/recovery/carts/{cartId}` | `cart-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/recovery/deliveries` | `delivery-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/references` | `catskills`, `nashville` | 200 | canonical fixture surfaced |
| GET | `/api/admin/room-lookups` | `catskills`, `room-alpine` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rooms` | `room-alpine` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rooms/{roomId}` | `room-alpine`, `Alpine Suite` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rooms/{roomId}/amenities` | `feature-1`, `Fireplace` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rooms/{roomId}/hotspots` | `mapping-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/rooms/{roomId}/photos` | `media-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/site-settings` | `productionLayout` | 200 | canonical fixture surfaced |
| GET | `/api/admin/system-permissions` | `tenant.write` | 200 | canonical fixture surfaced |
| GET | `/api/admin/system-roles` | `system_admin` | 200 | canonical fixture surfaced |
| GET | `/api/admin/system-tenants` | `urban-cowboy` | 200 | canonical fixture surfaced |
| GET | `/api/admin/system-users` | `sys-admin`, `admin@example.com` | 200 | canonical fixture surfaced |
| GET | `/api/admin/system-users/audit` | empty fixture — no system-user audit events are seeded | 200 | documented empty envelope |
| GET | `/api/admin/themes` | `theme-1` | 200 | canonical fixture surfaced |
| GET | `/api/admin/themes/colors` | `primary` | 200 | canonical fixture surfaced |
| GET | `/api/admin/themes/font-pairs` | `body-pair` | 200 | canonical fixture surfaced |
| GET | `/api/admin/themes/fonts` | `body-font` | 200 | canonical fixture surfaced |
| GET | `/api/admin/themes/fonts/file` | binary response | 200 | bytes/headers returned |
| GET | `/api/admin/themes/lookups` | `buttonStyles`, `filled` | 200 | canonical fixture surfaced |
| GET | `/api/admin/users` | `user-viewer`, `viewer@example.com` | 200 | canonical fixture surfaced |
| GET | `/api/admin/users/audit` | empty fixture — no admin user audit events are seeded | 200 | documented empty envelope |
| GET | `/api/analytics/summary` | empty fixture — no analytics events are seeded; zero-valued metrics and null series are asserted | 200 | documented empty envelope |
| GET | `/api/content/add-ons` | empty fixture — the published add_on_sync/complete revision declares expectedCount=0 for this property | 200 | documented empty envelope |
| GET | `/api/content/app-copy` | `feature_section.headline_1` | 200 | canonical fixture surfaced |
| GET | `/api/content/buildings` | `building-main`, `The Lodge` | 200 | canonical fixture surfaced |
| GET | `/api/content/editor/items` | `content-1` | 200 | canonical fixture surfaced |
| GET | `/api/content/editor/items/{itemId}` | `content-1`, `Policy One` | 200 | canonical fixture surfaced |
| GET | `/api/content/events` | `event-1` | 200 | canonical fixture surfaced |
| GET | `/api/content/events/occurrences` | `event-1` | 200 | canonical fixture surfaced |
| GET | `/api/content/events/venues` | `building-main`, `outlet-1` | 200 | canonical fixture surfaced |
| GET | `/api/content/instagram-posts` | `post-1` | 200 | canonical fixture surfaced |
| GET | `/api/content/items` | `content-site-settings` | 200 | canonical fixture surfaced |
| GET | `/api/content/locations` | `Urban Cowboy Catskills` | 200 | canonical fixture surfaced |
| GET | `/api/content/offers` | `rate-flex` | 200 | canonical fixture surfaced |
| GET | `/api/content/parity` | empty fixture — no parity reports are recorded by this fixture | 200 | documented empty envelope |
| GET | `/api/content/policy-language` | `Refundable` | 200 | canonical fixture surfaced |
| GET | `/api/content/rate-cards` | `rate-flex` | 200 | canonical fixture surfaced |
| GET | `/api/content/room-type-reviews` | `hotspotsByRoom`, `room-alpine` | 200 | canonical fixture surfaced |
| GET | `/api/content/site-settings` | `productionLayout` | 200 | canonical fixture surfaced |
| GET | `/api/content/snapshots/{collection}` | empty fixture — the seeded locations snapshot carries zero records | 200 | documented empty envelope |
| GET | `/api/content/upgrades` | `upgrade-1` | 200 | canonical fixture surfaced |
| GET | `/api/d1/add-ons` | `extra-1` | 200 | canonical fixture surfaced |
| GET | `/api/engine-options/flags` | `rateCardsEnabled` | 200 | canonical fixture surfaced |
| GET | `/api/event-images/{imageId}` | binary response | 200 | bytes/headers returned |
| HEAD | `/api/event-images/{imageId}` | binary response | 200 | bytes/headers returned |
| GET | `/api/icons/{iconId}.svg` | binary response | 200 | bytes/headers returned |
| HEAD | `/api/icons/{iconId}.svg` | binary response | 200 | bytes/headers returned |
| GET | `/api/recovery` | empty fixture — no active recovery tokens are seeded for the public token read | 200 | documented empty envelope |
| GET | `/api/studio/config` | `enabled`, `demoLayout` | 200 | canonical fixture surfaced |
| GET | `/api/themes` | `theme_default` | 200 | canonical fixture surfaced |
| GET | `/api/themes/{id}` | `theme_default`, `Standard Theme` | 200 | canonical fixture surfaced |
| GET | `/api/themes/{id}/revisions` | `Audit draft`, `admin@example.com`, `Initial standard theme` | 200 | canonical fixture surfaced |

## Mutation verification

| Method | Path | Status | Canonical tables changed | Independent read-back | Read-back proof | Persistence | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| POST | `/api/admin/activities` | 201 | `activities` | /api/admin/activities (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/activities/{activityId}` | 200 | `activities` | /api/admin/activities/{activityId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/activities/{activityId}` | 200 | `activities` | /api/admin/activities/{activityId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/activities/{activityId}` | 200 | `activities` | /api/admin/activities/{activityId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/activities/{activityId}` | 200 | `activities`, `activity_locations` | /api/admin/activities/{activityId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/activities/{activityId}/locations/{locationId}` | 200 | `activity_locations` | /api/admin/activities/{activityId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/activities/{activityId}/locations/{locationId}` | 200 | `activity_locations` | /api/admin/activities/{activityId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/amenities-features` | 201 | `amenities_features` | /api/admin/amenities-features (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/amenities-features/{featureId}/icon` | 200 | `amenities_features`, `icon_links`, `icons`, `published_snapshots`, `snapshot_pointers` | /api/admin/amenities-features (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/amenities-features/{featureId}/scope` | 200 | `amenities_features`, `amenity_feature_locations`, `published_snapshots`, `snapshot_pointers` | /api/admin/amenities-features (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/app-copy/{copyKey}` | 200 | `app_copy` | /api/admin/app-copy (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/app-copy/{copyKey}` | 200 | `app_copy` | /api/admin/app-copy (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/app-settings` | 201 | `app_settings` | /api/admin/app-settings (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/app-settings/{settingKey}` | 200 | `app_settings` | /api/admin/app-settings (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/data-sync/cdn-images` | 503 | — | — | fail-closed, nothing persisted | not run (fail-closed) | Explicit fail-closed: squarespace_not_configured |
| POST | `/api/admin/data-sync/mews-references` | 200 | `mews_reference_sync` | /api/admin/data-sync (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/engine-options` | 200 | `app_settings` | /api/admin/engine-options (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/events` | 201 | `events` | /api/admin/events (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/events/{eventId}` | 200 | `events` | /api/admin/events/{eventId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/events/{eventId}` | 200 | `events` | /api/admin/events/{eventId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/events/{eventId}` | 200 | `events` | /api/admin/events/{eventId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/events/{eventId}` | 200 | `events` | /api/admin/events/{eventId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/icons` | 201 | `icons` | /api/admin/icons (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/icons/{iconId}/scope` | 200 | `icon_locations`, `icons`, `published_snapshots`, `snapshot_pointers` | /api/admin/icons (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/icons/{iconId}/status` | 200 | `icons`, `published_snapshots`, `snapshot_pointers` | /api/admin/icons (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/icons/{iconId}/svg` | 200 | `icons`, `published_snapshots`, `snapshot_pointers` | /api/admin/icons (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/icons/check` | 200 | — | /api/admin/icons (200) | asserted no domain change | stable after read-back | read-only duplicate/preview check |
| POST | `/api/admin/instagram-posts` | 201 | `instagram_posts` | /api/admin/instagram-posts (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/instagram-posts/{postId}` | 200 | `instagram_posts` | /api/admin/instagram-posts/{postId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/instagram-posts/{postId}` | 200 | `instagram_posts` | /api/admin/instagram-posts/{postId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/instagram-posts/{postId}` | 200 | `instagram_posts` | /api/admin/instagram-posts/{postId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/instagram-posts/{postId}` | 200 | `instagram_posts` | /api/admin/instagram-posts/{postId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/instagram-posts/{postId}/status` | 200 | `instagram_posts` | /api/admin/instagram-posts/{postId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/media` | 201 | `media_assets`, `media_assets_metadata`, `media_revisions`, `media_version_files`, `media_versions` | /api/admin/media (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/media/{mediaId}/aliases` | 200 | `media_aliases`, `media_revisions` | /api/admin/media/{mediaId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/media/{mediaId}/placements` | 200 | `media_placements`, `media_revisions` | /api/admin/media/{mediaId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/media/{mediaId}/replace` | 200 | `media_assets_metadata`, `media_revisions`, `media_version_files`, `media_versions` | /api/admin/media/{mediaId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/media/{mediaId}/retire` | 200 | `media_assets_metadata`, `media_revisions` | /api/admin/media/{mediaId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/media/upload` | 503 | — | — | fail-closed, nothing persisted | not run (fail-closed) | Explicit fail-closed: squarespace_not_configured |
| POST | `/api/admin/outlets` | 201 | `outlets` | /api/admin/outlets (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/outlets/{outletId}` | 200 | `outlets` | /api/admin/outlets/{outletId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/outlets/{outletId}` | 200 | `outlets` | /api/admin/outlets/{outletId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/outlets/{outletId}` | 200 | `outlets` | /api/admin/outlets/{outletId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/outlets/{outletId}` | 200 | `outlets` | /api/admin/outlets/{outletId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/policies` | 200 | `policies` | /api/admin/policies (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/policies/{policyId}` | 200 | `policies` | /api/admin/policies/{policyId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/policies/{policyId}` | 200 | `policies` | /api/admin/policies/{policyId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/policies/{policyId}` | 200 | `policies` | /api/admin/policies/{policyId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/policies/{policyId}/assignments` | 201 | `policy_assignments` | /api/admin/policies/{policyId}/assignments (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/policies/{policyId}/assignments/{assignmentId}` | 200 | `policy_assignments` | /api/admin/policies/{policyId}/assignments (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/policies/{policyId}/assignments/{assignmentId}` | 200 | `policy_assignments` | /api/admin/policies/{policyId}/assignments (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/policies/{policyId}/availability` | 200 | `policies`, `policy_availability_locations` | /api/admin/policies/{policyId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/policy-targets/{targetType}/{targetId}/assignments` | 200 | `policy_assignments` | /api/admin/policy-targets/{targetType}/{targetId}/assignments (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/property-editor/locations/{locationId}/publish` | 200 | `content_item_pointers`, `content_items`, `content_revisions`, `content_section_items`, `content_sections`, `location_publications`, `locations`, `published_snapshots`, `snapshot_pointers` | /api/admin/property-editor/locations/{entityId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rate-cards/{rateId}` | 200 | `rate_card_assignments`, `rate_card_configuration`, `rate_cards` | /api/admin/rate-cards/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rate-cards/{rateId}` | 200 | `rate_card_assignments`, `rate_card_configuration`, `rate_cards` | /api/admin/rate-cards/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/rate-cards/{rateId}` | 200 | `rate_card_assignments`, `rate_card_configuration`, `rate_cards` | /api/admin/rate-cards/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/rate-cards/{rateId}` | 200 | `rate_card_assignments`, `rate_cards` | /api/admin/rate-cards/{rateId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rate-cards/artwork/{file}` | 200 | `rate_card_assignments`, `rate_cards` | /api/admin/rate-cards/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rate-cards/artwork/upload` | 200 | `rate_card_assignments`, `rate_cards` | /api/admin/rate-cards/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rates` | 201 | `rates` | /api/admin/rates (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rates/{rateId}` | 200 | `rates` | /api/admin/rates/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/rates/{rateId}` | 200 | `rates` | /api/admin/rates/{rateId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/rates/{rateId}` | 200 | `rate_card_assignments`, `rate_cards`, `rates` | /api/admin/rates/{rateId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rates/{rateId}/geo-targeting` | 200 | `ref_geo_rule_regions`, `ref_geo_rules` | /api/admin/rates/{rateId}/geo-targeting (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/campaigns` | 201 | `recovery_campaigns` | /api/admin/recovery/campaigns (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/recovery/campaigns/{campaignId}` | 200 | `guest_email_deliveries`, `recovery_campaigns` | /api/admin/recovery/campaigns/{campaignId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/recovery/campaigns/{campaignId}` | 200 | `guest_email_deliveries`, `recovery_campaigns` | /api/admin/recovery/campaigns/{campaignId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/recovery/campaigns/{campaignId}` | 200 | `recovery_campaigns` | /api/admin/recovery/campaigns/{campaignId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/carts` | 201 | `booking_carts`, `cart_abandonments` | /api/admin/recovery/carts (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/recovery/carts/{cartId}` | 200 | `booking_cart_rooms`, `booking_carts`, `cart_abandonments` | /api/admin/recovery/carts/{cartId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/recovery/carts/{cartId}` | 200 | `booking_cart_rooms`, `booking_carts`, `cart_abandonments` | /api/admin/recovery/carts/{cartId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/recovery/carts/{cartId}` | 200 | `booking_cart_rooms`, `booking_carts`, `booking_recovery_tokens`, `guest_email_deliveries` | /api/admin/recovery/carts/{cartId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/carts/{cartId}/reservation-link` | 201 | `booking_reservation_links` | /api/admin/recovery/carts/{cartId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/recovery/carts/{cartId}/reservation-link` | 201 | `booking_reservation_links` | /api/admin/recovery/carts/{cartId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/carts/{cartId}/revalidate` | 200 | — | /api/admin/recovery/carts/{cartId} (200) | asserted no domain change | stable after read-back | external Mews revalidation; D1 changed only on successful refresh (COW-217) |
| POST | `/api/admin/recovery/carts/{cartId}/tokens` | 201 | `booking_recovery_tokens` | /api/admin/recovery/carts/{cartId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/recovery/carts/{cartId}/tokens/{tokenId}` | 200 | `booking_recovery_tokens` | /api/admin/recovery/carts/{cartId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/consent` | 201 | `guest_consent_events` | — | status only (no JSON read path) | stable after read-back |  |
| POST | `/api/admin/recovery/contacts` | 201 | `email_captures`, `guest_consent_events`, `guest_contacts`, `guest_sessions` | — | status only (no JSON read path) | stable after read-back |  |
| POST | `/api/admin/recovery/deliveries` | 201 | `guest_email_deliveries` | /api/admin/recovery/deliveries (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/deliveries/{deliveryId}/dispatch` | 200 | `guest_email_deliveries` | /api/admin/recovery/deliveries (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/recovery/redeem` | 409 | — | — | fail-closed, nothing persisted | not run (fail-closed) | Explicit fail-closed: mews_revalidation_failed |
| PATCH | `/api/admin/rooms/{roomId}` | 200 | `room_types` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rooms/{roomId}/amenities` | 200 | `room_type_amenities` | /api/admin/rooms/{roomId}/amenities (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/components` | 201 | `room_components` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/rooms/{roomId}/components/{parentId}/{compId}` | 200 | `room_components` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/hotspots` | 201 | `photo_hotspot_mapping_revisions`, `photo_hotspot_mappings` | /api/admin/rooms/{roomId}/hotspots (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/rooms/{roomId}/hotspots/{mappingId}` | 200 | `photo_hotspot_drafts`, `photo_hotspot_mapping_revisions` | /api/admin/rooms/{roomId}/hotspots (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/rooms/{roomId}/hotspots/{mappingId}` | 200 | `photo_hotspot_deletions`, `photo_hotspot_mapping_revisions` | /api/admin/rooms/{roomId}/hotspots (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/hotspots/apply` | 200 | — | /api/admin/rooms/{roomId}/hotspots (200) | asserted no domain change | stable after read-back | fixture has no changed drafts; URL-only/no-change replacement is a no-op |
| POST | `/api/admin/rooms/{roomId}/hotspots/plan` | 200 | — | /api/admin/rooms/{roomId}/hotspots (200) | asserted no domain change | stable after read-back | read-only geometry preview |
| POST | `/api/admin/rooms/{roomId}/hotspots/publish` | 200 | — | /api/admin/rooms/{roomId}/hotspots (200) | asserted no domain change | stable after read-back | fixture has no staged hotspot drafts; publish is a no-op (only the sentinel fires) |
| POST | `/api/admin/rooms/{roomId}/hotspots/rollback` | 200 | `photo_hotspot_mapping_revisions`, `photo_hotspot_mappings` | /api/admin/rooms/{roomId}/hotspots (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rooms/{roomId}/matching` | 200 | `room_match_profiles` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/mews-category` | 200 | `room_types` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rooms/{roomId}/photos` | 200 | `media_placements` | /api/admin/rooms/{roomId}/photos (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/physical-rooms` | 201 | `rooms` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/rooms/{roomId}/physical-rooms/{unitId}` | 200 | `rooms` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/rooms/{roomId}/policies` | 200 | `policy_assignments` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/publish` | 200 | `room_type_publications` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/rooms/{roomId}/reviews` | 201 | `room_type_reviews` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/rooms/{roomId}/reviews/{reviewId}` | 200 | `room_type_reviews` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/rooms/{roomId}/reviews/{reviewId}` | 200 | `room_type_reviews` | /api/admin/rooms/{roomId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/system-users` | 201 | `system_users` | /api/admin/system-users (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/system-users/{id}` | 200 | `system_users` | /api/admin/system-users (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/system-users/{id}/access` | 200 | `system_user_tenant_access`, `system_user_tenant_permissions` | /api/admin/system-users (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/themes` | 201 | `rate_card_themes`, `ref_themes` | /api/admin/themes (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/themes/{themeId}` | 200 | `rate_card_themes`, `ref_themes` | /api/admin/themes (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/themes/{themeId}` | 200 | `rate_card_themes`, `ref_themes` | /api/admin/themes (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/admin/themes/{themeId}` | 200 | `ref_themes` | /api/admin/themes (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/themes/colors` | 201 | `ref_colors` | /api/admin/themes/colors (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/themes/colors/{code}` | 200 | `rate_card_themes`, `ref_colors` | /api/admin/themes/colors (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/themes/colors/{code}` | 200 | `rate_card_themes`, `ref_colors` | /api/admin/themes/colors (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/themes/font-pairs` | 201 | `ref_font_pairs` | /api/admin/themes/font-pairs (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/themes/fonts` | 201 | `ref_fonts` | /api/admin/themes/fonts (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/admin/themes/fonts/upload` | 201 | — | /api/admin/themes/fonts (200) | asserted no domain change | stable after read-back | stores the font in R2, not D1 |
| POST | `/api/admin/users` | 201 | `user_locations`, `users` | /api/admin/users (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/admin/users/{userId}` | 200 | `users` | /api/admin/users (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/admin/users/{userId}/locations` | 200 | `user_locations`, `users` | /api/admin/users (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/content/editor/items` | 201 | `content_item_pointers`, `content_items`, `content_revisions`, `editorial_entity_links` | /api/content/editor/items (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/content/editor/items/{itemId}` | 200 | `content_item_pointers`, `content_revisions` | /api/content/editor/items/{itemId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/content/editor/items/{itemId}/archive` | 200 | `content_items`, `published_snapshots`, `snapshot_pointers` | /api/content/editor/items/{itemId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/content/editor/items/{itemId}/discard` | 200 | `content_item_pointers`, `content_items`, `content_revisions`, `editorial_entity_links` | /api/content/editor/items/{itemId} (404) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/content/editor/items/{itemId}/metadata` | 200 | `content_items` | /api/content/editor/items/{itemId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/content/editor/items/{itemId}/publish` | 200 | `content_item_pointers`, `content_items`, `content_revisions`, `published_snapshots`, `snapshot_pointers` | /api/content/editor/items/{itemId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/content/editor/items/{itemId}/rollback` | 200 | `content_item_pointers`, `content_items`, `content_revisions`, `published_snapshots`, `snapshot_pointers` | /api/content/editor/items/{itemId} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/content/events/preview` | 200 | — | /api/content/events (200) | asserted no domain change | stable after read-back | read-only occurrence preview |
| POST | `/api/content/snapshots` | 200 | `published_snapshots`, `snapshot_pointers` | /api/content/snapshots/{collection} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/content/snapshots/rollback` | 200 | — | /api/content/snapshots/{collection} (200) | asserted no domain change | stable after read-back | no previous version exists in the fixture (single snapshot) |
| POST | `/api/themes` | 201 | `custom_theme_revisions`, `custom_themes` | /api/themes (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PATCH | `/api/themes/{id}` | 200 | `custom_themes` | /api/themes/{id} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| PUT | `/api/themes/{id}/draft` | 200 | `custom_theme_revisions`, `custom_themes` | /api/themes/{id} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| DELETE | `/api/themes/{id}/draft` | 200 | `custom_themes` | /api/themes/{id} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/themes/{id}/publish` | 200 | `custom_themes` | /api/themes/{id} (200) | read-back differs from pre-write baseline | stable after read-back |  |
| POST | `/api/themes/{id}/revalidate` | 200 | — | /api/themes/{id} (200) | asserted no domain change | stable after read-back | revalidates cached CSS only |
| POST | `/api/themes/{id}/rollback` | 200 | `custom_theme_revisions`, `custom_themes` | /api/themes/{id} (200) | read-back differs from pre-write baseline | stable after read-back |  |

## Failure atomicity and cross-boundary checks

Failure atomicity, cross-tenant reads/writes and published/draft isolation are asserted in `tests/d1ApiAudit.test.ts`. Malformed or unauthorized requests leave canonical tables unchanged, cross-tenant rows are neither read nor written, and an injected mid-batch trigger failure rolls back earlier statements in the same batch.

## Exact domain-specific evidence

These suites carry exact target table/key/value and field-level read/write assertions that complement this structural matrix:

- `tests/d1ApiAudit.test.ts` — icon/feature persistence, Wordsmith tenant/property overrides and inherit clearing, failure atomicity, injected mid-batch rollback, cross-tenant read/write denial, draft/publish isolation
- `tests/iconRegistry.test.ts, tests/iconRegistryPanel.test.ts` — icon registry status/scope/links and SVG replacement
- `tests/appCopy.test.ts, tests/wordsmithCatalogIntegration.test.ts` — Wordsmith catalog metadata, inheritance, limits, write/read-back
- `tests/roomAmenitiesAdmin.test.ts, tests/roomsEditorLifecycle.test.ts` — room amenities/policies replacement, ordering, exclusion and atomic rollback
- `tests/outletsEventsActivitiesLifecycle.test.ts` — outlets, activities, events, assignments, slug conflicts and scoping
- `tests/ratesAndRateCardsLifecycle.test.ts, tests/themesTypographyLifecycle.test.ts` — rates, rate cards, themes/typography persistence
- `tests/mediaLibraryLifecycle.test.ts, tests/publishedHotspots.test.ts, tests/publishedGalleriesGuest.test.ts` — media registry lifecycle and published gallery/hotspot reads
- `tests/contentEditorPublishing.test.ts, tests/editorialPublicationState.test.ts` — editorial drafts, publication and rollback state

## Known gaps

- **Field-level coverage remains partial.** The generic mutation audit proves a domain table changed and a baseline GET changed, but does not require an explicit target key/value mapping for every operation. The summary string reads are presence checks, not path/field correspondence. COW-215 stays open until remaining field-level assertions are migrated or added.
- External-provider operations (configured Squarespace uploads, live Mews redemption validation) remain tracked under COW-217; this matrix records their credential-less fail-closed behaviour only.
- `POST /api/admin/site-settings` does not exist as a standalone route; site settings are written through `PUT /api/admin/app-settings/{settingKey}` and `PATCH /api/content/editor/items/{itemId}`.
