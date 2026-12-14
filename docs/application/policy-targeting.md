# Policy definitions, assignments and rate geo targeting (COW-157)

Migration `0020_policy_and_geo_targeting.sql` implements the policy/targeting part of the
owner-approved M4 contract (D04, D07). It is a forward migration: the eight original
migrations stay immutable.

## Authority

| Concern | Authority |
| --- | --- |
| Reusable definition, guest-facing copy, cancellation thresholds | `policies` |
| Where a definition may be used | `policies.availability_scope` + `policy_availability_locations` |
| Which entity a policy applies to, at what order/priority and when | `policy_assignments` |
| Policy type vocabulary | `sys_policy_types` (`property`, `room_type`, `rate`) |
| Cancellation threshold unit | `sys_time_units` (`hours`, `days`; a legacy unit still referenced by a policy is preserved) |
| Rate geographic eligibility | `ref_geo_rules` + `ref_geo_rule_regions` keyed by `sys_geo_regions` |
| Rate Geo Targeting switch | `app_settings.booking.rate_geo_targeting` (property-capable Boolean) |

`ref_geo_rules` / `ref_geo_rule_regions` are rate-scoped assignments, not master
vocabularies. Live prices, sellability and reservation actions remain Mews-owned.

## Assignment rules

One assignment names exactly one level:

- global: no target row; requires portfolio access to write.
- property: `location_id`, for a `property` policy.
- room type: `room_type_id`, for a `room_type` policy.
- rate: `rate_id`, for a `rate` policy.

The database enforces the target/type pair, same-tenant composite foreign keys, unique
assignment per definition and target, complete booking/stay windows (a time requires its
date), full date+time ordering, equal-priority overlap rejection, and availability coverage
when a definition is location-scoped. `worker/policies-admin.ts` validates the same rules
first and shares issue codes with the editors through `src/shared/policy-targeting.ts`.

Unknown availability is never treated as global. Global assignments are refused for
location-scoped definitions.

## Rate geo targeting

The 0003 per-rate JSON rows (`booking.rate_geo_targeting.rate.<rateId>`) are migrated to
`ref_geo_rules`; selected regions move to `ref_geo_rule_regions`. Modes are preserved
exactly: `none`, `exclude_us`, `exclude_north_america`, `international_all`,
`international_selected`. The migration aborts on an unknown mode, region or stale region
combination instead of guessing, and keeps the original payload in `rate_geo_rule_lineage`.
Rules are edited per rate and authorized through the rate's property.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/admin/policies/lookups` | Types, time units, regions, tenant locations/rates/room types |
| `GET/POST /api/admin/policies` | List and create definitions |
| `GET/PATCH/DELETE /api/admin/policies/:id` | Definition detail and lifecycle |
| `PUT /api/admin/policies/:id/availability` | Scope and available properties |
| `GET/POST /api/admin/policies/:id/assignments` | Definition assignments |
| `PATCH/DELETE /api/admin/policies/:id/assignments/:assignmentId` | One assignment |
| `GET/PUT /api/admin/policy-targets/:target/:id/assignments` | Contextual lists for `locations`, `rooms`, `rates` |
| `GET/PUT /api/admin/rates/:id/geo-targeting` | Mode and region rows for one rate |

The admin app embeds the assignment editor in Locations, Rooms and Rates; the Policies
section owns definition editing and the Rate Targeting card owns geo rules.

## Verification

`tests/policyTargeting.test.ts` covers legacy-to-M4 parity (policy targets, windows,
editorial links, icon links, geo modes/regions), conflict aborts, database guards, shared
validation and the Worker handlers. `pnpm run d1:migrate:check` replays the whole chain.
