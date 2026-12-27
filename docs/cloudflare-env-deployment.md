# Urban Cowboy Worker deployment

The shared project `.env` at the repository root is the source of production Worker runtime values; staging requires its own `.env.staging`. The typed `cloudflare.config.ts` is the deployment authority. The old `wrangler.toml` remains a compatibility reference for the guarded renderer and its validation tests; it is not submitted to Cloudflare.

## Workflow

```bash
pnpm install --frozen-lockfile
pnpm run deploy:render  # reads .env, creates ignored .wrangler.generated.toml
pnpm run deploy:check   # builds and runs CF's dry-run; no remote changes
pnpm run deploy         # builds, uploads permitted secrets and deploys
```

`pnpm run deploy` invokes `scripts/deploy.mjs`, the single deployment dispatcher. It defaults to the production booking Worker and accepts the explicit targets `prod`, `staging`, `admin`, `docs`, and `all`. Catskills is a separate production hostname on the booking Worker, not a separate deployment target. The booking handler (`scripts/deploy-worker.mjs`):

1. Reads `.env` using Node's dotenv-compatible parser, including quoted values. It **does not select `.dev.vars`**. A different file can be selected explicitly with `node scripts/deploy-worker.mjs --env-file /absolute/path/to/.env`.
2. Substitutes the `__ENV_...` placeholders declared under `[vars]` in `wrangler.toml`. Required Worker identifiers must exist; optional missing values are omitted. Inserts `CLOUDFLARE_ACCOUNT_ID` as a **top-level** `account_id`.
3. Writes `.wrangler.generated.toml` (gitignored and file mode 0600) next to `wrangler.toml`, keeping relative paths such as `./dist` and `./migrations` intact.
4. Builds the browser and Worker with the Cloudflare Vite plugin and the explicit mode, verifies the emitted Build Output against the approved account/Worker/D1/KV, then invokes the project-local `cf deploy --prebuilt --mode production --no-provision`. A shared output lock covers the build and upload. Prebuilt mode avoids CF workspace-root auto-detection.
5. Loads only Worker secrets still used by the booking runtime, including `ADMIN_TOKEN` and optional `SQUARESPACE_API_KEY`, `OPENAI_API_KEY`, and `GOOGLE_MAPS_API_KEY`, from the selected env file into a temporary 0600 `--secrets-file`. That file is deleted when the command exits. It never sends `CLOUDFLARE_API_TOKEN` or other project-wide secrets to Worker bindings.

Cloudflare authentication is provided via `CLOUDFLARE_API_TOKEN` (from the process environment when defined, otherwise from `.env`), and `CLOUDFLARE_ACCOUNT_ID`. Neither is a runtime binding. `CLOUDFLARE_ZONE_ID` is not required as an application runtime binding. The deployment token requires Workers Scripts Write (account) and Workers Routes Write (zone `revrebel.io`) for the configured SaaS routes; those routes are distinct from SaaS custom hostnames. The public Urban Cowboy hostnames are Cloudflare for SaaS custom hostnames on the REVREBEL provider zone, so their Worker routes use `revrebel.io`, not the customer hostname’s DNS zone.

For staging, use `pnpm run deploy staging --render-only`, `pnpm run deploy:staging:check`, and `pnpm run deploy:staging`. All three require the dedicated `.env.staging` file and the explicit empty staging cron override. They select the named staging mode, not production, and render to the separate ignored `.wrangler.staging.generated.toml`.

## Deploy all Workers

```bash
pnpm run deploy:all:check  # validate all targets without remote writes
pnpm run deploy:all        # deploy Workers sequentially; report failures and skipped targets
```

