# Database Migration Identity (COW-233 Foundation)

Authoritative D1 SQL migrations remain preserved verbatim in `OLD/migrations/` until the first database-backed slice migrates the full D1 validation package (`package.json`, `pnpm-lock.yaml`, `test:seed`, `test:migrate`, `d1:migrate:check`) required by `.github/workflows/ci.yml`.

## Verified Baseline Checksums (`OLD/migrations/manifest.json`)

| ID | File | SHA-256 |
| --- | --- | --- |
| 1 | `0001_baseline.sql` | `4d40d86cc5ea8655620642a46e60d8640c5e27289a79c40be636266eb95bd2cd` |
| 2 | `0002_local_insights.sql` | `2e1fd8f701cf97b5ab1fa6926ef1979a762af7ced4bb22f27f34f3d7f2fed1fb` |
| 3 | `0003_event_contact_and_attachments.sql` | `0376f5ecb26271546f7422daa4a4f9120a17f68a83fafc3fd707c8fd60052cd4` |

No live database mutations or resets are performed in `COW-233`. SQL migrations remain the single source of truth; Drizzle schemas in `NEW/worker/` are typed read projections only.
