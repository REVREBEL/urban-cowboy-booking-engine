# COW-150 — Locations and Buildings editors: evidence and decision packet

**Status:** pre-implementation evidence packet (brief §9). No code or schema is changed by this document alone.
**Date:** 2026-12-13. **Source baseline:** 2026-11-15 Webflow export (4 Locations, 9 Buildings), recheck live before cutover.
**Dependencies (Done in Linear):** COW-147 Media Library, COW-148 Icon Library, COW-149 Shared editorial drafts/publication/audit.

This packet reconciles the source evidence in `docs/generated/schema-coverage-20261202/` against the deployed D1 schema (migrations 0001–0009) and the approved target decisions (schema-decisions D01–D10, database-decision-log COPY-01/02/03, BUILD-01/02, MEDIA-01). Where the brief and the deployed schema disagree, the disagreement is recorded as an exception or an owner decision — never silently resolved.

---

## 1. Field-level source-to-D1 crosswalk

### 1.1 Locations (4 rows) — Webflow → `locations` table

Source: `source-field-accountability.csv` (Locations block) + `implemented-field-mappings.json` + `webflow-live-field-definitions.json`.

| Webflow field | Type | Populated | D1 target (`locations.*`) | Status |
|---|---|---:|---|---|
| `id` | — | 4/4 | `id` | value_verified |
| `name` | PlainText | 4/4 | `name` | value_verified |
| `slug` | PlainText | 4/4 | `slug` | value_verified |
| `full-location-name` | PlainText | 4/4 | `full_name` (0006) | value_verified |
| `short-location-name` | PlainText | 4/4 | `short_name` (0006) | value_verified |
| `street-address-line-1` | PlainText | 1/4 | `address_line_1` (0006) | value_verified |
| `street-address-line-2` | PlainText | 0/4 | `address_line_2` (0006) | value_verified (empty = NULL) |
| `city` | PlainText | 3/4 | `city` (0006) | value_verified |
| `state` | PlainText | 2/4 | `state` (0006) | value_verified |
| `postal-code` | PlainText | 1/4 | `postal_code` (0006) | value_verified |
| `primary-phone` | Phone | 1/4 | `primary_phone` (0006) | value_verified |
| `front-desk-operations-emails` | Email | 0/4 | `front_desk_operations_emails` (0006) | value_verified; **single Email field despite plural label** — do not convert to a collection without live cardinality proof (§2.6 exception) |
| `reservations-email` | Email | 0/4 | `reservations_email` (0006) | value_verified |
| `sales-email` | Email | 0/4 | `sales_email` (0006) | value_verified |
| `general-email` | Email | 1/4 | `general_email` (0006) | value_verified |
| `website` | Link | 3/4 | `website` (0006) | value_verified |
| `instagram` | Link | 2/4 | `instagram` (0006) | value_verified |
| `instagram-handle` | PlainText | 1/4 | `instagram_handle` (0006) | value_verified |
| `facebook` | Link | 0/4 | `facebook` (0006) | value_verified |
| `trip-advisor` | Link | 1/4 | `tripadvisor_url` (0006) | value_verified |
| `youtube` | Link | 0/4 | `youtube` (0006) | value_verified |
| `short-description` | PlainText (rich) | 3/4 | `short_description` (0006) | value_verified |
| `long-description` | PlainText (rich) | 4/4 | `long_description` (0006) | value_verified |
| `location-details` | PlainText (rich) | 1/4 | `location_details` (0006) | value_verified |
| `google-maps-link` | Link | 1/4 | `google_maps_url` (0006) | value_verified |
| `privacy-policy` | Link | 0/4 | `privacy_policy` (0006) | value_verified; **external URL only — never scrape/copy (brief §3)** |
| `terms-conditions` | Link | 0/4 | `terms_conditions` (0006) | value_verified; external URL only |
| `accessibility` | Link | 0/4 | `accessibility` (0006) | value_verified; external URL only |
| `hero-image` | Image | 1/4 | `media_source_references` (staged) → **`media_placements` (target_table=`locations`, placement_type=`hero`)** | source_staged — canonical placement pending |
| `enable-demo-engine` | Switch | 4/4 | `content_revisions.payload_json:site_settings.enableDemoEngine` | **configuration_difference** — all 4 IDs flagged; do NOT overwrite safe defaults (brief §4) |
| `production-layout` | Option | 1/4 | `site_settings.productionLayout` | value_verified |
| `demo-layout` | Option | 1/4 | `site_settings.demoLayout` | value_verified |
| `enable-feature-section` | Switch | 1/4 | `site_settings.enableFeatureSection` | value_verified |
| `enable-event-dates-quick-selection` | Switch | 0/4 | `site_settings.enableEventDatesQuickSelection` | **configuration_difference** (1 ID) |
| `feature-headline-1..3` / `feature-paragraph-1..3` | PlainText | 1/4 each | `content_revisions.payload_json:location_feature[N]` via `content_items(kind='location_feature')` + `content_sections` (COPY-02/03) | value_verified (draft Catskills pairs) |
| `feature-icon-1..3` | Image | 1/4 each | `media_source_references` (staged) → **`media_placements` (`locations`, `icon`, order 1–3)** | source_staged |
| `isDraft` / `isArchived` | — | 4/4 | `location_publications.status` (0001) | value_verified; no draft locations in export |
| `cmsLocaleId`, `createdOn`, `lastUpdated`, `lastPublished` | metadata | 4/4 | — (provenance only) | metadata_retention_decision |