The dispatcher runs production booking, staging booking, admin, then docs, using each target's existing guarded handler and environment. The aggregate check uses CF CLI dry-runs for booking and docs; the admin check validates configuration only. Dry-runs do not validate live route-write authorization. It requires the usual production and staging configuration, including `.env.staging`. The dispatcher continues independent deployments after ordinary failures, but skips Admin if production booking fails because Admin depends on that API. Aggregate dry-runs still validate every target independently. If a child is terminated by a signal, the dispatcher stops dispatching further targets in either mode. It reports completed, failed and skipped targets and returns the first nonzero exit status. Earlier successful deployments are not rolled back. Aggregate render-only is unsupported because the admin handler cannot render. D1 imports and migrations remain separate.

## Runtime values

The required nonsecret keys are `MEWS_CLIENT`, `MEWS_BASE_URL`, `MEWS_APP_BASE_URL`, `MEWS_HOTEL_ID`, and `MEWS_CONFIG_ID`. Additional declared `MEWS_*` and `WEBHOOK_EVENTS` variables in `wrangler.toml` are optional and populated when present in the shared `.env`. Guest editorial routes read canonical D1 only; there are no Webflow runtime credentials, flags, KV bindings, or fallback paths. `MEWS_CLIENT` is a public-facing application identity, not a secret. `ADMIN_TOKEN` is required as a Worker secret. URLs and IDs may identify production or demo systems; the renderer preserves whichever values are in the selected shared `.env`. Never declare actual credentials in `[vars]` or prefix them `VITE_`.

Event integrations use two optional server-side secrets:

| Secret | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Event content moderation using `omni-moderation-latest` before publication. |
| `GOOGLE_MAPS_API_KEY` | Google Places venue lookup, address/coordinate resolution, and property-relative driving distance. |

Set the values in `.env` for production, `.env.staging` for staging, or `.dev.vars` for local development overrides. They are not application settings, browser variables, or required deployment inputs. Provisioning the keys does not itself enable moderation or Google Maps lookup; those integrations must explicitly consume the bindings and handle missing credentials.

The D1 binding remains explicitly configured in `wrangler.toml` as `DB` for database `urban-cowboy-content`. It is a **resource binding**, not a plaintext environment variable.


## Deploy content data to remote D1

Worker deploys are separate from data imports. Once migration SQL and seed are reviewed:

```bash
pnpm run deploy:d1
```

This command uses the project's shared `.env`, verifies the REVREBEL account and exact D1 ID, runs `pnpm run test:seed` against a local in-memory database with foreign keys enabled, refreshes the ignored Wrangler config, exports a dated **remote backup** to `backups/d1/`, imports the idempotent `seed.sql` against the **remote** D1 database, and asserts table counts, Catskills/Denver/Nashville time zones, and Room Type/Building location assignments.

The command **does not** deploy Worker code or alter table schema. It does not import the 238 photo hotspots because the source export lacks stable media IDs; this must be resolved before adding those records. The backup folder is gitignored, but backups must be stored securely outside Git.

After changing approved source exports, regenerate and review the seed first:

```bash
pnpm run seed:d1
pnpm run test:seed
pnpm run deploy:d1
```

**Important:** The seed contains imported editorial records. Running it again uses upserts and can overwrite edits made directly in D1. Review the generated diff and use the approved import workflow; guest runtime reads remain D1-only.

## Private admin routes and RBAC

`/api/recovery` (guest PII) and `/api/analytics/summary` (aggregated metrics) now require a
**verified Cloudflare Access JWT**, not a shared secret:

