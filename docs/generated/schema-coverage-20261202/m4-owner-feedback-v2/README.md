> **Superseded:** The current candidate adds row-level system ownership to every master reference vocabulary and introduces a source-controlled seed manifest and audit. See [M4 owner feedback v3](../m4-owner-feedback-v3/README.md).

# M4 — Owner feedback v2

Current empty, trigger-free schema proposal. This supersedes the first owner-feedback candidate while preserving it as historical review evidence. No production database, deployment or application integration is involved.

## Owner-approved decisions

- Remove `publication_state_source`, `publication_source_snapshot_date` and `publication_updated_at` from both `locations` and `room_types`. The current editorial state remains in `status`; general record modification remains in `updated_at`. All six removals are explicitly recorded in `previous-column-dispositions.csv`.
- Rename `rate_card_themes` to `ref_themes`; keep reusable palette, font-pair, button and border references there. `ref_themes` is tenant-scoped with primary key `(tenant_id, code)`. Remove six legacy flat typography fields and rate-specific overlay/default flags. Typography is owned by `ref_fonts` and `ref_font_pairs`; historical flat font values in the M3 records were all NULL.
- Keep `default_card` and theme selection independent. `default_card` selects the default offer card. `rates.theme_id` is an optional explicit theme override. `rates.is_default_theme` identifies the tenant-wide fallback-theme source row; that row must have a non-null `theme_id`, and a partial unique index permits at most one per tenant. Theme resolution is `COALESCE(card.theme_id, default_theme.theme_id)`. A rate card with no explicit theme inherits the tenant's designated default theme. The application/tenant setup must configure the default-theme source before rate cards are published; SQLite cannot require the existence of a cross-row default without triggers. Existing `default_card` NULL values remain distinct from explicit false values.

  The equivalent lookup is:
  ```sql
  SELECT COALESCE(card.theme_id, default_theme.theme_id) AS resolved_theme_id
  FROM rates AS card
  LEFT JOIN rates AS default_theme
    ON default_theme.tenant_id = card.tenant_id
   AND default_theme.is_default_theme = 1
  WHERE card.tenant_id = ? AND card.id = ?;
  ```
- Move desktop and mobile overlay positions to `rates`, required and defaulted to `normal`, referencing `ref_overlay_positions.code` (`low`, `normal`, `high`).
- Rename `rate_geo_rules` to `ref_geo_rules` and `rate_geo_rule_regions` to `ref_geo_rule_regions`. These are rate assignment tables, not reusable master vocabularies; retain their natural composite keys. Remove the fixed five-region CHECK from `ref_geo_regions`, so adding a region is reference-data work, not a table rebuild.
- Rename `room_type_reviews` to `reviews`; reviews are property-scoped and may optionally reference a room type belonging to that same property and tenant. Status is required, draft default.

## Structural corrections retained

- Analytics: remove the redundant three-column cart FK; the stronger tenant/property/session/cart FK cascades. Test actual cart and session deletion plus invalid session/cart combinations.
- Remove duplicate hardcoded feature CHECK; `ref_match_features` is the vocabulary authority.
- Standardize master reference primary keys on `code` (tenant-scoped keys use `(tenant_id, code)`, including `ref_themes`). Assignment tables retain relationship keys.
- Convert nullable typed-owner indexes to partial indexes; remove redundant editorial indexes already covered by partial unique indexes. Preserve global content slug uniqueness.
- Tenant-first PK for `room_type_amenities`; require draft status for buildings, outlets and reviews.
- Standardize `updated_at TEXT NOT NULL DEFAULT (datetime('now'))` across 86 mutable tables; application write helpers set it explicitly on update. Twelve append-only/immutable evidence tables remain exempt.

## Validation

98 tables, 996 columns, 218 foreign keys, 355 indexes, 10 views, zero triggers. All 959 prior M4 columns are dispositioned: 953 retained/mapped and six approved removals. All 322 source fields retain verified physical destinations. 51 focused synthetic checks pass, including actual cart/session cascades, optional same-property reviews, default-theme fallback/override, unique tenant default theme, publication-provenance removal, tenant-scoped theme keys, extensible reference vocabularies, partial indexes and global slug uniqueness. Table INSERT/UPDATE/DELETE statements and views compile; integrity and foreign-key checks pass. No production data is present.

The generated browser, SQLite file, exact DDL, ER diagrams, column dispositions, source lineage, index/timestamp dispositions and validation report are in this directory.
