# Database Architecture & Governance Standards

**Status:** Living working standard — M4 owner review, 2026-12-02.

This document governs the clean SQLite / Cloudflare D1 schema proposal. Owner-directed rules are recorded as requirements; additional recommendations remain proposed until approved. The [database decision log](database-decision-log.md) preserves historical decisions. The [M4 schema review](../generated/schema-coverage-20261202/m4-review/README.md) is the candidate to evaluate against these standards, not an approved deployment.

## DB-01 — Reference data and naming (owner-directed)

Reusable reference vocabularies belong to the business concept, not their first consumer. Use neutral plural `ref_*` names: `ref_bed_types`, `ref_colors`, `ref_fonts`, `ref_button_styles`. Entity-specific names are appropriate for truly exclusive vocabularies (e.g. `offer_statuses`). Reference codes remain stable independently of labels. Naming does not determine scope: system-wide, tenant-owned and property availability are distinct decisions.

A single-choice relationship uses a direct foreign key on the consuming entity. A genuine many-to-many relationship uses a junction named after both participants. For example, `room_type_bed_types(room_type_id, bed_type_code, quantity)` references `room_types` and `ref_bed_types`. Quantity belongs to the relationship. Other consumers can reference `ref_bed_types` directly without depending on room types. Enforce uniqueness and scope in the database. Do not introduce junctions for a single-valued relationship merely to avoid a direct foreign key.

Review each lookup against this rule across every domain. The master bed vocabulary represents individual bed categories; a named sleeping configuration (such as King and Queen Mixed) requires a distinct documented representation. Do not invent component quantities from ambiguous source labels.

## DB-02 — Trigger-free operational schema (owner-directed)

Target: **zero SQLite triggers**. Shared mutation behavior moves to a centralized database access layer. Keep declarative structural integrity: primary keys, foreign keys, NOT NULL, UNIQUE, CHECK, generated columns where appropriate, and explicit referential actions. Preserve tenant/property integrity with composite keys and constraints wherever expressible.

Proposed module boundaries follow the owner's framework:

- `src/db/index.ts`: D1 binding and typed database helpers.
- `src/db/tables/`: table-specific CRUD and authorized mutation entry points.
- `src/db/hooks/`: reusable cross-table mutation/validation helpers returning prepared statements.
- `src/db/lookups/`: reusable reference-data queries.

All operational writes must pass through the canonical database access layer. Combine the primary mutation and dependent statements in one `db.batch()` on the same database; hooks must not execute independent transactions. Restrict direct console and script writes to controlled maintenance/import operations that enforce equivalent rules and run integrity reconciliation. A trigger-free target does not waive any existing invariant: inventory every trigger and assign its replacement to a declarative constraint, derived view, shared write hook or explicit retirement with justification. Test inserts, updates, deletes, parent mutations, rollback, concurrent/stale writes and tenant isolation. Application integration follows schema approval.

## DB-03 — Proposed refinements for owner review

- One writable authority per business fact. Prefer a derived query/view over a materialized backlink or duplicated fact unless a measured requirement justifies materialization. The current `icon_links` view derives backlinks from canonical icon foreign keys; retain it unless materialization is necessary.
- Hooks must not assume a successful statement affected a row. Guard dependent writes with the persisted parent state and the same tenant/authorization/version conditions as the primary mutation; test no-op and stale mutations. A read before a batch is not a substitute for an in-batch concurrency guard. Use explicit conflict handling, not broad error suppression. D1 rolls back a failed batch but a zero-row update is not a statement failure.
- Do not create a lookup for every fixed Boolean or technical state. Review whether each vocabulary is configurable, reusable business data or a closed implementation discriminator.

## DB-04 — Canonical ownership and lifecycle (proposed for owner review)

