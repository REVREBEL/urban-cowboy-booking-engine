# COW-163 — Users & Access administration

**Status:** implemented locally and verified. Adds the scoped user directory
(`users`), role tiers, location grants (`user_locations`) and the access-change
audit trail on top of the COW-91 Access foundation. The Cloudflare Access JWT
remains the only proof of identity; no credentials or sessions are stored.

## 1. Model

| Layer | Source of truth | Notes |
| --- | --- | --- |
| Identity | Verified Access JWT (`worker/access.ts`) | env allowlists (`ADMIN_EMAILS`, `PORTFOLIO_ADMIN_EMAILS`, `ADMIN_GROUPS`, `PROPERTY_GRANTS`) bootstrap roles and scope |
| Managed directory | D1 `users` + `user_locations` | the directory admins see and edit; self-populating (see §4) |
| Enforcement overlay | `worker/auth.ts:applyDirectory` in `verifiedPrincipal` | every verified admin request applies the row: kill-switch, grants, portfolio scope |
| Evidence | D1 `audit_logs` | every access change writes before/after with actor and reason, in the same D1 batch as the change |

Directory roles are `viewer`, `editor`, `admin`; lifecycle is
`invited → active ⇄ suspended → archived`. `is_global` marks portfolio scope.
`editor` and non-global `admin` are property-scoped by `user_locations`; a
global row must be `admin` and carries no location rows (enforced by the
0001 baseline triggers and the `0022_cow163_users_access_guards` triggers:
`global_requires_admin`, `access_audit_actor_required`).

## 2. Admin API (`worker/user-admin.ts`)

| Endpoint | Gate | Behavior |
| --- | --- | --- |
| `GET /api/admin/users` | admin | scoped directory; portfolio sees the tenant, scoped admins see shared-location users plus themselves |
| `POST /api/admin/users` | admin | invite (`status='invited'`, random `invite:<uuid>` placeholder subject); `reason` required |
| `PATCH /api/admin/users/:id` | admin | role / status / `isGlobal` / displayName changes; `reason` required for permission fields |
| `PUT /api/admin/users/:id/locations` | admin | replacement of the caller's scope over the grant set; out-of-scope grants are preserved for scoped callers; `reason` required |
| `GET /api/admin/users/audit` | admin | access-action audit feed, filtered by the caller's visibility |

All responses are `no-store`. Errors are stable machine codes
(`user_exists`, `unknown_location`, `self_modification_forbidden`,
`admin_grant_requires_portfolio`, `location_out_of_caller_scope`,
`last_portfolio_admin`, `global_user_locations_locked`,
`invalid_status_transition`, `reason_required`, `global_requires_admin`,
`directory_unavailable`). `?tenant=` spoofing is rejected before any D1
work; cross-tenant row ids resolve to 404.

## 3. Permission matrix (server-enforced; UI mirrors it)

| Action | verified viewer | property-scoped admin | portfolio admin |
| --- | --- | --- | --- |
| Open `/users-access`, read directory | ✗ 403 | ✓ shared-location users + self | ✓ tenant-wide |
| Invite `viewer` / `editor` | ✗ | ✓ only into own locations | ✓ any tenant location |
| Invite/grant `admin` or `is_global` | ✗ | ✗ 403 | ✓ |
| Change role/status of a user | ✗ | ✓ shared, non-portfolio, non-admin targets only | ✓ any row |
| `archived → active` restore | ✗ | ✗ 403 | ✓ |
| Replace location grants | ✗ | ✓ own locations only | ✓ |
| Read access audit | ✗ | ✓ entries for visible users or own actions | ✓ all |
| Change own role/status/scope | ✗ | ✗ 403 | ✗ 403 |
| Change own `displayName` | ✓ (sign-in binding only; no route today) | ✓ | ✓ |

Hard guards (negative-tested in `tests/userAdmin.test.ts`):

1. **No self-modification.** No caller changes their own permission fields;
   displayName-only edits are allowed and never audited as access changes.
2. **No upward grant.** A scoped caller can only produce
   viewer/editor rows, only with locations inside its own scope, and can never
   touch portfolio rows (they are not even visible).
3. **No lockout.** The last active global admin cannot be demoted, suspended,
   archived or scoped down (`409 last_portfolio_admin`) — checked at the API
   and enforced atomically by the `trg_cow163_keep_last_global_admin` trigger,
   so concurrent demotions cannot both pass (SQLite serializes writers and the
   trigger re-evaluates the surviving-admin count inside the write).
