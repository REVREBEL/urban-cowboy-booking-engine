> **Superseded:** This is the first owner-feedback candidate. The approved follow-up decisions, including removal of publication provenance and default-card theme fallback, are implemented in [M4 owner feedback v2](../m4-owner-feedback-v2/README.md).

# M4 — Owner review corrections

Current empty, trigger-free schema proposal. No data import or operational deployment. Previous ownership review remains preserved. Open `~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback.sqlite` in DbGate or `~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback.html` in a browser.

## Applied decisions

- `rate_card_themes` -> `ref_themes`; reusable palette, font pair and button/border styles only. Remove six flat font attributes and the two overlay columns and default-theme flag from themes. Rate-level `desktop_overlay_position_code`, `mobile_overlay_position_code` are required, default `normal`, and refer to `ref_overlay_positions.code`; display labels are Low/Normal/High. Add `rates.is_default_theme` (required Boolean, default 0). Keep `rates` as the table name. Existing `default_card` remains a separate fallback-card field pending confirmation of its distinction from `is_default_theme`; no new uniqueness rule for the rate-level flag is inferred. All six flat font fields in the populated M3 theme records were NULL; typography is owned by `ref_fonts` and `ref_font_pairs`.
- `rate_geo_rules` -> `ref_geo_rules`, `rate_geo_rule_regions` -> `ref_geo_rule_regions` as requested. These two are rate-owned assignment tables despite the chosen names; retain their natural composite keys, not a fabricated code. Remove fixed region-list CHECK from `ref_geo_regions`; new selected regions are possible. The agreed International All behavior (Europe, Asia, Mexico, Canada only) is unchanged.
- `room_type_reviews` -> `reviews`; mandatory tenant/property, nullable room type, composite same-property FK, reusable review-source reference. Existing reviews derive location through their historical room type at M5. Status is required, draft default.
- Analytics: remove redundant 3-column cart FK and retain the stronger 4-column tenant/property/session/cart FK with ON DELETE CASCADE. Test actual cart deletion, session deletion, and same-property incorrect-session rejection. Existing consent retention workflow still requires unlinking retained consent evidence before purging a session; this is not an analytics FK issue.
- Remove hardcoded feature-name CHECK from `room_match_features`; `ref_match_features` governs the vocabulary. The calculation layer must still understand/evaluate each configured signal.
- Master reference vocabulary keys consistently named `code` (tenant + code for tenant-scoped lookups). Existing values and consumer column names preserved, with references rewritten to code; consumer naming standardization can be reviewed separately. Two rate assignment tables are not lookup masters and use their rate/region relationship keys. Retain fixed technical policy-level CHECK because assignment structure is specifically limited to property, room type or rate.
- Convert 13 media owner indexes to partial indexes; remove 16 redundant editorial owner indexes already covered by partial unique indexes; remove two additional obsolete/redundant indexes. The resulting catalog has 355 total indexes versus 375. No measured D1 billing savings claimed. All nullable typed owner FK paths have partial indexes only.
- Preserve and test `idx_content_items_global_slug` (it was already present).
- Tenant-first composite primary key on `room_type_amenities`. Required draft status on buildings, outlets and reviews.
- Standardize `updated_at TEXT NOT NULL DEFAULT (datetime('now'))` on 86 mutable tables. The 12 append-only/immutable evidence tables are explicitly exempt in `timestamp-dispositions.csv`. The write layer must set updated_at on mutation; the default only applies on insert. M5 import must distinguish import timestamps from historical facts.

## Publication provenance question

`publication_state_source` and `publication_source_snapshot_date` represent historical migration provenance; `publication_updated_at` represents the most recent status transition. Recommend moving the first two to archive and deriving the third from authoritative publication history, for both locations and room types. Retained in this revision pending explicit approval of that removal and the history contract.

## Evidence

98 tables, 1,002 columns, 218 FKs, 355 indexes, 10 views, zero triggers. All 959 prior fields accounted for; all 322 historical source mapping destinations validated. 42 focused synthetic checks passed, including actual cascade, expanded vocabulary, reference scope, review scope, partial indexes and global slug uniqueness. All table DML and views compile; integrity and FK checks pass. Earlier trigger-free and ownership test results remain evidence for their respective schema revisions; application hooks and the full integration regression suite remain later work.

Catalog, DDL, ER diagrams, prior-column dispositions, source mappings, index and timestamp dispositions and validation are in this directory. Reproduce with `apply_m4_owner_feedback.py`, `catalog_database_standards.py --dispositions <previous-column-dispositions.csv>`, and `test_m4_owner_feedback.py` using separate empty SQLite output paths.
