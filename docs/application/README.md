# Urban Cowboy Booking Engine — Application Documentation

This folder documents the architecture and operating decisions behind the custom Urban Cowboy booking engine.

The goal is to preserve not only what the application does, but why particular implementation choices were made so future changes do not accidentally reintroduce solved performance, availability, merchandising, or API-design problems.

## Current references

- [Cloudflare Next.js Admin Portal foundation](./admin-portal-nextjs-foundation.md) — COW-90 W1.2 application boundary, runtime choices, environment contract and deployment steps.
- [Admin Portal parity matrix](../application/admin-portal-parity-matrix.md) — COW-89 W1.1 capability-by-capability source → destination matrix and migration sequence.
- [Admin blueprint and migration audit](../admin-blueprint/README.md) — COW-141 M0 baseline: v2.9 registry, 30-page control matrix, deployed schema reference and exact migration inventory.
- [Admin Portal auth, sessions and RBAC](./admin-portal-auth-rbac.md) — COW-91 W1.3 Access verifier reuse, capability matrix, protected layout and CSRF.
- [Users & Access administration](./users-access-administration.md) — COW-163 scoped directory, role tiers, `user_locations`, enforcement overlay and audit evidence.
- [Messaging and Booking Recovery](./messaging-and-booking-recovery.md) — COW-164 encrypted guest contacts, purpose-specific consent, simulated delivery leases, Mews live revalidation authority, legacy fencing, and gated rollback procedure.
- [Audit Log and Data Sync](./audit-log-and-data-sync.md) — COW-166 read-only scoped audit ledger with metadata redaction, Mews reference sync health/stale/failure visibility, and authorized idempotent reference sync preserving Mews transactional authority.
- [Admin Portal route and workflow port](./admin-portal-route-port.md) — COW-92 W1.4 route parity, panel reuse, capability gates and legacy defect fix.
- [W1.5 Sync Gate 1 readiness](./admin-portal-gate1-readiness.md) — COW-93 evidence, route/API/auth contract, and open cross-workstream decisions.
- [W1.6 parity closeout](./admin-portal-parity-closeout.md) — COW-94 incremental D1-backed sections, role fix, direct admin routes and remaining gaps.
- [W1.7 Gate 2 acceptance record](./admin-portal-gate2-acceptance.md) — COW-95 W1 evidence, residual scope and joint-gate checklist.

- [Calendar Availability & Rate Snapshot Architecture](./calendar-availability-rate-snapshot.md) — how calendar rates, restrictions, caching, adaptive Mews polling, reservation-triggered refreshes, and the future Connector API migration work.

- [Saved Room Match Email Placeholder](./email-templates/room-match-saved-v1.md) — data contract and implementation TODO for emailing saved matcher results through the cart-recovery/n8n pipeline.
- [Room Discovery & Matcher Flow](./discovery-room-matcher.md) — how the signboard landing screen, full matcher, room-list modal, matched results, sharing, and saved-match tracking fit together.
- [Mews ARI Authority Matrix (COW-105)](./mews-authority-matrix.md) — authoritative operations, prohibited sources, D1 reference-data allowlist, guardrails shared with W1/W2, and the tests enforcing each boundary.
- [COW-217 D1-only guest content cutover](./cow217-d1-cutover.md) — current runtime boundary, fail-closed behavior, route coverage, and verification commands.

- [Catskills Mews Identifiers](../catskills-mews-ids.md#deferred-add-on-delivery-tasks) — includes the deferred Connector API task-creation plan for scheduled add-ons and the certification prerequisite.

## Historical migration references

- [Gate 1 Integration Contract v1.0 (COW-107)](./gate1-integration-contract.md) — proposed pre-cutover contract; use the COW-217 cutover note and canonical API docs for current runtime behavior.
- Earlier W3 cutover, readiness, and provider-dependency documents record the pre-cutover state. They are historical evidence, not current deployment instructions.