4. **Atomic evidence.** Row writes, grant replacement and the audit inserts
   share one D1 batch; the DB refuses actor-less access-audit rows.
5. **Status machine.** `invited→active|suspended|archived`,
   `active→suspended|archived`, `suspended→active|archived`,
   `archived→active` (portfolio only); other edges 400.

## 4. Enforcement overlay semantics (`applyDirectory`)

On every verified request with a configured `TENANT_ID` and `DB`:

- **No row** → self-register (`role`/scope from the Access-derived principal,
  `user_self_registered` audit). Registration is best-effort; a D1 write error
  never blocks the request.
- **`suspended`/`archived` row** → 403 `user_suspended` / `user_archived` on
  every private admin route — the kill-switch works even for env-allowlisted
  emails and takes effect on the next request without a redeploy.
- **`invited` row with an `invite:<uuid>` placeholder subject** → bound to the
  verified subject, activated, audited (`user_directory_activated`). Binding
  requires a non-empty `principal.sub`; a subject-less caller can never claim
  an invite, and a still-pending invite grants no admin role or scope.
- **`editor`/`admin` row** → adds the app-level admin role; scope becomes the
  union of env/claim grants with the row's `user_locations`; `is_global` rows
  resolve to portfolio scope. Grants are additive over the env floor; only the
  status machine subtracts (a documented, deliberate asymmetry so break-glass
  env access survives directory loss).
- **`last_sign_in_at`** refreshed best-effort when older than 15 minutes.
- **D1 read failure** → the gate answers `503 directory_unavailable`
  (fail-closed): a D1 incident can never silently bypass a written suspension.
  Private admin routes already depend on D1, so this removes availability
  that would not work anyway; the user-admin surface reports the same code.
- **Local preview identity** never passes through the directory (the COW-114
  gates already confine it to loopback + seeded D1).

## 5. UI (`admin-app`)

`/users-access` renders `UsersAccessPanel` (Team + Access audit tabs) instead
of the COW-143 blueprint placeholder; `ROUTE_CAPABILITY["users-access"]` stays
`settings` (admin). The panel only reflects server-computed
`manageable`/`blockedReason`, requires a reason for permission edits in the
dialog flow, and confirms every destructive step. The Worker remains the
boundary; UI hiding is never the gate. `admin-app/lib/api-proxy.ts` already
forwards `/api/admin/*`; no proxy change was needed.

## 6. Verification evidence (local, 2026-12-14)

| Check | Result |
| --- | --- |
| `node --test tests/userAdmin.test.ts` | 32/32 (matrix, negatives, overlay, triggers, review-regressions) |
| `node --test tests/tenantScope.test.ts` | 7/7 (tenant binds stay single-value after the directory overlay; cross-tenant still denied pre-D1) |
| `npm test` full suite | 1138/1138 (incl. Playwright admin browser E2E) |
| `pnpm run typecheck` / `pnpm run admin:typecheck` | pass |
| `pnpm run lint:controls` | pass — no new control overrides |
| migrations replayed in tests | 0001–0022 (`test:migrate` 15/15) |

Deployed verification (real Access, staging D1, browser evidence) remains a
Gate-2 owner step like the other admin surfaces.

## 7. Files

```
src/types/user-admin-contracts.ts        zod contracts + action taxonomy
migrations/0022_cow163_users_access_guards.sql
worker/user-admin.ts                     directory + grants + audit API (guarded exports)
worker/auth.ts                           applyDirectory overlay + early tenant rejection
worker/index.ts                          route registration
admin-app/components/users/UsersAccessPanel.tsx
admin-app/app/(admin)/[section]/page.tsx users-access special case
admin-app/lib/blueprint-nav.ts           delivered flag
tests/userAdmin.test.ts                  matrix + negative suite
```

## 8. Deferred

- Passwordless/Access group ↔ directory sync tooling (env change remains the
  break-glass path; a sync job would record it in the ledger).
- Retention/pagination beyond the first 200 audit entries (cursor fields exist
  in the DTOs, always `null`).
- Mews-side staff mapping (COW-166 data-sync territory).
- Deployed Gate-2 evidence with real Access JWTs.
