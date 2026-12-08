# COW-141 — Baseline repository, blueprint and migration audit

**Status:** M0 deliverable. Documentation and tooling only — no application behavior, schema or
deployment state is changed by this issue.

**Blueprint contract:** Admin Master Blueprint **v2.9** (owner-supplied, sanitized copy in
[`v2.9/registry.json`](./v2.9/registry.json)).
**Schema baseline:** M4 v10 candidate SQLite, reconciled against the **deployed** D1 database.

## 1. What was inspected

| Boundary | Evidence |
| --- | --- |
| Admin app routes, deps, auth | `admin-app/app/**`, `admin-app/lib/**`, `admin-app/package.json`, `admin-app/cloudflare.config.ts` |
| Booking Worker API surface | `worker/index.ts` (route table), `worker/access.ts`, `worker/auth.ts`, `worker/d1*.ts` |
| D1 schema (deployed) | One read-only SQL statement captures schema objects, `pragma_table_xinfo` columns, foreign keys and migration ledger; versioned report directory is published through one atomic `reports/schema-reference/current` pointer → [`v2.9/reports/schema-reference/current/schema-reference.md`](./v2.9/reports/schema-reference/current/schema-reference.md). Per-table row counts are excluded from this consistent snapshot. |
| Migrations | `migrations/` (live), `migration-history/0001-0031/` (history), remote `d1_migrations` → [`v2.9/reports/migration-inventory/current/migration-inventory.md`](./v2.9/reports/migration-inventory/current/migration-inventory.md) |
| Prior project issues | Linear `P-COW-28` (Platform Migration) and `P-COW-40` (Admin Dashboard), COW-89 → COW-168 |
| Blueprint pages and controls | 30 pages, 103 tables, 1,053 columns, 116 control bindings → [`v2.9/reports/control-matrix/current/control-matrix.md`](./v2.9/reports/control-matrix/current/control-matrix.md) |

## 2. Baseline verification (run on `feature/cow-141`)

| Check | Result |
| --- | --- |
| `pnpm run typecheck` | pass |
| `pnpm run admin:typecheck` | pass |
| `pnpm run lint:controls` | pass — 0 new overrides |
| `pnpm run build` | pass |
| `pnpm run admin:build` | pass |
| `pnpm run d1:migrate:check` | pass — 8 applied, replay clean, FK + integrity ok |
| `pnpm test` | **700 / 702 pass, 2 pre-existing failures** (see §7) |

## 3. Admin app: what exists

- **Stack:** `vinext` 1.4.6 App Router on Cloudflare Workers (`@vinext/cloudflare` 1.4.0), React 19,
  Tailwind v4, TypeScript 7. Not Next.js proper; `next/*` imports are vinext shims.
- **Routes:** `/` (foundation page), `/login`, `/admin` → redirect, `/admin/<section>` → redirect,
  and the real guarded sections at `/<section>` via `admin-app/app/(admin)/[section]/page.tsx`.
- **Sections:** the 13 ids in `src/dashboard/navigation.ts` — rooms, hotspots, amenities, icons,
  media, rates, policies, events, add-ons, upgrades, recovery, analytics, settings.
- **Panels:** `DashboardPanelHost` reuses the delivered React panels verbatim (rooms, hotspots,
  amenities, icons, events, settings); the remaining seven render `AdminResourcePanel` read-only
  from shared Worker endpoints.
- **Auth:** Cloudflare Access JWT verified server-side (`worker/access.ts` → `admin-app/lib/auth.ts`),
  `viewer`/`admin` roles from `ADMIN_EMAILS`/`ADMIN_GROUPS`, tenant pinned from `TENANT_ID`.
  `ROUTE_CAPABILITY` gates each section; the Worker re-checks every write. `ADMIN_LOCAL_PREVIEW=1`
  is the only bypass and fails closed outside local dev.
- **API boundary:** `admin-app/app/api/[...path]/route.ts` verifies the session, enforces same-origin
  mutations, allow-lists `/api/admin|content|d1|analytics/*` plus `/api/recovery`, and forwards the
  Access assertion to the booking Worker. `API_BASE_URL` is server-only and pinned to an approved origin.
- **Unused weight:** `admin-app/design-system/` (2.9 MB of extracted tokens, screenshots, research)
  is referenced by no route, component or config. It is reference material, not a dependency.

## 4. Blueprint reconciliation (30 pages)

Full table: [`v2.9/reports/control-matrix/current/control-matrix.md`](./v2.9/reports/control-matrix/current/control-matrix.md). Rollup:

| Class | Pages | Meaning |
| --- | ---: | --- |
| editable | 7 | A server-authorized editor writes the records (rooms, hotspots, amenities, highlights, icons, events, engine options) |
| read-only | 7 | Worker data renders; no write path (rates, policies, add-ons, upgrades, media, recovery, performance insights) |
| inherited | 2 | Values resolve from system/tenant/property scope (wordsmith, design + layout) |
| system | 1 | Platform-owned (audit log) |
| backend-only | 13 | No admin UI; changed by API, CLI or migration |

Only **7 of 30** pages have an editing surface today, and four of those cover a slice of the page
(rooms = gallery only, highlights = catalog only). The blueprint's own registry marks 526 of 1,053
fields `ui_coverage_review_required` and 650 `unresolved_ui_binding`, so the page count flatters
actual control coverage.

