# COW-217 — D1-only guest content cutover

Guest-facing editorial content is served from canonical D1. The booking Worker
does not call Webflow, shadow-read Webflow, cache Webflow responses, or fall back
to another content provider. Mews remains authoritative for availability,
prices, reservations, and other booking transactions.

## Route boundary

The cutover covers guest reads for add-ons, buildings, locations, policy
language, rate cards, room-type reviews/descriptions, site settings, and
`/api/studio/config`. Room galleries, amenities, and hotspots are also overlaid
from published D1 data. Existing paths, response envelopes, property scoping,
and tenant authorization remain part of the route contract.

When D1 is missing, unavailable, ambiguous, or incomplete, routes return an
explicit error (`503` for unavailable/incomplete D1, `404` for an unknown
explicit property, or `400` for invalid/ambiguous scope). Empty collections are
successful only when the canonical D1 state explicitly declares a valid empty
collection. Studio config preserves its public disabled envelope and fails
closed.

Property bindings resolve configured Mews identity to a unique tenant-scoped
D1 location. `WEBFLOW_LOCATION_ITEM_ID` and Webflow source flags are not part
of the runtime contract.

## Contract and evidence

- [`../api/route-matrix.md`](../api/route-matrix.md) is the route and handler
  discovery source.
- [`../api/route-evidence.md`](../api/route-evidence.md) records bundled Worker
  dispatch/status/shape evidence and rejects attempted Webflow egress.
- [`../api/d1-audit-evidence.md`](../api/d1-audit-evidence.md) records D1 read
  fixtures, mutations, independent read-back, and explicit failure outcomes.
- [`../api/README.md`](../api/README.md) documents auth, tenant/property scope,
  storage, and the write/read-back verification procedure.

Regenerate the API deliverables after a route, handler, migration, or proxy
allowlist change with:

```bash
node scripts/api/generate-route-inventory.mjs
node scripts/api/generate-openapi.mjs
node scripts/api/generate-route-matrix.mjs
node scripts/api/generate-route-evidence.mjs
node scripts/api/generate-d1-evidence.mjs
node scripts/api/verify-api-contract.mjs
```

The older W3 flag-flip runbooks and Webflow dependency inventories describe the
pre-cutover state and are historical only; do not use them to configure or
operate the current Worker.
