# System and reference seeds

`reference-data-manifest.json` (v9) is the canonical source-controlled inventory of system catalogs and tenant reference defaults. The historical v1 through v8 manifests are retained for earlier candidate reproducibility.

- `sys_*`: global, system-managed, no tenant or row ownership field. Audit every row.
- `ref_*`: tenant-scoped vocabulary, `is_system_owned=1` identifies trusted seed records. Preserve tenant-managed rows with flag 0.
- Rate-geography assignment tables are explicit prefix exceptions.

## Initialization

System catalogs initialize after schema creation and before tenants. Tenant seed sets, when approved, initialize after tenant creation. System setting definitions are preloaded; tenant and property override records are created only when needed.

The v12 manifest has twelve complete system tables and 13 pending tenant reference classifications. It contains all six fixed vocabularies, 11 web-safe font fallback choices, nine application settings, nineteen copy definitions (ten policy-language and nine feature-section fields), and schema metadata for every table and field. Five definitions are drawn from the historical M3 settings inventory; five property settings are drawn from the existing site-settings schema and owner requirements. Per-rate geography settings are already normalized separately. Further supported settings must be registered before launch.

The policy-language defaults are extracted directly from `src/types/policy-language.ts`. Tenant/property text is imported only from verified source records. Generate the v6 manifest from the v6 catalog using `build_copy_seed_manifest.py`; the v2 manifest is its baseline.

## Commands

Generate the v5 seed manifest from the generated schema catalog and historical M3 evidence:

```sh
python3 scripts/schema-review/build_system_seed_manifest.py path/to/v5/catalog path/to/schema-m3-candidate.sqlite seeds/reference-data-manifest.json
```

Apply and audit local SQLite:

```sh
python3 scripts/schema-review/seed_reference_data.py path/to/database.sqlite --scope global --apply
python3 scripts/schema-review/audit_reference_seeds.py path/to/database.sqlite
python3 scripts/schema-review/audit_reference_seeds.py path/to/database.sqlite --strict
```

Tenant seed operations may be scoped with `--scope tenant --tenant-id TENANT_ID`. The seed runner requires explicit `--apply`, uses a transaction and refuses to overwrite tenant-owned keys. Strict acceptance requires classification of all remaining tenant seed sets. Production D1 bootstrap and system-table write authorization belong to the canonical application data-access layer.

The repository-root `seed.sql` is a separate historical property/content import.

The v12 manifest adds feature copy definitions using `build_feature_copy_manifest.py` from the v3 baseline and exact v7 catalog. Feature defaults are extracted from `src/journey/PhotoArrival.tsx`; bundled icon paths are verified against public assets.

V8 uses `build_scoped_settings_manifest.py` to apply the nine approved setting scopes and update schema metadata from the v4 manifest baseline.

V9 uses `build_uppercase_color_manifest.py` to reflect the uppercase RGB constraint in schema metadata.

V10 uses `build_instagram_manifest.py` to refresh schema metadata and record Instagram source header dispositions.

V11 uses `build_user_avatar_manifest.py` to include the avatar reference in schema metadata.

V12 uses `build_urgency_manifest.py` to register nine system urgency rules, all disabled until configured and supported by verified data.
