# Admin Portal agent instructions

The Admin Portal is a **consumer** of the booking Worker API, not a second router. `app/api/[...path]/route.ts` and `lib/api-proxy.ts` are a same-origin server-side proxy restricted by `ALLOWED_PREFIXES` / `ALLOWED_EXACT_PATHS`.

## Canonical API contract

The single canonical contract lives in [`../docs/api/`](../docs/api/):

- [`../docs/api/openapi.yaml`](../docs/api/openapi.yaml) — OpenAPI 3.1 specification.
- [`../docs/api/route-inventory.json`](../docs/api/route-inventory.json) — machine-readable inventory.
- [`../docs/api/route-matrix.md`](../docs/api/route-matrix.md) — availability matrix with source references.
- [`../docs/api/README.md`](../docs/api/README.md) — auth, tenant/property scope, errors, storage, verification procedure.
- [`../docs/api/reference.html`](../docs/api/reference.html) — self-hosted Scalar API Reference.

**Discover the route in the matrix and read its referenced handler before calling or implementing an endpoint.** Do not invent paths, methods or response shapes. If a required path is not in `ALLOWED_PREFIXES`/`ALLOWED_EXACT_PATHS`, change `lib/api-proxy.ts` and regenerate the contract from the repository root:

```bash
node scripts/api/generate-route-inventory.mjs
node scripts/api/generate-openapi.mjs
node scripts/api/generate-route-matrix.mjs
node scripts/api/verify-api-contract.mjs
```

`verify-api-contract.mjs` rejects undocumented routes, contract drift, proxy-allowlist changes and false-success fallback behaviour. The Admin Portal consumes generated types and URL builders from `src/lib/api/generated/client.ts` (via `@/lib/api/generated/client`) through its existing same-origin proxy transport:

- `pnpm run api:generate` — regenerate canonical route inventory, OpenAPI 3.1 spec, and route matrix.
- `pnpm run api:toolchain:generate` — replay SQL migrations, regenerate Drizzle read-only projections (`worker/db/schema.ts`), and regenerate the shared Orval client (`src/lib/api/generated/client.ts`).
- `pnpm run api:toolchain:check` — verify zero drift in generated D1 read projections and frontend client.
- `pnpm run api:breaking-check` — reject unapproved breaking OpenAPI changes against the base branch.

The proxy forwards only `accept` / `content-type` plus a server-side Cloudflare Access assertion; cookies, `authorization` and client-supplied assertion headers are never copied. Local preview uses the constant loopback origin and the `x-local-preview: 1` marker; it never reaches production D1.

Before declaring an API integration complete, run an **end-to-end write / read-back** with authorized test data: write, read back through the admin or guest read path, assert persistence, and assert an unsupported combination returns an explicit error (see [`../docs/api/README.md`](../docs/api/README.md#end-to-end-write--read-back-verification)). Never treat a `200` or a mock success as evidence of persistence.

For metadata-driven content binding (groups, subgroups, content slots), the Admin Portal must consume the dedicated adapter (`lib/app-copy-mapper.ts` for Wordsmith) on the active route and keep the reusable catalog component domain-agnostic. Before declaring it complete, trace **database → API → adapter → component → write → database → reload** with empty and populated overrides, and demonstrate a changed/new subgroup or slot without hardcoding (see the root [`../AGENTS.md`](../AGENTS.md) metadata-driven integration rule and `tests/wordsmithCatalogIntegration.test.ts` / `tests/adminWordsmithRoute.test.ts`). Verify local/production catalog and API parity with `node scripts/verify-wordsmith-catalog-parity.mjs`; applied migrations are immutable.

The component/import, barrel-export, path-alias and Tailwind v4 conventions in the root [`AGENTS.md`](../AGENTS.md) apply here relative to `admin-app/`.