**Disposition:** every profile field already has a `locations` column (migration 0006, apply-once). The missing pieces are (a) the draft/publish editor path, (b) canonical media placements for hero/feature-icons, and (c) the D1 guest adapter. The columns alone do not prove production rows exist — that is the §3 comparison below.

### 1.2 Buildings (9 rows) — Webflow → `buildings` table

| Webflow field | Type | Populated | D1 target (`buildings.*`) | Status |
|---|---|---:|---|---|
| `id` | — | 9/9 | `id` | value_verified |
| `name` | PlainText, required | 9/9 | `name` | **value_mismatch — 1 ID (`6abd3c85d823085f80ebb4d0`)** → exception E-B2 |
| `slug` | PlainText, required | 9/9 | `slug` | value_verified |
| `location` | Reference → Locations | 9/9 | `location_id` | value_verified; prove same-tenant resolution (brief §5) |
| `subheadline` | PlainText | 8/9 | `subheadline` (0001) | value_verified |
| `short-description` | PlainText | 4/9 | `short_description` (0001) | value_verified |
| `long-description` | PlainText | 9/9 | `long_description` (0001) | value_verified |
| `feature-benefits` | PlainText | 6/9 | `feature_benefits` (0001) | value_verified |
| `sort` | Number | 2/9 | `sort_order` | **value_mismatch — 7 IDs** → exception E-B1 |
| `exterior-building-image` | Image | 5/9 | staged → **`media_placements` (`buildings`, `hero`)** | canonical placement pending (see §3.3 BUILD-02 conflict) |
| `multi-image` | Image (multi) | 3/9 | staged → **`media_placements` (`buildings`, `gallery`, ordered)** | canonical placement pending |
| `svg-icon` | Image | 0/9 | staged → **`media_placements` (`buildings`, `icon`)** | source_staged; empty in export |
| `policy-2` | MultiReference → Amenities | 4/9 | **`room_type_policies.policy_id` (target)** | **source_preserved_policy_conflict** → exception E-B3; BUILD-01 forbids building-level assignments |
| `isDraft` / `isArchived` | — | 9/9 | `buildings.status` | value_verified; editorial status ≠ operational flags |
| `cmsLocaleId`, timestamps | metadata | 9/9 | — | metadata_retention_decision |

Room-to-building relationships (22) are preserved via `room_types.building_id` and the `room_type_group_buildings` junction (migration 0007); BUILD-01 preview retained all 22.

---

## 2. Exception register

