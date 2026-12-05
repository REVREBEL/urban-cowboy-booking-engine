> **Superseded:** See [M4 owner feedback v9](../m4-owner-feedback-v9/README.md) for canonical uppercase hex validation.

# M4 — Setting scope corrections and uploaded font paths

Current review candidate, superseding v7. Retains prior rate-card, system catalog, copy and feature icon decisions.

## Settings

- Tenant-global: New uploads are global, Configurable Rate Cards, Enable Feature Section, Production Layout, Demo Layout.
- Location-capable: Member Rates, Rate Geo Targeting, Enable Demo Engine, Enable Event Dates Quick Selection.
- Retire Visual Rate Product Card from the system catalog; Configurable Rate Cards is the canonical presentation toggle. Preserve historical configuration evidence and reconcile any divergent legacy values during M5.
- Existing system defaults remain unchanged. Composite foreign keys enforce setting scope; property overrides are rejected for global settings. Location-capable settings inherit tenant/system defaults unless explicitly overridden.
- Three former property site settings now map to tenant-wide overrides. Conflicting source values must be reconciled during import. Feature Section copy and icons remain property-customizable, independently of global visibility. Runtime settings endpoints and UI integration remain separate from this schema review.

## Font uploads

ref_fonts.file_path is nullable TEXT, storing a stable uploaded object key such as fonts/{tenant_id}/{file_id}.woff2. Non-text, empty and embedded NUL values are rejected. source_uri remains for external URLs or bundled font assets. When file_path is present it is the uploaded source, otherwise resolve source_uri; use the approved fallback font if loading fails. Do not duplicate managed object keys in source_uri. Legacy uploaded locators must be classified during M5. Tenant storage-key authorization and actual upload/delivery are integration work.

## Validation

102 tables, 1,035 columns, 221 FK groups, 369 indexes, 15 views, zero triggers. All 1,034 prior columns and 322 source fields accounted for. All 1,194 system seed rows verified, including 9 settings and 19 copy definitions. 40 targeted checks and 25 v7 historical feature regression checks passed. Integrity and foreign-key checks passed. Strict seed acceptance remains pending 13 tenant reference classifications.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v8.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v8.html

Regenerate with apply_setting_scopes_and_font_path.py, catalog_database_standards.py, build_scoped_settings_manifest.py, seed_reference_data.py, test_setting_scopes_and_font_path.py and audit_reference_seeds.py.