- A single-valued relationship or current-state extension belongs on its owning record unless a distinct security, retention, lifecycle, independent reuse or multiplicity requirement justifies a separate table. Preserve genuine histories and independently restricted capabilities.
- Derived relationships are not separately writable. Do not maintain a second copy of a relationship that is already completely established by another canonical relationship.
- Use descriptive plural snake_case entity names, `ref_*` for reusable vocabulary, `*_id` for entity identities and `*_code` for stable reference codes where the reference is keyed by code. A composite tenant/property relationship remains explicit. Preserve agreed domain terms and review existing ID-to-code conversions rather than blindly renaming imported IDs. Use the same FK name for the same concept across consumers.
- Mutable domain entities should have a creation timestamp and an update timestamp where meaningful. All timestamps represent UTC instants unless explicitly a local calendar date/time. Application mutations own timestamp updates; missing historical timestamps remain unknown, and new import timestamps must not be misrepresented as historical facts.
- Draft/published/archived are editorial states. Operational active/enabled, visibility, authorization, technical review and recovery status are separate concepts. Do not collapse distinct lifecycle axes into a global status lookup. Preserve provenance and history separately from current state.
- Property timezone must be explicitly configured; validate the IANA zone in the write layer. Address country codes use uppercase two-letter codes where known. Tenant-specific audit records require a valid tenant and structured object metadata.

The [canonical ownership proposal](../generated/schema-coverage-20261202/m4-ownership/README.md) applies these candidate rules while retaining the prior zero-trigger and reference naming standards. It is not yet owner-approved. The detailed ownership review register identifies unresolved domain semantics and potential further consolidation.

## DB-05 — Owner review refinements

- Use `code` as the primary reference key for reusable master vocabularies; tenant-owned vocabularies use `(tenant_id, code)`. Junction and assignment keys describe their actual relationships; do not invent reference codes for assignments. Reference lookup tables are the sole vocabulary authority; avoid duplicate enum CHECKs unless a fixed technical discriminator actually determines a structural invariant.
- Nullable typed-owner FK indexes must be partial on non-null owner values. Reuse matching partial unique indexes rather than duplicating them. Nullable-scope uniqueness must explicitly protect the global NULL case.
- Mutable tables require `updated_at TEXT NOT NULL DEFAULT (datetime('now'))`; the canonical write layer sets it explicitly on update. Append-only/immutable history is exempt. Use tenant-first composite keys on tenant-scoped junctions.
- Keep reusable styling in `ref_themes`, `ref_fonts`, `ref_font_pairs` and the style/color reference tables; rate-specific overlay positions and default-theme selection belong on `rate_cards`, which is an optional one-to-one presentation extension of `rates`. `default_card` independently selects the default offer card. A card's explicit `theme_id` wins; when absent, resolve the theme from the tenant's unique row marked `is_default_theme=1`. That default-theme row must have a non-null `theme_id`. No duplicate flat typography fields. Use property-scoped reviews with an optional same-property room type. Require draft default for editorial status fields.
- Do not retain `publication_state_source`, `publication_source_snapshot_date` or `publication_updated_at` on `locations` or `room_types`. They are migration/provenance metadata, not canonical property attributes; current state is `status`, and general modification is `updated_at`.
- Use one strongest scoped FK when overlapping FK paths represent the same relationship. Retention cascades must be tested with actual deletes and all relevant dependents, including session/cart analytics.

See [owner-feedback candidate v4](../generated/schema-coverage-20261202/m4-owner-feedback-v4/README.md) for implementation choices and validation evidence. The two owner-requested names `ref_geo_rules` and `ref_geo_rule_regions` denote rate assignments, not master lookup tables.

## DB-06 — System-owned reference data and initialization