| ID | Exception | Evidence | Disposition in COW-150 |
|---|---|---|---|
| E-B1 | Building `sort`: 7/9 mismatches (only 2 populated) | accountability CSV line 52; IDs `6abd4ab2…`, `6abd3eb0…`, `6abd3e2f…`, `6abd3dd4…`, `6abd3db6…`, `6abd3d80…`, `6abd3d57…` | Preserve source values verbatim in `sort_order`; mismatches stay visible for reconciliation — do not renumber. Recorded in crosswalk; owner confirms ordering before any guest sort change. |
| E-B2 | Building `name` mismatch (1/9) | accountability line 54; ID `6abd3c85d823085f80ebb4d0` (Walden Haus) | Preserve source name; flag for owner — likely a stale D1/seed value. Name-resolved selectors must show the canonical D1 name or “Name unavailable” + raw key, never invent. |
| E-B3 | Building `policy-2`: 4/9 refs to Amenities collection, classified `source_preserved_policy_conflict` | accountability line 53; brief §3 | **No building-level policy assignments (BUILD-01).** Inventory each referenced Amenity item; map through room types in that building only; leave unresolved refs visible with raw source key. Owner: COW-157 owns policy definitions/assignments (D04). |
| E-L1 | `locations.mews_hotel_id` NULL for all 4 | source-system-audit §3/F-01; brief §9.2 | Unresolved Mews hotel IDs stay NULL. Never infer from filename/slug. Owner decision OD-3 below. Property→Mews-config binding stays env-owned (§7.3 of runtime inventory). |
| E-L2 | Empty legal/contact fields (privacy/terms/accessibility 0/4; most contacts 0–1/4) | accountability lines 132–148 | Blanks remain NULL. Legal links are external URLs — do not manufacture policy records or scrape pages. Empty ≠ missing column. |
| E-L3 | `enable-demo-engine` configuration_difference (4/4) + `enable-event-dates-quick-selection` (1/4) | accountability lines 149, 160 | Compare against current published/working `site_settings` revisions (§3); do not overwrite safe defaults or enable demo/feature experiences from legacy values. Each difference needs explicit approval (OD-4). |
| E-M1 | Media staged, not placed: location hero (1/4), feature icons (1/4 each), building exterior (5/9), multi-image (3/9), svg-icon (0/9) | accountability lines 311–314 + Buildings block | Register stable media identity + aliases + typed placements via COW-147; preserve Webflow CDN URLs verbatim (D05). Missing/ambiguous stays unresolved — never infer from filename similarity. No byte upload/rehosting (OD-5). |
| E-M2 | BUILD-02 `buildings.image_media_asset_id` (0001 direct FK + triggers) vs approved D05 `media_placements` | database-decision-log BUILD-02; migrations 0001 lines 554, 1423–1427 | **Two competing authorities.** COW-150 treats `media_placements` as canonical (D05) and the direct FK as legacy preview. Migration 0010 (§5) deprecates direct-FK reliance for new writes; existing FK values are backfilled into placements, then the column is left read-only pending a later contract migration. Owner confirms (OD-2). |
| E-P1 | Publication state: locations use sidecar `location_publications`; buildings use inline `buildings.status`; neither has a COW-149 editor kind yet | migrations 0001 lines 357–370, 554; `editor-contracts.ts` EDITOR_KINDS | COW-150 adds `location_profile` + `building_content` kinds bound via `editorial_entity_links(location_id/building_id)` and write-throughs that materialize the sidecar/inline status atomically (§5). Guest reads filter draft/archived. |
| E-R1 | `front-desk-operations-emails` plural label, singular Email type | webflow field definitions; brief §2 | Keep single-value `front_desk_operations_emails` TEXT column. Verify live cardinality before any multi-value model (OD-1). |

---

## 3. Deployed-schema vs approved-target comparison

Authorities (schema-decisions.md): production D1 + its eight immutable migrations govern the running app; v12 is the approved future target. Candidate DDL is **never** applied wholesale (D01). The table below distinguishes production, merged migrations, candidate DDL, and local-only previews.

