> **Superseded:** See [M4 owner feedback v4](../m4-owner-feedback-v4/README.md) for the current rate/card separation and upload path design.

# M4 — Owner feedback v3: system-owned reference data

Current review-only, trigger-free schema proposal with global system reference seeds populated. This supersedes owner-feedback v2. It contains no tenant or property records and does not alter Cloudflare D1 or the current DbGate review database.

## Owner-approved schema decisions carried forward

- Remove `publication_state_source`, `publication_source_snapshot_date` and `publication_updated_at` from both `locations` and `room_types`. Current editorial state remains in `status`; general record modification remains in `updated_at`. All six removals are recorded in `previous-column-dispositions.csv`.
- Rename `rate_card_themes` to `ref_themes`; keep reusable palette, font-pair, button and border references there. `ref_themes` is tenant-scoped with primary key `(tenant_id, code)`. Remove six legacy flat typography fields and rate-specific overlay/default flags. Typography is owned by `ref_fonts` and `ref_font_pairs`.
- Keep `default_card` and theme selection independent. `default_card` selects the default offer card. `rates.theme_id` is an optional explicit theme override. `rates.is_default_theme` identifies the tenant-wide fallback-theme source row; that row must have a non-null `theme_id`, and a partial unique index permits at most one per tenant. Theme resolution is `COALESCE(card.theme_id, default_theme.theme_id)`.
- Move desktop and mobile overlay positions to `rates`, required and defaulted to `normal`, referencing `ref_overlay_positions.code` (`low`, `normal`, `high`).
- Rename `rate_geo_rules` to `ref_geo_rules` and `rate_geo_rule_regions` to `ref_geo_rule_regions`. These remain rate assignment/configuration tables, not master lookup vocabularies.
- Rename `room_type_reviews` to `reviews`; reviews are property-scoped and may optionally reference a room type belonging to that same property and tenant. Status is required, draft default.

## DB-06 — System-owned reference data

Every master reference vocabulary has `is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1))`. This is a row-level ownership flag: `1` means application/seed-owned; `0` means not system-owned and normal authorized management follows the table's global or tenant scope. The 19 covered tables are listed in `seeds/reference-data-manifest.json`. The two `ref_geo_*` assignment tables are explicit exceptions and do not carry the flag.

The manifest tracks table scope, initialization stage, user-facing classification, seed requirement, definition status and exact system-owned records. Global seeds run after schema creation. Tenant-scoped seeds run only after the tenant row exists. The seed runner is idempotent, explicitly sets `is_system_owned=1`, updates only rows already system-owned, and refuses to overwrite a colliding non-system-owned record.

Six seed definitions are complete. `ref_policy_types` contains three internal tenant-level values (`property`, `room_type`, `rate`) and is populated for each tenant after tenant creation. Five global vocabularies are seeded after schema creation: `ref_border_styles` (`none`, `single`, `double`), `ref_button_styles` (`filled`, `outline`), `ref_overlay_positions` (`low`, `normal`, `high`), `ref_time_units` (`hours`, `days`) and `ref_geo_regions` (the five previously constrained regions). These values are grounded in existing TypeScript unions, prior schema constraints and the approved overlay options. The remaining 13 master reference tables still need seed-requirement, visibility and record classification.

The audit checks manifest/schema coverage, the Boolean column contract, missing expected rows, incorrect ownership, value drift, unexpected system-owned records and unregistered `ref_*` tables. It also emits a consolidated list and per-table count of all system-owned record keys. The candidate includes 15 global system-owned reference records. It has no tenants, so the three policy-type tenant seeds are correctly deferred. The audit reports 13 pending seed definitions and `pass_with_pending_review`; strict acceptance remains blocked until those definitions are resolved.

Commands and usage: see [`seeds/README.md`](../../../../seeds/README.md). Audit output: `reference-seed-audit.json`.

## Structural corrections retained

- Analytics uses the stronger tenant/property/session/cart FK with `ON DELETE CASCADE`; redundant three-column cart FK removed.
- Reference vocabularies are the authority for expandable features and regions; duplicate hardcoded CHECK lists removed.
- Master reference primary keys use `code`; tenant-scoped keys use `(tenant_id, code)`.
- Nullable typed-owner indexes are partial; redundant editorial indexes removed; global content slug uniqueness preserved.
- Tenant-first PK on `room_type_amenities`; draft defaults for buildings, outlets and reviews.
- `updated_at TEXT NOT NULL DEFAULT (datetime('now'))` standardized across 86 mutable tables; 12 append-only/immutable evidence tables are exempt.

## Validation

98 tables, 1,015 columns, 218 foreign keys, 355 indexes, 10 views, zero triggers. All 959 prior M4 columns are dispositioned: 953 retained/mapped and six explicitly removed. All 322 source fields retain verified physical destinations. Nineteen master reference tables carry the constrained ownership flag; two rate-assignment tables are explicitly excluded. Five complete global seed sets provide 15 system-owned records. 52 focused M4 checks and 15 seed registry/audit tests pass. The reference audit validates all 19 table definitions; three tenant policy seeds are deferred because this review candidate has no tenant. Thirteen seed definitions remain visible review debt.

The candidate SQLite database, searchable HTML browser, exact DDL, ER diagrams, column dispositions, source lineage, index/timestamp dispositions, manifest and audit report are in this directory or `seeds/`.
