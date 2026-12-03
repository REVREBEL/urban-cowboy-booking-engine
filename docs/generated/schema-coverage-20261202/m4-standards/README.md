# M4 standards-aligned proposal — DB-01 / DB-02

**Historical proposal:** See [the canonical ownership revision](../m4-ownership/README.md) for the latest review candidate.

This supersedes the earlier M4 **schema proposal** for the next review, not its historical evidence. It is empty and trigger-free; no operational database deployment or application integration has occurred. The earlier review database and populated M3 candidate remain unchanged.

## Open the current proposal

- `~/Documents/Urban-Cowboy-Database-Review/schema-m4-standards.sqlite` — actual empty SQLite proposal for DbGate.
- `~/Documents/Urban-Cowboy-Database-Review/schema-m4-standards.html` — searchable offline catalog with fields, relationships and exact SQL.
- `target-schema.sql`, `tables.csv`, `columns.csv`, `relationships.csv`, `indexes.csv`, `views.csv` — current physical specification.
- `reference-dispositions.csv`, `prior-m4-column-dispositions.csv`, `source-field-dispositions.csv` — explicit change and lineage registers, covering all 927 previous columns and 322 historical source fields.
- `trigger-dispositions.csv` — all 88 original triggers with original SQL, replacement owner and invariant contract.
- `validation.json` and `summary.json` — schema validation and object counts.

## Reference naming and cardinality

Eleven reusable existing vocabularies now use neutral `ref_*` names. The former bed list describes named configurations, so it becomes `ref_bed_configurations`; the independent `ref_bed_types` master holds atomic bed categories. `room_type_bed_types` is a genuine quantity junction, not a lookup. No compound configuration has been decomposed into invented bed quantities.

The single-choice group, room class and named bed configuration junctions are replaced by nullable direct foreign keys on `room_types`. Individual rooms may override their named configuration. The group/building junction and publication-state tables remain pending explicit review; legacy descriptive room flags also remain pending confirmation of their semantics.

Reusable colors, fonts, font pairs, button styles, border styles and overlay positions are modeled separately. Themes reference stable codes; original hex values are mapped to reusable color records in M5. Existing optional custom font overrides remain pending a separate typography ownership review. Styling vocabularies do not force unrelated tenants to share a palette. Fixed global styling options are separate from tenant-owned colors and fonts. The current target contains 104 tables, 954 columns, 227 foreign keys, 380 indexes (including automatically created PK/unique indexes) and nine views. The net four-table increase comes from seven reusable vocabularies minus three single-value junctions. Index workload review remains open.

## Trigger disposition

All 88 SQL triggers are removed. Nineteen former triggers are replaced by declarative constraints (including already-existing composite FKs, Boolean checks, validated color references and a nullable generated property scope FK for snapshots). The other 69 are assigned to nine shared application hook responsibilities below. Read-only audit views expose cross-row violations; they are not enforcement mechanisms. Existing `icon_links` remains a derived view, so no backlink synchronization is required.

| Hook | Responsibility | Required transactional behavior |
|---|---|---|
| registryRevision | Tenant registry concurrency revision | Increment once per committed logical registry mutation; guard stale mutations. |
| scopeAssignments | Global/location availability and room eligibility | Validate parent and child changes, remove restrictions on global transition atomically, reject stranded relations. |
| editorialOwnership | Structured draft, publication and owner scope | Validate owner identity, property scope and lifecycle; materialize structured fields and pointers together. |
| eventRecurrence | Frequency and weekday compatibility | Validate child writes and parent transitions; remove weekdays or reject before one-time conversion. |
| hotspotEligibility | Pin publication and parent eligibility | Validate effective amenity membership, exclusions, placement, version and geometry; reject or explicitly unpublish before invalidating changes. |
| policyScope | Policy availability and typed assignments | Validate targets and both directions of location scope; reject stranded assignments. |
| immutableIdentity | Asset/version ownership | Exclude immutable identity/owner columns from mutable inputs; maintenance uses explicit verified procedures. |
| roomComposition | Physical/virtual composition | Reject physical parents, self-reference and cycles; guard parent kind changes and replace links explicitly. |
| tenantProvisioning | Reference vocabulary initialization | Create tenant and approved default reference data in one batch; seed global vocabularies separately. |

The future canonical write layer owns all these contracts. Hooks return prepared statements and the table/service entry point submits the atomic batch. Every dependent mutation must use the same authorization, identity and optimistic-concurrency guards; zero-row writes must not create side effects. Cross-row validation must be evaluated within the atomic guarded operation, not solely through a preliminary read. Implementation and concurrency tests are required before operational use. Direct maintenance/import must validate all invariant views and apply equivalent rules. The previous trigger-backed tests are historical evidence, not tests of the new application hooks.

## Validation

32 targeted synthetic checks passed (22 structural constraint checks, nine violation-detection checks, one derived-view check). The full schema builds, every table's DML and all views compile, and integrity and foreign-key checks pass. The review file contains no data. Hook implementation, complete regression testing, seed/reference data and populated reconstruction remain later work. Review the new reference names, typography, single-choice cardinality and scope ownership before accepting the final schema.

## Reproduce

From repository root, use a fresh SQLite output filename:

1. `python3 scripts/schema-review/apply_database_standards.py ../schema-m4-review.sqlite /tmp/cowboy-m4-standards.sqlite docs/generated/schema-coverage-20261202/m4-standards`
2. `python3 scripts/schema-review/test_database_standards.py docs/generated/schema-coverage-20261202/m4-standards/target-schema.sql docs/generated/schema-coverage-20261202/m4-standards/validation.json`
3. `python3 scripts/schema-review/catalog_database_standards.py ../schema-m4-review.sqlite /tmp/cowboy-m4-standards.sqlite docs/generated/schema-coverage-20261202/m4-review docs/generated/schema-coverage-20261202/m4-standards`