| Object | Production / merged (0001–0009) | Approved target (v12 / D01–D10) | Local preview only | COW-150 action |
|---|---|---|---|---|
| `locations` profile columns | 0006 apply-once adds 24 nullable columns (§1.1) | Direct fields on `locations` (M4 D01 question — see OD-1) | — | **No new columns.** Editor writes through COW-149 (§5). |
| `locations.location_publications` | 0001 sidecar (tenant_id, location_id, status, state_source) | Retained pattern (editorial overlay) | — | Write-through updates status on publish/archive atomically. |
| `buildings` editorial + `status` | 0001 inline columns | BUILD-01 fields approved | BUILD-01 local preview (9 rows matched) | Editor write-through; status stays inline for COW-150 (no sidecar migration). |
| `buildings.image_media_asset_id` | 0001 FK + 3 triggers | **D05: typed `media_placements`** | BUILD-02 preview | E-M2: placements canonical; FK backfilled, then legacy (OD-2). |
| `media_placements` | 0001 (target_table/target_id/placement_type/display_order; types gallery/hero/icon/hotspot/document) | D05 typed targets, exactly one, tenant+property scope | — | Add location/building placements; **no new placement types needed** (hero/icon/gallery cover all roles). Server derives scope; one target per row. |
| `editorial_entity_links` | 0009 (location_id, building_id owners; kind CHECK limited to 12 kinds) | D06: typed ownership, CAS, atomic batch | — | Kinds `location_profile`/`building_content` need a **forward CHECK-relaxation migration** (SQLite table-rebuild) + Zod EDITOR_KINDS entries (§5.1). |
| `content_items/revisions/pointers` | 0001 + COW-149 service (`worker/content-editor.ts`) | D06 candidate `working_revision_id` | — | Reuse as-is; do not recreate revision/pointer/snapshot/audit logic. |
| `content_sections` (feature copy) | 0001 (settings_content_id + setting_key) | COPY-03 approved | COPY-02/03 local previews (3 Catskills drafts) | Feature headline/paragraph/icon placement edits ride the existing section link; `enableFeatureSection` stays a site-settings key (§4). |
| `policies` / assignments | 0004 + D04 model | D04: one level per definition; unknown ≠ global | POL-02 local preview | **Out of COW-150 scope** except preserving E-B3 refs (COW-157 owns). |
| Candidate v12 DDL (103–106 tables) | Not applied | Successor candidate (D01) | v10/v11/v12 review DBs | **Not applied.** COW-150 migrations are additive from 0010 only. |

Migration inventory (merged, immutable): `0001_baseline` (apply-once), `0002_rate_card_theme_fields`, `0003_rate_geo_targets`, `0004_policy_and_mews_collections`, `0005_boolean_constraints`, `0006_schema_field_coverage` (apply-once), `0007_accommodation_domain`, `0008_source_metadata_reconciliation`, `0009_editorial_entity_links`. Forward numbering starts at **0010** (D01). Runner rules (W2.1 §6): every migration replays twice with FKs on (`npm run d1:migrate:check`); new statements must be idempotent — so additive `CREATE TABLE/INDEX IF NOT EXISTS` or `ALTER … ADD COLUMN` only in **apply-once** files, exactly as 0006 does. The 0009 kind-CHECK relaxation therefore ships as its own apply-once rebuild migration (§5.1).

---

## 4. Relationship diagram / ownership crosswalk

```
tenants (tenant_id)
  └─ locations (tenant_id, id)                      [property root; UNIQUE(tenant_id, slug)]
       ├─ location_publications (tenant_id, location_id) → locations   [publication sidecar]
       ├─ buildings (tenant_id, location_id, id)   [UNIQUE triple, 0007; FK → locations(tenant_id,id)]
       │    ├─ room_types.building_id → buildings(id)   [22 links preserved]
       │    ├─ room_type_group_buildings (tenant_id, location_id, group_id, building_id)
       │    │      → room_type_groups(tenant_id,location_id,id) AND → buildings(tenant_id,location_id,id)
       │    └─ media_placements (target_table='buildings', target_id=building)  [hero / gallery / icon]
       ├─ room_types (tenant_id, location_id, id)
       │    └─ room_type_group_memberships (tenant_id, location_id, room_type_id→group_id)
       ├─ content_items (kind='location_feature', location_id) ── content_sections ── site_settings item
       │    └─ editorial_entity_links (location_id owner) ── content_revisions (payload_json)
       ├─ media_placements (target_table='locations', target_id=location)  [hero; icon ×3 ordered]
       ├─ site_settings content item (kind='site_settings')  [5 switches/layouts; enableFeatureSection key]
       └─ editorial_entity_links (location_id / building_id owners) ── content_items(revisions, pointers)
policies (D04: one level global|property|room_type|rate) ── policy_assignments ── room_types/rates
       ▲ building policy-2 refs (E-B3) map here ONLY through room types in the building — never buildings
media_assets (tenant_id, id; location_id NULL = tenant-wide)
       └─ media_placements ── exactly one typed target; property asset ⇒ same-property target only (D05)
```

