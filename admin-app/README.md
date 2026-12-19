# Urban Cowboy Admin Portal

The Admin Portal is a vinext App Router application in the `admin-app` pnpm workspace. It deploys as the `be-admin-urbancowboy` Cloudflare Worker.

## Local commands

Run these from the repository root:

```bash
pnpm run dev:admin
pnpm run build:admin
pnpm run typecheck:admin
pnpm run deploy:admin:check
```

`dev:admin` uses the Cloudflare Vite plugin. Put local nonsecret values in `admin-app/.dev.vars` (see `.dev.vars.example`); the app fails closed when Access or API configuration is missing.

## Local authentication preview with migrated D1 (COW-114)

Run two local servers. First prepare the booking Worker's local environment from the repository root:

```bash
cp .dev.vars.example .dev.vars
pnpm run d1:migrate:local
pnpm run dev:worker          # booking Worker on http://localhost:8787
```

Then, in a second terminal:

```bash
pnpm run dev:admin
```

The root script pins the local API origin and tenant, listens on loopback port 3001, and exports `ADMIN_LOCAL_PREVIEW=1` for you, so the simulated session is active without setting anything by hand. To exercise the real Cloudflare Access path locally, run `pnpm --filter admin-app run dev` instead (the workspace script does not set the flag). The script uses POSIX shell variable syntax; on Windows, export the variable in the shell before running the workspace dev script.

Open `http://127.0.0.1:3001/`. The shell renders with a deterministic simulated administrator (`local-preview@invalid.local`), every protected navigation route is visible, `/` no longer redirects to `/login`, and panels use the actual local D1 database. A freshly migrated database contains schema and migration data only; empty panels are expected until compatible local data is added through the admin workflow. The legacy seed is not compatible with this schema (see the deployment runbook). If the local Worker is not running, API calls fail with `502 local_preview_worker_unavailable` instead of silently showing empty data.

The preview is gated on both sides:

- **Admin app:** `ADMIN_LOCAL_PREVIEW=1` plus a local dev runtime (Vite `DEV` or `NODE_ENV=development`). Deployed builds fail closed.
- **Booking Worker:** all three of `LOCAL_DEV_PREVIEW=1` (root `.dev.vars`; `cloudflare.config.ts` hard-codes the literal `"0"` for deployed Workers), a loopback request host, and the plain marker header `x-local-preview: 1`. Without all three, normal Access JWT verification applies.

The admin proxy forwards relative `/api/*` to the fixed origin `http://localhost:8787` with only the marker header — no assertion, cookie or authorization is forwarded. The simulated identity is centralized in `lib/preview-auth.ts` and `lib/session.ts`; individual screens do not bypass authorization, and the identity never becomes a signed assertion. The content-source flags in the root `.dev.vars` switch **local** reads to D1; production keeps its Webflow baseline. With preview disabled, the Access challenge path is unchanged and real role/tenant enforcement remains in force in every nonlocal environment.

## API boundary

Dashboard panels call relative `/api/*` paths on the admin origin. `admin-app/app/api/[...path]/route.ts` verifies the Access session, enforces same-origin mutations and forwards allowed dashboard paths to the booking Worker. Only the server proxy sees `API_BASE_URL` and the Access assertion.

The booking Worker remains the authority for D1 reads and writes, publishing, revisions, rollback and role checks. The proxy does not grant a role or replace Worker authorization.

`API_BASE_URL` is pinned to `https://book.urbancowboy.revrebel.io` in production and `http://localhost:8787` in local development. Both Workers must use the Urban Cowboy admin Access application's AUD. The booking Worker must remain outside a different Access application; otherwise this assertion-forwarding design must be replaced with a service binding that verifies end-user identity independently.

The admin Worker enables the `global_fetch_strictly_public` compatibility flag so its server proxy can fetch the public booking Worker URL. Without it, Cloudflare rejects same-zone Worker-to-Worker fetches with error `1042` before the proxy can forward the request.

## Deployment

Use the root deployment dispatcher (`pnpm run deploy admin`, or `pnpm run deploy:admin`). Vinext uses `admin-app/cloudflare.config.ts` as the authoritative deployment configuration. It reads the shared `.env`, validates the REVREBEL account and passes only these nonsecret runtime bindings:

- `CF_ACCESS_TEAM_DOMAIN`
- `CF_ACCESS_AUD`
- `ADMIN_EMAILS`
- `ADMIN_GROUPS`, optional
- `TENANT_ID`
- `API_BASE_URL`
- `API_REQUEST_TIMEOUT_MS`, optional

```bash
pnpm run deploy:admin:check
pnpm run deploy:admin
```

The admin dry-run (`pnpm run deploy admin --dry-run`) is a configuration-only check; it performs no build, upload or deployment. Admin render-only is not supported. The deploy command requires `CLOUDFLARE_API_TOKEN` and the approved values in `.env`. It pins the production API origin and the current admin Access AUD. Do not commit `.env`, `.dev.vars` or Cloudflare credentials.

The booking Worker must use the same Access team domain, AUD and admin allowlist so it can verify the assertion forwarded by the admin proxy.
