> **Superseded:** See [M4 owner feedback v12](../m4-owner-feedback-v12/README.md) for urgency trigger configuration.

# M4 — User profile avatars

Current review candidate, superseding v10.

users.avatar_asset_id is nullable TEXT, with a composite foreign key (tenant_id, avatar_asset_id) to media_assets(tenant_id,id). Resolve the current version through the media registry; NULL means no uploaded avatar. A partial index supports reference lookups. Cross-tenant references are rejected. Clear the user reference before deleting its asset. The canonical write layer must validate that the asset is an image, authorize account-scoped upload and private delivery, and prevent use in public galleries. This schema change does not configure avatar upload or UI integration.

## Validation

103 tables, 1,054 columns, 224 FK groups, 376 indexes, 15 views, zero triggers. All 1,053 prior columns and 322 tracked source fields accounted for. 1,214 system seed rows verified. Twelve targeted avatar checks and 23 historical Instagram checks passed. Integrity and foreign-key checks passed. Strict seed acceptance remains pending 13 tenant reference classifications.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v11.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v11.html

Regenerate with apply_user_avatar.py, catalog_database_standards.py, build_user_avatar_manifest.py, seed_reference_data.py, test_user_avatar.py and audit_reference_seeds.py.
