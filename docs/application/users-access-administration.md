# COW-163 — Users & Access administration

**Status:** implemented locally and verified. Adds the scoped user directory
(`users`), role tiers, location grants (`user_locations`) and the access-change
audit trail on top of the COW-91 Access foundation. The Cloudflare Access JWT
remains the only proof of identity; no credentials or sessions are stored.

Authority model (owner-approved during the #584 review): **Cloudflare Access
is the identity provider; the D1 directory is the authoritative source of
application permissions.** Environment allowlists are bootstrap for
not-yet-registered users only — an env entry never overrides an existing
directory row, and no additive authorization exceptions are approved.

## 1. Model

| Layer | Source of truth | Notes |
| --- | --- | --- |
| Identity | Verified Access JWT (`worker/access.ts`) | subject + email must both agree with the directory row (§4) |
| Bootstrap | `ADMIN_EMAILS`, `ADMIN_GROUPS`, `PORTFOLIO_ADMIN_EMAILS`, `PROPERTY_GRANTS`, claims | applies to users WITHOUT a directory row; first request self-registers a mirroring row |
| Managed directory | D1 `users` + `user_locations` | authoritative for registered users: role, status and property assignments |
| Enforcement overlay | `worker/auth.ts:applyDirectory` in `verifiedPrincipal` | every verified private request applies the row |
| Evidence | D1 `audit_logs` | every access change writes before/after with actor and reason, in the same D1 batch as the change |

Directory roles are `viewer`, `editor`, `admin`; lifecycle is
`invited → active ⇄ suspended → archived`. `is_global` marks portfolio scope:
a global `admin` is a portfolio admin, a global `viewer` is the read-only
portfolio tier (mirrors the bootstrap model), and a global `editor` is
impossible — editors are property-scoped by definition (DB trigger
`global_editor_forbidden`, migration `0023_cow163_users_access_guards`, plus
the 0001 baseline triggers). Every access-audit action requires a non-empty
actor at the DB layer (`access_audit_actor_required`).

## 2. Capability matrix (owner-approved)

| Capability | Viewer | Editor | Property admin | Portfolio admin |
| --- | --- | --- | --- | --- |
| View assigned property data | ✓ assigned | ✓ assigned | ✓ assigned | ✓ all |
| Edit/publish content | ✗ | ✓ assigned | ✓ assigned | ✓ all |
| Manage property settings | ✗ | ✓ assigned | ✓ assigned | ✓ all |
| Manage users & access | ✗ | ✗ | ✓ own-scope users only | ✓ tenant-wide |
| Grant admin tier / portfolio scope | ✗ | ✗ | ✗ | ✓ |
| Manage portfolio-wide settings | ✗ | ✗ | ✗ | ✓ |

The overlay answers carry the separation explicitly on every `Principal`:
`directoryRole`, `canManageUsers` (directory admin tier only — editors are
content admins, never user admins) and `canGrantAdmin` (global admin only).
`worker/user-admin.ts` rejects non-`canManageUsers` callers with
`403 user_admin_requires_admin` before touching directory data, and the admin
app renders that state as an access-tier notice.

## 3. Admin API (`worker/user-admin.ts`)

| Endpoint | Gate | Behavior |
| --- | --- | --- |
| `GET /api/admin/users` | admin + `canManageUsers` | scoped directory; portfolio sees the tenant, property admins see shared-location users + themselves; rows carry `manageable`, `blockedReason` and `envListed` bootstrap visibility |
| `POST /api/admin/users` | admin + `canManageUsers` | invite (`status='invited'`, random `invite:<uuid>` placeholder subject); `reason` required |
| `PATCH /api/admin/users/:id` | admin + `canManageUsers` | role / status / `isGlobal` / displayName; `reason` required for permission fields |
| `PUT /api/admin/users/:id/locations` | admin + `canManageUsers` | replacement of the caller-managed grants; `reason` required |
| `GET /api/admin/users/audit` | admin + `canManageUsers` | access-action audit feed, filtered by the caller's visibility; `action` filter applied server-side |

All responses are `no-store`. Errors are stable machine codes
(`user_exists`, `unknown_location`, `self_modification_forbidden`,
`admin_grant_requires_portfolio`, `location_out_of_caller_scope`,
`last_portfolio_admin`, `global_user_locations_locked`,
`invalid_status_transition`, `reason_required`, `global_editor_forbidden`,
`multi_property`, `concurrent_modification`, `invite_unbound`, `identity_conflict`,
`user_admin_requires_admin`, `directory_unavailable`). `?tenant=` spoofing is
rejected before any D1 work; cross-tenant row ids resolve to 404.

## 4. Permission matrix (server-enforced)

1. **No self-modification.** Nobody changes their own role/status/scope;
   displayName-only edits are allowed and are not audited as access changes.
2. **No upward grant.** `canManageUsers` (directory `admin` tier) may manage
   viewer/editor rows; only `canGrantAdmin` (global admin) grants `admin` or
   portfolio scope.
3. **No cross-property authority.** A property admin may manage a target only
   when ALL of the target's grants are inside the admin's own scope; shared
   multi-property users stay visible but report
   `manageable:false, blockedReason:'multi_property'` (tenant-wide edits
   require portfolio authority).
4. **No lockout.** The last active global admin cannot be removed
   (`409 last_portfolio_admin` at the API, atomic
   `trg_cow163_keep_last_global_admin` trigger for every other path).
   Combined with the self-edit block, lockout is structurally impossible.
5. **Status machine.** `invited→active|suspended|archived`,
   `active→suspended|archived`, `suspended→active|archived`,
   `archived→active` (portfolio only); other edges 400.
6. **Atomic evidence.** Row writes, grant replacement and audit inserts share
   one D1 batch; audits are conditioned on the writes actually landing.

### Commit-time CAS and claim-audits

Authorization is re-asserted inside the write batch, not only during reads.
The **permission audit row is written first and doubles as the claim**: it
lands only while every input the decision relied on is still true — target
`role`/`status`/`is_global` unchanged, the **actor's managed row still
active, admin tier, and portfolio when portfolio authority was used**, and
(property admins) a still-shared, fully-covered target with all wanted
grants inside the live scope. For grant replacement the target's **live
grant set must still equal the authorization snapshot**, so a stale view can
neither silently erase a concurrent grant nor falsify `before`/`after`
evidence. A **managed identity** whose row vanished after hydration
(`directoryRole` set but no live row) fails **closed**; only genuinely
unmanaged callers — pre-registration env bootstrap and the
architecturally-exempt local-preview identity — rest on env trust. Every
subsequent statement (remaining audits, field UPDATE, grant
INSERT/DELETE) gates on that claim row existing, so a stale decision makes
the whole batch a no-op. The response verifies the claim landed and
re-reads authoritative state, answering `409 concurrent_modification` unless
the post-state equals the intended replacement (including an empty grant
set). A concurrent same-destination write therefore produces no audit
attributed to the loser and no false 200. A displayName-only edit carries
the same pre-state + actor gates but is intentionally not claim-audited
(cosmetic equivalence is safe).

### Invite binding races

Invited rows activate on the first request whose subject matches, via a
claim-audit CAS (`status='invited' AND external_subject=<exact placeholder>`
read under the verified identity): the activation audit is written first,
gated on that pre-state, so a duplicate or racy claim produces exactly one
activation event. Privileges then apply only from a refreshed row matching
provider, subject, email AND `active` status. A subject-less caller, a lost
claim, or a row that ended up suspended/archived yields
`403 invite_unbound` / `user_suspended` / `user_archived` — pending invites
never grant role or scope, and never overwrite the winner.

### Identity matching and bootstrap collision

A directory row governs a principal only when subject AND email agree. Same
subject with a different email is an identity anomaly: the row is ignored
(never lent); registration then falls back to that identity's own bootstrap,
never the row's authority. Email lookups match only unclaimed placeholder
rows (`invite:%` / `subject:%`); an already-bound row is never claimable by
another email login. **Before bootstrap self-registration the managed-email
table is checked: an existing row bound to a different subject — e.g. a
suspended managed account whose email also sits in an env allowlist — is
denied `403 identity_conflict` instead of resurrecting env access over it.**
Bootstrap applies only to genuinely unregistered identities, and a
registration race re-reads authoritative state rather than returning stale
access.

## 5. Bootstrap visibility (`envListed`)

Directory rows expose `envListed: { admin, portfolio, grants }` — whether the
email also appears in the server env allowlists. The row wins while it
exists; the flag exists so admins see which accounts would regain bootstrap
authority if a row were deleted directly. Deleting directory rows is not part
of this surface (use suspension/archival, which is audited).

## 6. UI (`admin-app`)

`/users-access` renders `UsersAccessPanel` (Team + Access audit tabs). The
panel reflects server-computed `manageable`/`blockedReason`
(incl. `multi_property`), hides the grant editor for global rows, sends
`isGlobal:false` alongside admin-tier demotions, prompts a dedicated audit
reason per status change, seeds location drafts from in-scope grants only
(out-of-scope grants are shown as preserved), and marks env-allowlisted
accounts. The Worker remains the boundary; UI hiding is never the gate.
`admin-app/lib/api-proxy.ts` already forwards `/api/admin/*`.

## 7. Verification evidence (local, 2026-12-15)

| Check | Result |
| --- | --- |
| `node --test tests/userAdmin.test.ts` | 55/55 (matrix, capability separation, commit-time actor/snapshot races, identity lifecycle, triggers, chunking) |
| `node --test tests/d1ModulesAuth.test.ts` | 14/14 (subject-collision personas stay env-scoped) |
| `node --test tests/tenantScope.test.ts` | 7/7 (tenant binds single-value; cross-tenant denied pre-D1) |
| `npm test` full suite | 1161/1161 (incl. Playwright admin browser E2E) |
| `pnpm run typecheck` / `pnpm run typecheck:admin` | pass |
| `pnpm run lint:controls` | pass — no new control overrides |
| migrations | 0001–0023 continuous; `test:migrate` 15/15; `d1:migrate:check` clean |

Deployed verification (real Access, staging D1, browser evidence) remains a
Gate-2 owner step like the other admin surfaces.

## 8. Files

```
src/types/user-admin-contracts.ts        zod contracts + action taxonomy
migrations/0023_cow163_users_access_guards.sql
worker/user-admin.ts                     directory + grants + audit API (guarded exports)
worker/auth.ts                           applyDirectory overlay, capabilities, identity match
worker/index.ts                          route registration
admin-app/components/users/UsersAccessPanel.tsx
admin-app/app/(admin)/[section]/page.tsx users-access special case
admin-app/lib/blueprint-nav.ts           delivered flag
tests/userAdmin.test.ts                  matrix + negative + race suite
```

## 9. Deferred

- Access group membership is invisible to `envListed` (email-only bootstrap
  visibility); a sync job would record groups in the ledger.
- Email changes after binding: the row keys on subject+email, so an IdP email
  change locks the user out until an admin re-invites (COW-166-adjacent).
- Audit retention/pagination beyond 200 entries (cursor fields exist).
- Deployed Gate-2 evidence with real Access JWTs.