- Every master reference vocabulary table (`ref_*`) must include `is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1))`. `1` means the row is maintained by the application and its version-controlled seed definition; `0` means the row is not system-owned; authorized ownership and editing follow the table scope (tenant-scoped or global). The flag is row-level, not a claim that the entire table is system-owned.
- Only trusted database initialization, tenant bootstrap, and controlled maintenance code may set or change `is_system_owned`. Tenant-facing CRUD must not edit or delete system-owned rows and must not allow a tenant to promote its own row to system ownership. Seed updates may update only rows already marked system-owned; a key collision with a tenant-owned row is an audit error, not permission to overwrite it.
- Maintain a source-controlled registry at [`seeds/reference-data-manifest.json`](../../seeds/reference-data-manifest.json), with operating instructions in the [seed registry guide](../../seeds/README.md). It records each master reference table, global or tenant scope, initialization stage, user-facing classification, whether seed data is required, exact expected system-owned records, and the status of any unresolved seed definition. A table with tenant scope is seeded only after its tenant row exists; do not hardcode tenant IDs into shared seed definitions.
- Database-global reference rows initialize after schema creation. Tenant-scoped reference rows initialize after tenant creation and before tenant configuration or dependent records are created. Location-scoped defaults, if later required, must be separately declared and run after location creation. Tenant bootstrap must run atomically with tenant creation and be idempotent.
- The manifest is the authoritative seed inventory. A seed runner applies only complete manifest entries, explicitly sets `is_system_owned=1`, and preserves tenant-owned rows. The audit compares the manifest to the database and reports missing records, unexpected system-owned records, value drift, incorrect ownership flags, unregistered `ref_*` tables, and incomplete seed definitions. Its report also lists system-owned keys and per-table counts for a single consolidated audit view. Run the audit after database initialization, after each tenant bootstrap, and before schema acceptance. Pending definitions are visible review debt and fail the strict acceptance audit.
- `ref_geo_rules` and `ref_geo_rule_regions` are explicit naming exceptions: despite their `ref_` prefix, they are rate-scoped configuration/assignment tables, not reusable reference vocabularies, and therefore do not carry `is_system_owned` or appear in the seed manifest.
- The existing root `seed.sql` is the Webflow property/content import, not the canonical reference-data seed registry. Keep these responsibilities separate.

The current manifest defines the three non-user-facing policy types (`property`, `room_type`, `rate`) as tenant seeds. The remaining reference-table seed requirements and record definitions are deliberately marked for owner review rather than guessed.

## DB-07 — Optional rate-card presentation and upload storage (owner-directed)

- `rates` remains the canonical rate record independently of custom presentation. `rate_cards` owns the nine requested card presentation fields, keyed by `(tenant_id, rate_id)`; a rate has zero or one card. A card optionally references a tenant-scoped `ref_themes` record. Rate long description, geographic targeting, access codes and rate order remain on the rate.
- The existing tenant-global Boolean `booking.configurable_rate_cards` gates Rate Cards and Themes UI. The read view `configurable_rate_cards` exposes existing cards only when the effective setting is true and enabled. With the setting off use standard rate presentation; preserve stored cards and themes. The theme resolver prefers an explicit card theme, otherwise the tenant-wide default-theme card. Missing fallback configuration is a setup validation issue, not a reason to disable standard rates. Publication/eligibility remain separate from the feature gate.
- `default_card` and `is_default_theme` remain independent. The latter requires a selected theme and is unique per tenant. Property-level default card selection remains a write-layer contract.
- The canonical artwork fields are nullable `full_card_path`, `compact_card_path`, and `horizontal_card_path` on `rate_cards`. Each stores a stable managed storage key, not a temporary signed URL or local absolute path. Other card-associated media may reference the card through `media_placements.rate_card_id`, but the three named card artwork roles may not be duplicated there. Archive the existing source URLs and resolve verified files to these paths during M5.
- `ref_fonts.source_uri` replaces `source_url`. It accepts an external HTTPS font URL, bundled asset path, or managed font object key. The application resolves these locators at delivery.
- Dedicated upload roots are `fonts/` and `rate-cards/`. Managed font keys follow `fonts/{tenant_id}/{file_id}.{ext}`; card artwork follows `rate-cards/{tenant_id}/{rate_id}/{variant}/{file_id}.{ext}`, where variant is full, compact or horizontal. The application owns tenant authorization, file validation, storage-key generation, delivery resolution and safe replacement/deletion. Keep permanent keys in the database. Local review upload roots are created separately from the SQLite file; production storage provider/binding and upload endpoints remain integration work.

## Review gate

The original M4 candidate contained 88 triggers. The [standards-aligned review candidate](../generated/schema-coverage-20261202/m4-standards/README.md) implements zero triggers, neutral reference naming and direct foreign keys for the identified single-choice relationships. Its trigger replacement register maps 19 triggers to declarative constraints and 69 to nine shared application-hook contracts. Hook implementation and atomic/concurrent mutation validation are required before operational use. Reference data, remaining domain ownership and final cardinality decisions remain subject to owner review. Continue to expand this working document with the remaining naming, identity, lifecycle, authority, security, retention and governance rules as the owner reviews them.

Technical references: [SQLite CREATE TRIGGER](https://www.sqlite.org/lang_createtrigger.html), [D1 Database API — batch](https://developers.cloudflare.com/d1/worker-api/d1-database/).
