# Reference-data seeds

`reference-data-manifest.json` is the source-controlled inventory of master reference data. It declares each table's global or tenant scope, when it can be initialized, whether the seed requirement and exact values are known, whether it is user-facing, and the expected records owned by the application.

## Ownership

Every master reference row carries `is_system_owned`:

- `1`: application-owned record defined by the manifest and maintained by the trusted seed process.
- `0`: not system-owned. Authorized management follows the table scope: tenant-managed for tenant-scoped tables or platform-managed for global tables. This is the schema default.

Tenant-facing mutations must not change the ownership flag or edit/delete system-owned rows. The two rate-geography assignment tables are explicitly excluded even though their names begin with `ref_`.

## Initialization

- Global records are seeded after the database schema is created.
- Tenant records are seeded only after the tenant parent record exists.
- Location-scoped defaults are not assumed; add them only when a specific requirement is established.

The current confirmed tenant seed is `ref_policy_types` (`property`, `room_type`, `rate`). These are internal policy attachment levels, not guest-facing options. The manifest cites the existing local review database as the source evidence for these three exact records. Five global seed sets are defined from existing application types or prior schema constraints: `ref_border_styles`, `ref_button_styles`, `ref_overlay_positions`, `ref_time_units` and `ref_geo_regions`. The remaining 13 master reference tables still need seed-requirement and visibility classification. Do not infer seed values from table names or defaults.

## Commands

Audit a local SQLite database:

```sh
python3 scripts/schema-review/audit_reference_seeds.py path/to/database.sqlite
```

Treat every unresolved seed definition as an acceptance failure:

```sh
python3 scripts/schema-review/audit_reference_seeds.py path/to/database.sqlite --strict
```

Preview or apply the currently defined global seeds after schema creation:

```sh
python3 scripts/schema-review/seed_reference_data.py path/to/database.sqlite --scope global
python3 scripts/schema-review/seed_reference_data.py path/to/database.sqlite --scope global --apply
```

After a tenant row exists, preview or apply its tenant-scoped seeds:

```sh
python3 scripts/schema-review/seed_reference_data.py path/to/database.sqlite --scope tenant --tenant-id TENANT_ID
python3 scripts/schema-review/seed_reference_data.py path/to/database.sqlite --scope tenant --tenant-id TENANT_ID --apply
```

The seed runner requires an explicit `--apply`, is idempotent, and refuses to overwrite a tenant-owned row with a colliding key. It operates on a local SQLite database; production D1 bootstrap must implement the same manifest contract through the canonical D1 transaction/batch layer.

The repository-root `seed.sql` remains the Webflow property/content import. It is not the system reference-data seed source.
