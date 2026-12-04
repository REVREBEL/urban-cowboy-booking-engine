# System and reference seeds

`reference-data-manifest.json` (v2) is the canonical source-controlled inventory of system catalogs and tenant reference defaults. The historical v1 manifest is retained for v3/v4 reproducibility.

- `sys_*`: global, system-managed, no tenant or row ownership field. Audit every row.
- `ref_*`: tenant-scoped vocabulary, `is_system_owned=1` identifies trusted seed records. Preserve tenant-managed rows with flag 0.
- Rate-geography assignment tables are explicit prefix exceptions.

## Initialization

System catalogs initialize after schema creation and before tenants. Tenant seed sets, when approved, initialize after tenant creation. System setting definitions are preloaded; tenant and property override records are created only when needed.

The v5 manifest has ten complete system tables and 13 pending tenant reference classifications. It contains all six fixed vocabularies, 11 web-safe font fallback choices, ten application settings, and schema metadata for every table and field. Five definitions are drawn from the historical M3 settings inventory; five property settings are drawn from the existing site-settings schema and owner requirements. Per-rate geography settings are already normalized separately. Further supported settings must be registered before launch.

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