## 5. Schema: deployed vs blueprint

| | Blueprint v2.9 | Deployed D1 |
| --- | ---: | ---: |
| Tables | 103 | 95 |
| Columns | 1,053 | 846 |
| Foreign keys | 223 | 178 |
| Indexes | — | 89 named (215 incl. implicit) |
| Triggers | — | 109 |


- **50 blueprint tables are absent from production**, including `rate_cards`, `reviews`,
  `policy_assignments`, `policy_availability_locations`, `spaces`, `activities`,
  `instagram_posts`, `booking_carts`, and every `ref_*` / `sys_*` lookup table.
- **42 deployed tables have no blueprint counterpart** — the legacy `rate_card_*`,
  `room_type_*` and `photo_hotspot_*` families, plus `content_provenance`,
  `media_source_references`, `schema_tables`/`schema_fields`.
- 53 table names are shared. The overlap is real but the two schemas are **not** the same
  database, and the blueprint's `ref_*` lookups do not exist to resolve ids against.

## 6. Gaps and duplication (reported, not fixed here)

1. **Schema authority is split.** The blueprint's M4 v10 candidate, the deployed D1 and
   `migrations/` disagree on table names for the same concepts (rates vs rate_cards,
   policies vs policy_assignments, room_type_reviews vs reviews). COW-142 must pick one.
2. **Two migration histories.** `migrations/` (8, live) and `migration-history/0001-0031/`
   (31, pre-rebase). The history set is not applied and must not be replayed.
3. **Two admin shells.** `admin-app/` (vinext) and `src/dashboard/` (Vite `dashboard.html`,
   still bound at `/admin` and `/dashboard` by `worker/admin-pages.ts`). Both are live; the
   Worker route still serves the Vite build at those paths.
4. **Two auth paths.** Access JWT (admin app + Worker) and a Supabase session gate in
   `src/dashboard/DashboardApp.tsx`. The Supabase path is legacy and slated for retirement.
5. **Read-only panels masquerade as sections.** Seven sections render a generic resource table,
   not an editor; the parity closeout already flags this as the largest remaining gap.
6. **`worker/d1-modules.ts` has no `authorizeScopedRequest` call**, unlike recovery/analytics —
   a Worker-side authorization gap owned by W2/W3.
7. **Empty production tables for whole blueprint domains:** `users`, `user_locations`,
   `instagram_posts` (absent), `icons`, `media_versions` files, `analytics_*`, `app_copy`,
   `recovery_campaigns`, `guest_*`. No data exists to edit.

## 7. Pre-existing test failures (not introduced here)

`pnpm test` fails two assertions in `tests/repositoryTooling.test.ts` and
`tests/cow69DocsPoc.test.ts`: both assert `src/stories/` and `src/component-library/` are
absent, but both directories exist on `main` (68 KB and 8 KB). These are documentation-hygiene
assertions about a retired Storybook layout, unrelated to COW-141. Recorded as baseline debt.

## 8. Reproduction

```bash
pnpm run typecheck && pnpm run admin:typecheck
pnpm run lint:controls
pnpm run build && pnpm run admin:build
pnpm run d1:migrate:check
pnpm test

node scripts/admin-blueprint/build-control-matrix.mjs
node scripts/admin-blueprint/build-schema-reference.mjs      # read-only remote capture
node scripts/admin-blueprint/build-migration-inventory.mjs   # needs the schema capture first
```

## 9. Acceptance mapping

| Acceptance item | Where |
| --- | --- |
| Baseline tests / typecheck / build | §2 |
| Exact migration inventory | [`v2.9/reports/migration-inventory/current/migration-inventory.md`](./v2.9/reports/migration-inventory/current/migration-inventory.md) |
| Versioned sanitized blueprint + schema reference in repo | [`v2.9/`](./v2.9/) with atomic `reports/<family>/current` pointers |
| Classified controls (editable / read-only / inherited / system / backend-only) | [`v2.9/reports/control-matrix/current/control-matrix.md`](./v2.9/reports/control-matrix/current/control-matrix.md) |
| Owner-approved implementation matrix | **Approved by Gary Stringham, 2026-12-08** — sequence in §10; see COW-142 |

## 10. Owner-approved implementation sequence

1. **COW-142 first** — reconcile schema authority (deployed D1 and M4 v12-derived target) and the rate/policy/media
   identity questions. Every later issue depends on it.
2. **COW-144 / COW-143** — finish auth (close the `d1-modules.ts` gap, retire the Supabase gate)
   and the shadcn shell with all blueprint groups.
3. **COW-145 / COW-146** — shared forms, display resolver, engine options.
4. **M2–M5 by class** — editable pages first (rooms, amenities, hotspots, icons, media), then
   read-only pages promoted to editors, then backend-only pages as schema allows.
5. **COW-167 / COW-168** — rehearsal, owner sign-off, cutover.

No page is dropped silently: the 13 backend-only pages stay in the matrix with their blocking
schema decision named.
## 11. COW-142 decision register

See [schema and workflow decisions](v2.9/schema-decisions.md) for the owner-approved target, migration/rollback contract, validation and separate deployment approval gates.
