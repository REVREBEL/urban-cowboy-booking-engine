> **Superseded:** See [M4 owner feedback v10](../m4-owner-feedback-v10/README.md) for the dedicated Instagram collection.

# M4 — Canonical uppercase hex colors

Current review candidate, superseding v8. Retains prior settings scopes, uploaded font paths, copy catalog, feature icons and rate-card decisions.

ref_colors.hex_value now requires uppercase six-digit RGB hex text with a leading #. The CHECK rejects lowercase/mixed-case, binary values, embedded NUL, nulls, invalid digits, whitespace and incorrect lengths. Themes continue to reference the canonical color registry using foreign keys. The future canonical write layer must validate input and normalize valid hex values to uppercase before insert/update; M5 import must do the same for legacy colors. No runtime write-layer implementation is implied.

## Validation

102 tables, 1,035 columns, 221 FK groups, 369 indexes, 15 views, zero triggers. All 1,035 previous columns and 322 source fields accounted for. 1,194 global seed records verified. 37 targeted color checks and 40 v8 setting/font regression checks passed. SQLite integrity and foreign-key checks passed. Strict seed acceptance remains pending 13 tenant reference classifications.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v9.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v9.html

Regenerate with apply_uppercase_colors.py, catalog_database_standards.py, build_uppercase_color_manifest.py, seed_reference_data.py, test_uppercase_colors.py and audit_reference_seeds.py.