Enforcement rules (brief §7, D05/D06):
- Composite FKs/unique keys on every property-scoped edge; cross-tenant and cross-property references rejected at DB **and** API (stale IDs submitted directly must fail).
- Physical `buildings` ≠ guest-facing `room_type_groups` (D02 groups may span buildings; a room type has one group + one class).
- Selectors resolve canonical names from the scoped target row; unresolvable refs render **“Name unavailable” + raw key** in diagnostic metadata — never invented labels, never silently dropped (D07).
- Feature copy stays property-specific (`kind='location_feature'`) linked to its `site_settings` item via `content_sections`; the enable switch is not duplicated.

---

## 5. Proposed editor / API layout and typed contracts

### 5.1 What is direct vs versioned (brief §9.5)

| Concern | Home | Rationale |
|---|---|---|
| Location identity/address/contact/social/editorial/legal URLs | **Direct structured columns on `locations`** (0006), edited through a versioned editor document | COPY/BUILD pattern: structured entity + versioned payload, write-through materializes columns on publish |
| Building editorial (`subheadline`, descriptions, `feature_benefits`, `status`, `sort_order`) | **Direct columns on `buildings`**, same pattern | BUILD-01 approved fields |
| Publication state | `location_publications.status` / `buildings.status` | Draft edits never mutate guest-visible canonical state (COW-149) |
| Media (hero, exterior, gallery, icons) | **`media_placements`** (COW-147) | D05 canonical; URLs mutable, identity stable |
| Feature headline/paragraph copy | **`content_items(kind='location_feature')`** revisions | COPY-02/03; property-specific, linked via `content_sections` |
| Switches/layouts (`enableDemoEngine`, `productionLayout`, `demoLayout`, `enableFeatureSection`, `enableEventDatesQuickSelection`) | **`site_settings` revision** (existing) | COPY-01/02; configuration_difference guard (E-L3) |
| Policies | **COW-157 (`policies`/`policy_assignments`)** | D04; building refs reconciled via room types (E-B3) |

### 5.2 Editor kinds (COW-149 reuse — no new revision machinery)

Add two kinds to `EDITOR_KINDS` + `EDITOR_KIND_OWNER_COLUMN` (`location_profile`→`locationId`, `building_content`→`buildingId`), Zod payload schemas in `src/types/editor-contracts.ts`, and write-through helpers in `worker/` mirroring `amenityWriteThrough`/`galleryWriteThrough`:

- `location_profile` payload: the 24 profile fields (§1.1, excluding config/media) as nullable trimmed strings; URL fields validated as `https?://` or empty (mirrors `safeUrl` in locations.ts); phone/email kept as text (source types Phone/Email, no invented normalisation).
- `building_content` payload: `name`, `slug`, `subheadline`, `shortDescription`, `longDescription`, `featureBenefits`, `sortOrder`, `status` (published/draft/archived).

Write-through on publish (single D1 batch: canonical update + revision + pointer + snapshot + audit, D06 atomicity):
`locations` columns (+ `location_publications.status`, `state_source='editor'`) / `buildings` columns. Archive deactivates the canonical projection (status=`archived`; guest queries filter it) — not a flag flip alone. Rollback repoints the retained snapshot and reconciles the projection in one operation. Stale `expectedRevisionId` writes rejected (existing `saveDraftSchema` CAS).

**Migration 0010 (apply-once)** — the only structural change COW-150 needs:
1. Rebuild `editorial_entity_links` with the kind CHECK extended by `location_profile`, `building_content` (SQLite cannot ALTER a CHECK; 0009 is forward-only, so 0010 creates the replacement table, copies rows with FK checks, swaps names — rehearsed on a disposable D1 per D01). No column changes.
2. `CREATE UNIQUE INDEX IF NOT EXISTS` guards already present (0007) are re-asserted idempotently; no other DDL. All other COW-150 data work is backfill INSERTs (idempotent `INSERT … SELECT … WHERE NOT EXISTS`) for media placements from `media_source_references`, in the same apply-once file or a follow-up backfill script — rehearsed, never in the migration runner's twice-applied path.

### 5.3 APIs (all server-side authorized; UI is not a boundary)

