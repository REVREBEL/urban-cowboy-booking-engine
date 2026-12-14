# Extras and Upgrades merchandising (COW-158)

Status: implemented contract for the M4 extras/upgrades slice. Owner-approved
quantity contract recorded 2026-12-14.

## Authority

Mews remains the only live availability, price, quote, reservation and
settlement authority ([Mews ARI authority matrix](./mews-authority-matrix.md)).
D1 owns editorial copy, ordering, property assignments, quantity requests,
media identity and stable Mews product references. No column in `extras`,
`location_extras` or `upgrades` can supply a price or availability, and the
merchandising resolver rejects price/availability-shaped fields.

The booking Worker sends Mews a **set** of product ids (`ProductIds`) for quote
and reservation. It never sends a count, and no D1 row is forwarded to Mews.

## Canonical model

| Table | Purpose | Key columns |
| --- | --- | --- |
| `extras` | One editorial extra card | `name`, `item_name`, `short_description`, `long_description`, `slug`, `mews_product_id`, `icon_media_asset_id`, `quantity_cap`, `enable_quantity`, `sort_order`, `status` |
| `location_extras` | Property assignments | `(tenant_id, location_id, extra_id)` |
| `upgrades` | Room/experience upgrade merchandising | `name`, `description`, `priority`, `audience_rule`, `room_rule`, `media_asset_id`, `location_id`, `status` |

`extras.status` and `upgrades.status` are constrained to
`draft | published | archived`. `quantity_cap` cannot be negative.
`icon_media_asset_id`, `upgrades.media_asset_id` and `upgrades.location_id` are
tenant-scoped composite references.

## Resolution contract

`src/lib/extrasMerchandising.ts` is the single presentation contract:

- **Name resolution** - `item_name` (the merchandised menu label), then `name`,
  then the row id. `slug` falls back to the row id, never to a Mews id.
- **Copy** - cards prefer `short_description`, detail prefers
  `long_description`; each falls back to the other.
- **Ordering** - `sort_order`, then resolved name, then id. Upgrades order by
  `priority` descending, then name, then id. Ordering never depends on
  `created_at` or insertion order.
- **Media** - the first non-excluded `media_placements` row for the extra
  (ordered by `display_order`), then `icon_media_asset_id`. Asset identity
  only; URL building stays in the media registry.
- **Property scope** - no `location_extras` row means tenant-wide; one or more
  rows restrict the extra to those properties. Upgrades use their direct
  `location_id`, with `NULL` meaning tenant-wide. Scope is editorial, never
  Mews availability.
- **Mews product reference** - `mews_product_id` is trimmed and treated as a
  stable alias key. It is deliberately **not unique**: several cards may share
  one Mews product (Celebration Cake and S'mores Kit do today). Grouped cards
  are presentation alternatives for one bookable unit; unbound cards are not
  bookable. The reference is never a whitelist that filters live Mews products.
- **Quantity** - see below.

## Approved quantity contract

Owner decision, 2026-12-14: **request-only quantity**, counted **per room per
stay**.

1. `quantity_cap` is the maximum number of units a guest may request for one
   Mews product in one booked room across the stay.
2. The request control appears only when `enable_quantity = 1` **and**
   `quantity_cap > 1`. Missing, zero or negative caps resolve to one unit.
3. Mews books and prices exactly one unit of the product. The Mews quote and
   reservation payload are unchanged by the requested quantity.
4. Extra units are carried as a request: in the add-on preference, the
   reservation notes ("extra units billed by the front desk") and cart
   tracking (the tracking webhook forwards the request; the v12 cart model
   stores it as `booking_cart_extras.quantity` - D1 persistence is downstream
   and is not verified here).
5. The guest UI must label extra units as a front-desk request, never as a
   priced line. Per-person and per-night interpretations are not adopted.
6. Several cards may alias one Mews product, but only one presentation per
   product is active. Saving a card's request normalizes its sibling alias
   cards to one unit, so the ceiling holds per Mews product, not per card.

Consequences: a guest who requests two of an item pays the Mews price for one
unit online and settles the rest with the property. That is the only contract
that neither invents a Mews capability nor silently drops the request.

## Read paths

- Guest: `GET /api/content/add-ons` (`worker/add-on-adapter.ts`) keeps the
  published-revision, property-scoped, parity-checked read and merges with live
  Mews products by `mewsProductId` (`src/lib/addOnMerchandising.ts`). Mews stays
  the source of price and charging mode.
- Admin: `GET /api/d1/add-ons` and `GET /api/content/upgrades` use the same
  scoped helpers in `worker/d1.ts` (`listScopedAddOns`,
  `listScopedExtraAssignments`, `listScopedUpgrades`). The extras response adds
  each row's `locationIds`; ordering is deterministic.

## Migration 0019

`migrations/0019_cow158_extras_upgrades_merchandising.sql` (apply-once,
transaction-required) rebuilds `extras` and `upgrades` and recreates
`location_extras` to match the owner-approved v12 target. Rollback:
`scripts/d1-rollback/0019_cow158_extras_upgrades_merchandising_down.sql`.

Because SQLite cannot add CHECK/composite-FK constraints in place, the
migration parks child rows (`location_extras`, `editorial_entity_links`) in
transaction-local tables, swaps the parent, and restores the rows before
COMMIT. Foreign keys stay enabled for the whole transaction, so a failure
rolls back every statement and row.

Preflight before a remote apply: every `extras.status` is already
draft/published/archived, every `quantity_cap >= 0`, and every non-null media or
location reference resolves to a same-tenant parent. The migration deliberately
**aborts** on an orphaned reference instead of nulling it: discarding a source
reference silently would lose provenance. Audit first, decide per row, then
re-run:

```sql
SELECT 'extras.icon', e.id, e.icon_media_asset_id
  FROM extras e
 WHERE e.icon_media_asset_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM media_assets m
                    WHERE m.tenant_id = e.tenant_id AND m.id = e.icon_media_asset_id);
SELECT 'upgrades.media', u.id, u.media_asset_id
  FROM upgrades u
 WHERE u.media_asset_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM media_assets m
                    WHERE m.tenant_id = u.tenant_id AND m.id = u.media_asset_id);
SELECT 'upgrades.location', u.id, u.location_id
  FROM upgrades u
 WHERE u.location_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM locations l
                    WHERE l.tenant_id = u.tenant_id AND l.id = u.location_id);
```

## Verification

- `tests/extrasMerchandising.test.ts` - name/copy resolution, ordering, property
  scope, quantity policy and clamping, product grouping/aliases, media
  resolution, authority guard, and a booking regression that the Mews payload
  remains a product-id set without a quantity.
- `tests/d1SchemaContracts.test.ts` - canonical row contracts and rejection of
  invalid status/quantity values.
- `node scripts/migrate-d1.mjs --check` - applies and validates all migrations,
  foreign keys and integrity.
