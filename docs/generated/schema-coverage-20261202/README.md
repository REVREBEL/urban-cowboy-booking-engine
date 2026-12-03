# Database-first schema coverage — candidate review

This is a development schema review, not production certification or an application integration. The populated candidate derives from the December 2 D1 export plus migrations 0006–0008. No D1 deployment or publication state change is required for review.

## Evidence and scope

- 322 source fields across 12 Webflow collections: 293 CSV fields plus 29 API-only fields. API collection definitions and option names are recorded in `webflow-live-field-definitions.json`.
- `source-field-accountability.csv` records each source field, target, comparison status, verified row count and exception IDs. 213 fields verified, 35 staged; remaining 74 have explicit review, mismatch, empty-source or authority dispositions. Source-staged references are not active media placements.
- Physical schema inventory: 96 tables (94 domain tables and two infrastructure tables), 854 columns including generated columns, 178 foreign-key relationships, 216 indexes and 109 triggers. The corresponding accountability CSVs identify columns, source lineage, relationships, index definitions and triggers. Inventory is complete; semantic review is not.
- Raw API extracts remain locally in the review directory as `webflow-omitted-fields-20261202.json` and `webflow-hotspot-source-20261202.json`. Expiring Instagram URL query strings are not committed; the raw local evidence retains them.

## Candidate design decisions

- Room Type Groups and physical buildings are separate entities, connected by explicit membership and association tables. All nine groups and 22 profiles are UUID-matched to the existing registry; physical inventory and class assignments are not invented. Existing room-size display text is retained alongside numeric bounds. Source bed configurations remain separate from actual bed quantities.
- Webflow's global-amenity switch means automatic room inclusion, not tenant-wide availability. The new nullable inclusion flag preserves unknown values, while property assignments restore scope. One missing source property was resolved from four existing room relationships. All 253 existing room amenity relations are preserved.
- 72 amenity types and 75 categories are resolved. Three Policy entries and one Activity remain unclassified rather than being forced into the amenity taxonomy. Conflicting legacy dog/age policy references remain preserved; existing matching rules are not overwritten.
- 423 ordered media source references are staged; 215 have exact candidate asset alias matches. All 238 hotspot records have recovered source file IDs and URLs; 177 have exact candidate asset matches and 61 do not. Geometry has not been verified, and no hotspot is promoted into the active mapping table.
- Existing source differences and publication-safe settings were not overwritten merely to achieve equality. Twelve fields have value discrepancies, two settings fields have configuration differences, and nine event fields require independent transformation review. Metadata retention, content revision ownership, policy assignments, media normalization, and remaining table/column semantics remain open.
- The FK register identifies 37 relationships with child and parent tenant columns but no tenant component in that particular FK. These are review candidates, not 37 proven defects; some are protected by another composite constraint or trigger. Validate parent mutation paths and normalize the final relationship design.

## Validation and reproduction

From repository root, run `node scripts/migrate-d1.mjs --check` and `node --test tests/migrateD1.test.mjs`. The eight-migration check passed, as did all 12 tests. A fresh replay of migrations 0006, 0007 and 0008 over the original populated export passed integrity and foreign-key checks after each migration, removed no tables, reduced no original table row count and matched all 96 candidate table counts. Room profiles and group metadata were also compared against the existing TypeScript registry. No physical inventory was fabricated.

Regenerate source comparisons with `python3 scripts/schema-review/reconcile_source_fields.py ../schema-coverage-candidate.sqlite ../webflow-omitted-fields-20261202.json ../webflow-hotspot-source-20261202.json`. Regenerate schema inventory with `python3 scripts/schema-review/inventory_schema.py ../schema-coverage-candidate.sqlite docs/generated/schema-coverage-20261202`. Both scripts open the candidate read-only.
