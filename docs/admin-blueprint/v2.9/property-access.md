# COW-144 — authorization boundary and endpoint inventory

## Deployment contract

The Worker and admin application must use the same trusted Access issuer/audience,
tenant binding and explicit grant configuration. No implicit portfolio grant is
derived from the admin role. Configure the existing admin email/group role
allowlists separately from `PORTFOLIO_ADMIN_EMAILS`, `PORTFOLIO_ADMIN_GROUPS`
and `PROPERTY_GRANTS`. A property grant is a verified Access property claim or
a server-side email/group mapping to canonical D1 location IDs (JSON object
mapping identity to ID arrays, or the supported semicolon-delimited mapping).
Only an explicit trusted portfolio grant permits all-property access. Do not
use display names or assume slugs are IDs. Missing grants deny private requests.
The owner must approve the actual identities and location IDs before deployment;
no production grants are seeded by this change.

Both applications expose the grant bindings through their deployment configuration.
The server obtains the authorized locations from the Worker, intersects them
with its verified session and displays those canonical IDs. Local preview is
explicitly loopback-only and is not production authorization.

## Private Worker routes

All entries require a verified Access identity, configured tenant, and explicit
property grants. A caller's tenant cannot override the bound tenant. Portfolio
means an explicitly granted portfolio principal, not merely an admin.
Scoped reads validate the requested location against the tenant and principal;
omitted/all scope is forbidden for restricted principals. Shared workflows
without proven property-level write isolation are deliberately portfolio-only.

| Method and route under /api | Role | Scope / ownership |
| --- | --- | --- |
| GET admin/property-scope | viewer | Canonical authorized D1 locations |
| GET content/events, d1/add-ons, content/offers, content/upgrades | viewer | Property-filtered tenant queries |
| GET admin/rooms, admin/media | viewer | Property-filtered tenant queries |
| GET recovery | admin | Guest-session tenant and property |
| GET analytics/summary | viewer | Portfolio; tenant aggregation |
| GET admin/icons | viewer | Portfolio; optional verified location filter |
| POST admin/icons, admin/icons/check; PATCH admin/icons/:id/scope | admin | Portfolio; tenant-owned registry |
| POST admin/amenities-features; PATCH admin/amenities-features/:id/scope or /icon | admin | Portfolio; tenant-owned registry |
| GET/POST admin/app-settings; PATCH admin/app-settings/:id | admin | Portfolio; tenant settings |
| GET admin/site-settings | admin | Portfolio; verified location filter |
| GET content/editor/items | admin | Portfolio; verified location filter |
| POST content/editor/items; GET/PATCH content/editor/items/:id; PATCH /:id/metadata; POST /:id/publish or /rollback | admin | Portfolio; tenant-owned item and verified location |
| GET admin/amenities, admin/rooms/:id/amenities, /photos, /hotspots | viewer | Portfolio; tenant-owned room and shared catalog |
| POST admin/rooms/:id/hotspots; PATCH/DELETE /hotspots/:pin; POST /hotspots/publish, /rollback, /plan, /apply | admin | Portfolio; tenant-owned room and hotspot |
| POST content/snapshots, content/snapshots/rollback; GET content/parity | admin | Portfolio; tenant snapshot operations |
| GET content/snapshots/:collection (non-D1 mode) | viewer | Portfolio; verified location filter |
| GET content/events/venues; POST content/events/preview | admin | Portfolio; shared event editor |
| GET content/events/occurrences | viewer | Portfolio; verified location filter |

The admin shell enables scoped operational read panels only where actual queries
honor the selection. Shared editors and portfolio aggregation are unavailable in
a property selection; selecting portfolio requires an explicit portfolio grant.
All selected-property changes remount the panel and carry scope on API requests.

The public published-content listing remains bound to a configured tenant and
excludes inconsistent foreign location references. D1 published snapshots,
public booking content and Mews guest flows retain their existing public
contracts. The old exported fetchD1Content/fetchD1Module helpers have no current
callers; private module routes require Access. The same-origin admin proxy
forwards the verified assertion and cannot bypass the Worker's authorization.

## Verification and schema boundaries

`tests/d1ModulesAuth.test.ts` replays all eight deployed migrations, checks
composite foreign keys, exercises signed principals through the actual Worker
dispatcher and admin proxy, rejects unsupported mutations and verifies the
production audit actor without a test-only compatibility view. The
`adminShell.test.ts` and `adminShellBrowser.test.ts` tests exercise selection,
grant changes, scope-dependent requests and unavailable controls. Module-specific
tests cover tenant ownership, role checks and the existing portfolio workflows;
auth and tenant-scope tests cover authentication and private data boundaries.
Separate tenant/location foreign keys are not claimed to be composite keys;
the service checks actual location ownership. No applied migration is modified.

## COW-145 reference lookup contract

`GET /api/admin/references` requires a verified viewer and the same canonical tenant/property checks as scoped module reads. It returns only named location and room-type records within the selected scope, and existing amenity category/type records for explicitly authorized portfolio requests. No guest-session inventory, synthetic reference data, or new tenant seeds are exposed. Creation of amenities/features requires existing active category and type rows for the authenticated tenant, in addition to the existing portfolio admin gate. Color persistence remains deferred to COW-156.
