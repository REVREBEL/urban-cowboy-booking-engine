# M4 — canonical ownership and lifecycle review

**Historical proposal:** See [owner review corrections](../m4-owner-feedback-v3/README.md) for the current candidate.

**Current review proposal; not approved for deployment.** This supersedes the prior DB-01/02 standards-aligned candidate for the next owner deep dive. It retains the zero-trigger rule and reusable reference vocabularies. Previous M4 candidates and populated M3 source evidence are preserved. The new SQLite file contains zero rows.

## Open the proposal

- `~/Documents/Urban-Cowboy-Database-Review/schema-m4-ownership-v2.sqlite` — empty SQLite schema for DbGate.
- `~/Documents/Urban-Cowboy-Database-Review/schema-m4-ownership.html` — searchable offline table, column and relationship catalog.
- `target-schema.sql`, `tables.csv`, `columns.csv`, `relationships.csv`, `indexes.csv`, `views.csv`: actual physical specification.
- `erd/`: complete and 13 domain-specific ERDs generated from actual FK paths.
- `previous-column-dispositions.csv`: all 954 previous fields have a proposed owner, retained identity or derived relationship.
- `source-field-dispositions.csv`: all 322 prior source-field mappings updated to proposed target paths, not imported values.
- `ownership-review.csv`: implemented proposals and decisions still requiring owner input.
- `validation.json`, `standards-regression.json`, `summary.json`: evidence.

## Six physical tables consolidated or derived

| Former table | Proposed owner | Reason |
|---|---|---|
| location_publications | locations | Current lifecycle and its provenance belong to the property. |
| room_type_publications | room_types | Current publication state belongs to the room type; active merchandising remains separate. |
| content_item_pointers | content_items | Exactly one working revision pointer per content item. Retain the pointer timestamp and same-item FK. |
| rate_card_configuration | rates | Exactly one configuration per rate; theme remains independently reusable. |
| media_version_files | media_versions | Exactly one optional set of file facts per version in the prior model. Separate fact-recording timestamp retained. |
| room_type_group_buildings | derived view | Group members already identify buildings; both directions of set comparison in the populated M3 candidate matched all nine assignments. |

The rate-card consolidation is a proposed simplification of the historical RATE-01 decision; it requires owner approval. Separate media version files could still be justified if multiple physical representations or deliveries per version become required. A separate group/building association is justified only if buildings must be assigned independently of member room types.

The proposal adds missing group editorial fields, group-specific scoped media placements, country code, explicit property timezone, standardized missing entity timestamps, tenant-owned audit logs and consistent amenity FK naming (`amenity_id`). The original source statuses (four published properties; 21 published and one draft room type) remain in the M3 evidence and must be imported without altering those meanings. Existing unknown review status and other nullable historical values remain unknown. Required new property timezone is explicit; IANA validation is an application responsibility. New records default to draft where the new publication columns are introduced.

Status domains stay distinct: editorial draft/published/archived, operational active/enabled, asset lifecycle, recovery status, authorization and review state are not interchangeable. Administrative and domain updates require consistent application-owned timestamps. Unknown historical timestamps should not be presented as verified source dates.

## Current review boundaries

The schema has 98 physical tables, 959 columns, 220 foreign-key relationships, 375 indexes (including 166 automatic indexes), 10 views and zero triggers. The FK and index review found no additional safely removable exact ordered nonpartial nonunique prefixes; workload and unique-key redundancy review are still open. This count includes the new scope-aware group artwork constraints.

The prior 88-trigger disposition register remains the governing workflow contract; update hook queries for the renamed amenity columns and consolidated owner fields at integration. The nine hook families have not been implemented. No application integration or populated reconstruction is performed here.

Open decisions are tracked in ownership-review.csv. In particular, keep typed history separate; do not remove distinct one-to-one records solely because of cardinality when confidentiality, retention, independent lifecycle or access boundaries justify separation. The proposed publication owner consolidation does not settle how structured record and editor revision lifecycle states are kept atomically consistent; that design remains open.

## Reproduction

From repository root, use fresh output SQLite paths:

1. `python3 scripts/schema-review/consolidate_m4_ownership.py ../schema-m4-standards.sqlite /tmp/cowboy-m4-ownership.sqlite docs/generated/schema-coverage-20261202/m4-ownership`
2. `python3 scripts/schema-review/catalog_database_standards.py ../schema-m4-standards.sqlite /tmp/cowboy-m4-ownership.sqlite docs/generated/schema-coverage-20261202/m4-standards docs/generated/schema-coverage-20261202/m4-ownership --dispositions docs/generated/schema-coverage-20261202/m4-ownership/previous-column-dispositions.csv`
3. `python3 scripts/schema-review/test_m4_ownership.py docs/generated/schema-coverage-20261202/m4-ownership/target-schema.sql docs/generated/schema-coverage-20261202/m4-ownership/validation.json`
4. `python3 scripts/schema-review/test_database_standards.py docs/generated/schema-coverage-20261202/m4-ownership/target-schema.sql docs/generated/schema-coverage-20261202/m4-ownership/standards-regression.json`

65 synthetic checks passed, comprising 33 ownership checks and 32 standards regression checks. Of those regression checks, nine only detect violations using read-only views; they do not prove application enforcement.
