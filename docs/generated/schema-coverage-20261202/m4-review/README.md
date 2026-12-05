# M4 — proposed target structure for owner review

**Historical proposal:** See [the standards-aligned revision](../m4-standards/README.md) for the current trigger-free DB-01/DB-02 review.

**Review gate only.** This is one coherent proposed operational schema, not an approved design, migration, production database, or application integration. The proposed SQLite file contains zero rows. M3's populated database and the original D1 export remain unchanged. The next action is the owner's deep dive into tables, fields and relationships; stop before M5.

## Open the review

On the Mac:
- `~/Documents/Urban-Cowboy-Database-Review/schema-m4-review.sqlite` — open in DbGate using SQLite. All proposed tables, columns, keys, constraints, indexes and triggers are present.
- `~/Documents/Urban-Cowboy-Database-Review/schema-m4-review.html` — offline searchable schema browser with 13 functional domains, clickable inbound/outbound relationships, definitions, table SQL and 18 explicit review decisions.

Repository package:
- `target-schema.sql`: exact proposed DDL (no data import).
- `tables.csv`, `columns.csv`, `relationships.csv`: full catalog, including column purpose/type/nullability/default/PK/FK and actual FK cardinality.
- `erd/`: whole-schema and per-domain Mermaid ER diagrams generated from actual FK relationships.
- `indexes.csv`, `triggers.csv`, `views.csv`: complete object inventory.
- `original-d1-column-dispositions.csv`: all 718 original columns across 79 exported tables.
- `m3-column-dispositions.csv`: all 869 M3 columns, including removed/archived fields.
- `source-field-dispositions.csv`: all 322 historical source fields, with proposed destination or archival disposition. This is lineage, not target data parity.
- `review-decisions.csv`: 18 design decisions/questions for the owner, including choices not yet approved.
- `validation.json`, `catalog-summary.json`, `coverage-summary.json`, `index-consolidation.json`: evidence.

## Proposed scope

100 tables, 927 columns (including generated columns), 213 FK relationships, 341 indexes (including automatic PK/unique indexes), 88 triggers and two views. M3 had 94 domain tables, 869 columns, 184 FKs, 268 indexes, 116 triggers and one view. The proposal adds 19 tables and removes 13. The increase is concentrated in previously empty guest/recovery, settings, editorial ownership and matching domains. The index count is deliberately visible for review; no workload benchmarking is claimed.

Business boundaries:
- Mews alone owns live availability, rates, inventory, restrictions, quotes, bookings and payments. D1 retains only stable reference identities and editorial configuration. The proposed stable rate/resource reference types expand the earlier five-type allowlist and require approval.
- Structured domain tables own published business state. Linked editor revisions hold draft/history; the publish transaction must validate and materialize structured fields. Native site settings, location feature copy, Instagram and policy language remain versioned content. Published snapshots are derived projections, never editable masters. Application-level atomic publishing and validation are not implemented in this schema-only phase.
- Guests, consent, saved matches, recovery, delivery and analytics form a restricted logical domain. Physical placement in a separate database versus D1, retention periods, encryption/HMAC key management, contact linkage and delivery policy remain decisions. No guest email plaintext, raw tracking payload, raw share/recovery token or raw reservation capability is stored. Use distinct encryption key namespaces per purpose, a fresh nonce per encryption, keyed HMAC for normalized email, authenticated access and scheduled purge. Ciphertext shapes do not themselves prove application cryptography.
- Import-only records, ambiguous alias claims and source metadata stay in the M3 evidence/archive; they are not operational tables. The M5 import must exclude quarantined aliases, verify geometry, preserve lineage and resolve the outstanding data conflicts.

## Validation and limits

The empty DDL was built and replayed locally; all table insert/update/delete statements compile, views resolve, no nullable singleton text PKs remain, and integrity/foreign-key checks pass. 59 synthetic constraint tests passed. Every claimed physical source target was checked against the proposed schema. These are schema checks, not populated migration, application, production or security certification. Some business rules necessarily require application transactions (e.g., publish projection equality, expiry/consent enforcement and validating cryptographic material); exact semantics are review items. No further live source lookup is needed to review this proposal.

The decision log preserves approved earlier requirements; proposals such as typed assignments/owner relationships, archival separation, private domain placement, settings normalization and new stable reference types are explicitly presented for approval rather than treated as final.

## Reproduce

From repository root, with the M3 and original-export review files on the Mac:

1. `python3 scripts/schema-review/build_m4_proposal.py ../schema-m3-candidate.sqlite /tmp/cowboy-m4-proposal.sqlite docs/generated/schema-coverage-20261202/m4-review`
2. `python3 scripts/schema-review/test_m4_proposal.py docs/generated/schema-coverage-20261202/m4-review/target-schema.sql docs/generated/schema-coverage-20261202/m4-review/validation.json`
3. `python3 scripts/schema-review/generate_m4_review.py ../schema-m3-candidate.sqlite /tmp/cowboy-m4-proposal.sqlite docs/generated/schema-coverage-20261202/m4-review`
4. `python3 scripts/schema-review/finalize_m4_crosswalk.py ../schema-coverage-before.sql /tmp/cowboy-m4-proposal.sqlite docs/generated/schema-coverage-20261202/m3 docs/generated/schema-coverage-20261202/m4-review`

The build refuses to overwrite an existing SQLite destination. No deployment action is part of this package.