Admin (new, `worker/content-editor.ts` routing + `worker/index.ts` registration, Access admin/viewer via existing `authorizeScopedRequest`):
- `POST /api/content/editor/items` (kind=`location_profile`|``building_content``, entityLink={locationId|buildingId}) — create draft
- `GET /api/content/editor/items/:id`, `POST …/drafts` (save, CAS), `POST …/publish`, `POST …/rollback`, `POST …/archive`, `POST …/discard` — existing COW-149 endpoints, new kinds only
- `GET /api/admin/properties/:locationId/media` + placement create/reorder via COW-147 media-admin patterns (hero/icon/gallery, ordered) — property-scoped, tenant+location enforced server-side
- `GET /api/admin/references` — **extend** existing `listAdminReferences` (`worker/property-access.ts`) with buildings + locations (name-resolved; “Name unavailable” + raw key) for selectors

Guest (same-shaped adapters per runtime inventory §4; Webflow stays the live public source until explicit cutover approval — brief §8):
- `GET /api/content/locations` → D1 adapter behind `CONTENT_SOURCE_LOCATIONS` (webflow|shadow|d1), published-only (`location_publications.status='published'`, joins profile columns + site-settings + feature content + hero/icon placement URLs resolved from media versions — URLs preserved verbatim)
- `GET /api/content/buildings` → D1 adapter behind `CONTENT_SOURCE_BUILDINGS`, published-only (`buildings.status='published'`), prose from columns, `policy[]` resolved **through room types** (E-B3) — never from a building assignment; response shape `{buildings, generatedAt, stale}` unchanged
- Mews untouched: no ARI/price/restriction fields enter either contract (§7 authority proof).

### 5.4 Selectors

Building→location, room-type→building/group, and media selectors load via `/api/admin/references` (scoped) and render canonical names; unresolved IDs show “Name unavailable” + raw key (D07). Persisted values are always stable IDs.

---

## 6. Owner decisions genuinely required (brief §9.6)

Only questions that cannot be answered from Webflow, the repo, D1, or existing contracts. Each has evidence, options, and a recommended default — COW-150 implements the default unless the owner chooses otherwise.

| ID | Decision | Evidence | Options | Recommended default |
|---|---|---|---|---|
| OD-1 | **D01 profile shape:** keep public profile fields directly on `locations` vs split contacts/social/legal into separate versioned structures | Brief §2; 0006 already adds 24 columns; contacts are public business data, not guest PII (source-audit §4) | (a) Direct columns + versioned editor doc (write-through) · (b) Split tables now | **(a)** — columns exist, no demonstrated need for a contact/legal-document model; splitting is a later migration if a second consumer appears (D01). Also settles E-R1: `front_desk_operations_emails` stays single-value. |
| OD-2 | **Building image authority:** retire `buildings.image_media_asset_id` in favour of `media_placements` | E-M2 (0001 FK+triggers vs D05) | (a) Placements canonical; FK backfilled then legacy/read-only · (b) Keep direct FK as authority | **(a)** per D05 — one authority; avoids drift between the two. Triggers stay until a contract migration removes them after parity. |
| OD-3 | **Mews hotel IDs (E-L1):** confirm per-location `mews_hotel_id` mapping | F-01; all 4 NULL; binding is env-owned today (runtime inventory §7.3) | (a) Leave NULL; editor shows “unresolved” · (b) Owner supplies 4 mappings for backfill | **(a) for COW-150** — no guessing; backfill only from an owner-supplied crosswalk. No API/config behaviour changes either way. |
| OD-4 | **Configuration differences (E-L3):** `enable-demo-engine` (4/4) and one `enable-event-dates-quick-selection` differ from current `site_settings` | Accountability lines 149/160, `configuration_difference` | (a) Keep current published/working values; surface diffs read-only · (b) Adopt legacy Webflow values | **(a)** — brief §4 forbids silently enabling demo/feature behaviour; diffs listed in the editor for explicit per-field approval. |
| OD-5 | **Permanent image storage:** provider choice deferred by client; building/location media audit | Brief §6 binding direction; COW-35 canceled | (a) Register URL-backed assets/aliases/placements now; no byte upload · (b) Block on storage decision | **(a)** — COW-147 model already supports URL-as-source-reference; storage migration later touches URLs/aliases only, never placement identity (D05). |
| OD-6 | **Building `sort` (E-B1) + name (E-B2) reconciliation** | 7 sort mismatches; 1 name mismatch (Walden) | (a) Preserve source verbatim; owner fixes in editor · (b) Auto-renumber/rename | **(a)** — source exceptions are evidence, not errors to overwrite. Guest ordering unchanged until owner edits. |