- Set `CF_ACCESS_TEAM_DOMAIN` (e.g. `revrebel.cloudflareaccess.com`) and `CF_ACCESS_AUD`
  (the Access application's AUD). Without them the gate returns 401. It fails closed.
- The Worker accepts the JWT in `Cf-Access-Jwt-Assertion` or `Authorization: Bearer`, verifies
  its RS256 signature against `https://<team>/cdn-cgi/access/certs`, and checks issuer,
  audience, expiry and not-before. JWKS responses are cached for 10 minutes; fetch failures
  fail closed.
- Every verified principal gets the `viewer` role. `admin` is granted only when the token's
  `email` matches `ADMIN_EMAILS` or one of its `groups` matches `ADMIN_GROUPS` (comma-separated
  allowlists). Analytics requires `viewer`; recovery requires `admin`.
- Both routes query only the tenant in `TENANT_ID`. A request with a `?tenant=` value that
  differs gets 403 before D1 is touched. Without `TENANT_ID`, both routes return 503.
  Cross-tenant data is never addressed by a query parameter.
- The legacy `ADMIN_TOKEN` binding is no longer consulted for authorization. The role matrix
  lives in `tests/auth.test.ts` and the tenant scope tests in `tests/tenantScope.test.ts`.

## Admin Portal deployment

The public Admin SaaS hostname `be-admin.urbancowboy.com` must be included in the Cloudflare Access application with the same AUD configured in the Admin and booking Workers.

The Admin Portal deploys as a separate Worker through the guarded root wrapper, using its Vinext source configuration at `admin-app/cloudflare.config.ts` (not a Wrangler template):

```bash
pnpm run deploy:admin:check
pnpm run deploy:admin
```

`pnpm run deploy admin --dry-run` (or `deploy:admin:check`) reads the shared `.env`, validates the REVREBEL account and exits without a build,
upload or deployment. The deploy passes only these nonsecret runtime bindings:
`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `ADMIN_EMAILS`, optional `ADMIN_GROUPS`, `TENANT_ID`,
`API_BASE_URL` and optional `API_REQUEST_TIMEOUT_MS`. `CLOUDFLARE_API_TOKEN` authenticates the
deployment and is never an admin Worker binding.

Dashboard browsers call the admin origin. The admin Worker verifies the Access session and
forwards allowed API requests to `API_BASE_URL` with the verified assertion. The deployment
wrapper pins `https://book.urbancowboy.revrebel.io` as the production booking Worker API origin and the current admin Access AUD. The booking
Worker must use the same AUD and remain outside a different Access application. Do not configure
the admin API base as the admin Worker origin itself. The admin Worker enables
`global_fetch_strictly_public` so this server-side fetch can reach the public booking Worker on
the same zone; without it Cloudflare returns error `1042` before the proxy runs.

## Documentation Worker deployment

The documentation app is a static Next.js export. Deploy it with the same dispatcher:

```bash
pnpm run deploy docs --render-only # build and smoke-test the root export
pnpm run deploy docs --dry-run     # also validate packaging with Wrangler
pnpm run deploy docs               # deploy the dedicated documentation Worker
```

The handler sets `DOCS_BASE_PATH=/` for the custom-domain root and deploys `docs-app/out` using the typed `docs` mode in `cloudflare.config.ts`. No booking API, D1, KV, cron or admin bindings belong on this static Worker. Actual deployment requires the approved Cloudflare account ID and token from the shared `.env` or shell; validation performs no remote writes. Documentation builds share an exclusive `.docs-build.lock` so the Pages build cannot overwrite the export while the Worker is packaging or uploading it. If an interrupted process leaves a stale lock, remove it only after confirming no documentation build is active. The existing optional GitHub Pages workflow remains independent.

## Apply D1 schema migrations

Schema changes are separate from Worker deploys and content imports. Migration files are
named `<4-digit-sequence>_<snake_case>.sql` and recorded with a SHA-256 checksum in
`migrations/manifest.json`. An applied migration must never be edited — add a new numbered
file instead. The runner rejects drift, sequence gaps and conflict markers.

```bash
pnpm run d1:migrate:local    # apply reviewed migrations to the local CF simulator
pnpm run d1:migrate:plan     # ordered list + checksums; makes no changes
pnpm run d1:migrate:check    # validate migrations on a fresh in-memory DB with FK enforcement
pnpm run d1:migrate:record   # regenerate the manifest after adding and reviewing a migration
pnpm run d1:migrate:remote   # guarded apply to the approved production D1
pnpm run d1:migrate:staging  # guarded apply to the approved staging D1
```

`d1:migrate:remote` shares the approved-account guard with `deploy:d1` (single source:
`scripts/lib/d1-target.mjs`), uses a migration-only Wrangler config independently of Worker/Mews settings, exports a dated
`backups/d1/pre-migration-…/snapshot.sql` snapshot in an atomically allocated private directory, then applies migrations with Wrangler, which owns
the remote `d1_migrations` ledger and rolls back a failing migration. Both remote commands
use a temporary migration-only config with fixed target IDs. Staging can bootstrap an
empty database; production still requires an existing baseline ledger. Verify remote state using the matching read-only command: `pnpm run d1:migrate:verify:production`
or `pnpm run d1:migrate:verify:staging`. Each checks the exact ledger against the manifest
and exits nonzero if migrations remain pending.
The legacy `seed.sql` targets the older publication/rate schema and is not a seed for a freshly migrated canonical database.

CI runs `pnpm run test:migrate` and `pnpm run d1:migrate:check` on every PR.

### Migration 0013 D1 compatibility

Migration 0013 and its SHA-256 remain immutable. Remote D1 rejects its original
compound SELECT seed statement. The runner verifies the original checksum and
generates a temporary execution copy that splits only that statement into ten
equivalent INSERT OR IGNORE statements, retaining the original filename in
Wrangler's ledger. All other SQL is copied unchanged; the temporary files are
removed on exit. CI replays both canonical and D1-compatible SQL with foreign
keys and integrity checks. Use the guarded runner for remote migrations rather
than raw Wrangler apply, which bypasses this compatibility step. Databases with
0013 already recorded do not replay it.

### Production baseline

The active history starts at `migrations/0001_baseline.sql`, captured from the
actual production D1 schema. It contains schema definitions and only the required
initial registry revision singleton, not production content. The superseded
0001–0031 migrations and their original checksum manifest are retained in
`migration-history/0001-0031/` outside Wrangler's active migrations directory.
Historical migration and seed fixtures intentionally use that archive.

Existing production must record `0001_baseline.sql` in its D1 migration ledger
without executing the baseline SQL. The guarded remote runner requires the
recorded baseline and an exact prefix of the active migration filenames before
applying anything. An empty database can initialize from the baseline normally.
The next migration filename is `0002_<name>.sql`. Never run the archived
migrations or the legacy bootstrap seed against the baselined production database.

## CI and local development

GitHub Actions test runs use the Cloudflare Vite local Worker via `pnpm run dev:worker`; **those are not production deployments**. For a local Worker with real project bindings, generate the config with `pnpm run deploy:render`, then use:

```bash
pnpm run dev:worker --local --port 8787
```

Use `pnpm run deploy:check` before each production push. The dry run does not upload secrets or make changes remotely; validate the live Worker bindings and D1 API separately after deployment.

## Safety

- Do not commit `.env`, `.dev.vars`, `.wrangler.generated.toml`, or generated secret files.
- Do not forward every key in the shared `.env`: other integrations may store unrelated credentials there.
- `[vars]` values are plaintext Worker configuration. Put sensitive values in the secret allowlist and deploy them via `--secrets-file`.
- Deployment overwrites Wrangler-managed plaintext variables in Cloudflare; review the rendered config when introducing a new binding. Existing Worker secrets not in `--secrets-file` are preserved.
- Deployment is **not** a D1 database migration. Apply and verify D1 schema/data changes independently.

### CF and D1 operational notes

All remote operations remain separately guarded; deploying Worker code never applies migrations. The migration runner uses `cf d1 migrations apply <database UUID> --dir <execution-only migration directory> --table d1_migrations`, retaining the immutable source files, checksum manifest and existing ledger. Remote reads and the bulk backup/import operations use the approved D1 resource IDs through the Cloudflare REST API; no Wrangler dependency is required. The local CF resource state lives under `.cloudflare/state`, not the old Wrangler directory. Keep old local state until any needed local-only records have been exported; seed a new CF local database for normal development.

The single-secret and live-tail commands not yet supported by CF may still be run on demand through `npx wrangler` with an explicit Worker name. They do not require Wrangler in the project dependency tree.