No other owner input is needed: field mappings, scope enforcement, publication behaviour, media placement types, and the policy boundary are all determined by the cited decisions (D04–D08, COPY-01/02/03, BUILD-01/02, MEDIA-01).

---

## 7. Acceptance evidence mapping (brief §10 → implementation)

| Status | Brief criterion | Where proved |
|---|---|---|
| **Open evidence requirement** | 4 locations + 9 buildings reconcile by stable source ID incl. blanks/exceptions/publication | §1 crosswalk and aggregate seed reconciliation are complete; the live Webflow collection/record recheck remains required before cutover and must prove field-by-field source-ID/value equality for all 4 locations and 9 buildings. The current seed suite verifies counts, provenance and integrity, not that full field-level equality. |
| **Done** | Cross-tenant/cross-property CRUD + associations rejected (API + DB) | Migration 0007 composite FKs + 0010 composite owner FKs, scope triggers and unique reverse-owner indexes; API tests for restricted principals, scope mismatch and direct-SQL bypasses |
| **Done** | Building cannot reference location/room outside its property | Composite FK `(tenant_id,location_id,id)` (0007) + 0010 scope triggers on `content_items.location_id` and owner links |
| **Done** | Room-to-building links intact (22); D02 groups may span buildings | 0007 junction seeds; additive `buildingGroups` guest contract preserves every association while legacy `buildings` stays single-valued |
| **Done** | Draft ≠ guest; publish/rollback/archive atomic; stale/concurrent safe | COW-149 service reuse; publish/rollback CAS assertion aborts the whole batch on stale status/current/working pointer (409, no partial writes); interleaving tests |
| **Done** | Feature content property-specific + linked to setting; config diffs don't change behaviour | COPY-03 `content_sections.settings_content_id` → `content_section_items`; linked/unlinked regression; E-L3 read-only diff (OD-4) |
| **Done** | Building policy refs preserved, mapped via room types only | E-B3 inventory; adapter resolves `policy[]` through published room types only; no building assignment written |
| **Done** | Guest contracts + Webflow fallback compatible until cutover | Runtime-inventory §4 shapes preserved (additive field only); `CONTENT_SOURCE_*` flags default `webflow` |
| **Deferred (COW-170)** | Webflow URLs verbatim; media role/order/aliases/scope survive; no rehosting | COW-147 registry (source URL retained, OD-5) is in place; editor payload fields, publish write-through and building guest projection are approved follow-up work in [COW-170](https://linear.app/revrebel/issue/COW-170) |
| **Deferred (COW-169)** | Name-resolved Admin Portal building selector/editor | Worker + `reference-data.ts` `buildings` domain done; the Admin Portal screen/selector is approved follow-up work in [COW-169](https://linear.app/revrebel/issue/COW-169) |

**Completion gate restated:** COW-150's reconciliation (§§1–2), property-scope enforcement (§4), publication parity and publication safety (§§5, 7) are covered here. The media placement integration (COW-170) and Admin Portal editor/selector (COW-169) were explicitly split into owner-approved follow-ups after PR review; they are not silently dropped. Do not represent this PR as satisfying those two criteria.

## 8. PR #566 review round 3 — scope decisions (2026-12-14)

Owner decisions on the remaining review findings:

- **D02 multiplicity:** guest response gains the additive `buildingGroups` map (`Partial<Record<RoomTypeGroupKey, BuildingCms[]>>`). Every group→building association is preserved by both the D1 and Webflow adapters. The legacy `buildings` map remains single-valued for existing consumers (first by `sort_order`), so no consumer breaks and no relationship is discarded.
- **Media placements:** deferred to [COW-170](https://linear.app/revrebel/issue/COW-170) with owner approval. The payload/write-through/guest-projection work must not be treated as part of this PR's acceptance.
- **Admin Portal UI:** the `buildings` reference domain is wired in `admin-app/lib/reference-data.ts`; form/selector work is deferred to [COW-169](https://linear.app/revrebel/issue/COW-169) with owner approval.
- **Live reconciliation:** aggregate seed counts/provenance/integrity pass, but the field-by-field live Webflow recheck for all 4 locations and 9 buildings remains an open cutover evidence requirement. Do not treat this PR as closing that requirement or COW-150.
