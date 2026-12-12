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

See [owner-feedback candidate v12](../generated/schema-coverage-20261202/m4-owner-feedback-v12/README.md) for implementation choices and validation evidence. The two owner-requested names `ref_geo_rules` and `ref_geo_rule_regions` denote rate assignments, not master lookup tables.

## DB-06 — System and tenant reference ownership

- `sys_*` identifies global, fixed, system-owned catalogs. These tables have neither `tenant_id` nor `is_system_owned`. All rows are initialized before tenant creation, managed through version-controlled seeds, and read-only to tenant-facing mutations.
- `ref_*` identifies tenant-scoped reusable reference vocabularies. Each carries `is_system_owned INTEGER NOT NULL DEFAULT 0 CHECK (is_system_owned IN (0,1))`; system-provided defaults and tenant-owned extensions may coexist. Only trusted seed or maintenance code can set ownership or change system-owned rows.
- Seed ownership is not an authorization flag exposed for tenant editing. Preserve tenant-owned records; conflicting seed keys fail rather than overwrite. Application authorization and controlled maintenance enforce system-table write restrictions without triggers.
- The source-controlled [seed manifest](../../seeds/reference-data-manifest.json) records complete system-table rows, tenant seed sets, scope, initialization stage, keys and evidence. All `sys_*` rows are audited; only system-owned `ref_*` rows are audited. Missing, extra, drifted or incorrectly scoped rows fail. Pending definitions block strict acceptance.
- Global catalog initialization runs before tenants. Tenant-scoped seeds, when required, are inserted atomically during tenant creation. Location initialization defaults are explicitly declared if needed. Seed operations are idempotent.
- `ref_geo_rules` and `ref_geo_rule_regions` remain explicit naming exceptions: rate-specific assignments, not reference vocabularies.
- Root `seed.sql` remains the historical property/content import, separate from system and reference data.

Twelve `sys_*` catalogs are now established: border styles, button styles, geographic regions, overlay positions, time units, policy types, web-safe fonts, application settings, application copy, urgency triggers, schema tables and schema fields. The remaining 13 tenant reference vocabularies retain the row-level ownership field.

## DB-07 — Optional rate-card presentation and upload storage (owner-directed)

- `rates` remains the canonical rate record independently of custom presentation. `rate_cards` owns the nine requested card presentation fields, keyed by `(tenant_id, rate_id)`; a rate has zero or one card. A card optionally references a tenant-scoped `ref_themes` record. Rate long description, geographic targeting, access codes and rate order remain on the rate.
- The existing tenant-global Boolean `booking.configurable_rate_cards` gates Rate Cards and Themes UI. The read view `configurable_rate_cards` exposes existing cards only when the effective setting is true and enabled. With the setting off use standard rate presentation; preserve stored cards and themes. The theme resolver prefers an explicit card theme, otherwise the tenant-wide default-theme card. Missing fallback configuration is a setup validation issue, not a reason to disable standard rates. Publication/eligibility remain separate from the feature gate.
- `default_card` and `is_default_theme` remain independent. The latter requires a selected theme and is unique per tenant. Property-level default card selection remains a write-layer contract.
- The canonical artwork fields are nullable `full_card_path`, `compact_card_path`, and `horizontal_card_path` on `rate_cards`. Each stores a stable managed storage key, not a temporary signed URL or local absolute path. Other card-associated media may reference the card through `media_placements.rate_card_id`, but the three named card artwork roles may not be duplicated there. Archive the existing source URLs and resolve verified files to these paths during M5.
- `ref_fonts.source_uri` retains external HTTPS font URLs and bundled asset paths. Nullable `file_path` stores the stable object key for a user-uploaded font (fonts/{tenant_id}/{file_id}.{ext}); resolve it first when present, otherwise resolve source_uri. The application validates tenant-owned upload keys and resolves delivery.
- Dedicated upload roots are `fonts/` and `rate-cards/`. Managed font keys follow `fonts/{tenant_id}/{file_id}.{ext}`; card artwork follows `rate-cards/{tenant_id}/{rate_id}/{variant}/{file_id}.{ext}`, where variant is full, compact or horizontal. The application owns tenant authorization, file validation, storage-key generation, delivery resolution and safe replacement/deletion. Keep permanent keys in the database. Local review upload roots are created separately from the SQLite file; production storage provider/binding and upload endpoints remain integration work.

## DB-08 — System configuration catalog and typography validation (owner-directed)

- `sys_schema_tables` and `sys_schema_fields` are global system metadata, seeded from the canonical schema catalog, with no tenant copies. Field labels and help text are maintained centrally. Regenerate and audit the metadata against the exact schema during development and before release.
- `sys_app_settings` contains system definitions, types, allowed scope, UI labels, descriptions and JSON defaults. New tenants inherit defaults without creating override rows. `app_settings` stores only tenant-specific settings and associations; retained type and scope columns form a composite FK to the system definition and cannot drift. `app_settings_locations` stores permitted property overrides and requires a same-tenant parent setting row. Create that parent if necessary when creating the first property override.
- The five existing property controls are registered in `sys_app_settings`: `booking.enable_feature_section`, `booking.production_layout`, `booking.demo_layout`, `booking.enable_demo_engine`, and `booking.enable_event_dates_quick_selection`. Feature Section, Production Layout and Demo Layout are tenant-global. Enable Demo Engine and Enable Event Dates Quick Selection are location-capable. Application defaults remain card/card for layouts and false for switches. Layout options card/photo are validated by the existing typed application schema. M5 maps former site-settings JSON values to the approved global or location scope, reconciling conflicts across properties before choosing a global value; preserve historical revisions, and resolve the legacy section key enableFeatureSection to booking.enable_feature_section in the runtime resolver. Per-card feature copy/icon configuration remains property content.
- Resolution: enabled property override, then tenant value when present, otherwise system default. A disabled property override falls back to its parent; a disabled tenant setting gates the capability. The effective settings views provide this resolution. Configurable Rate Cards is tenant-global, default false, and activation enables the configuration surfaces without fabricating rate cards, themes or property overrides. UI wiring is a later integration task.
- COW-146 compatibility adapter: deployed D1 still has the eight immutable migrations, so it has no `sys_app_settings` table and `app_settings_locations` stores assignments only. The Worker resolver reads the nine v10 definitions from `sys_app_settings` when present, otherwise from the checked-in typed mirror, and writes property values to `app_settings_locations.value` when that column exists. On deployed D1 it stores the same typed JSON in a derived same-tenant `app_settings` row keyed `<definition>.locations.<locationId>` with a `locations` target, keeping the non-global parent row required by scope. No rows are written for untouched controls, and the three v10 property settings pinned global by legacy triggers (`member_rates`, `rate_geo_targeting`, `configurable_rate_cards`) keep a global parent while their property values stay in derived non-global rows. No migration or data deletion is performed.
- `ref_fonts.fallback_font_code` is required and references the fixed `sys_websafe_fonts` vocabulary. Default is the approved generic sans-serif family. Derive fallback label and CSS stack from that row. `source_uri` retains external or bundled font locators; `file_path` is the separate nullable upload key.
- `ref_colors.hex_value` is TEXT, exactly seven characters, leading # and six hex digits. Reject non-TEXT storage, embedded NUL, invalid digits, short/long forms and alpha channels. Only uppercase A–F is accepted. Validate and normalize valid lowercase or mixed-case inputs before writing in the canonical write layer and M5 importer. The database rejects noncanonical values on insert and update.

## DB-09 — System copy definitions and sparse overrides

- `sys_app_copy` owns copy keys, UI labels, descriptions, default text, sort order and scope. Initialize once with no tenant ID or ownership flag. Tenant-managed values live only in `app_copy`, with property overrides in `app_copy_locations`. Use the composite scope FK and same-tenant location FK to prevent unauthorized scope changes.
- Resolve property text, then tenant text, then system default; absent or blank policy-language overrides inherit the fallback. Create the tenant parent only when required. System definitions are maintained by the seed process.
- Seed the ten policy-language definitions from the existing application defaults; the supplied Webflow headers are explicitly dispositioned in the v6 source mapping. Actual source metadata and custom values must be reconciled during M5, with published values distinguished from drafts. Preserve historical source/revision evidence. Presentation labels do not define cancellation or payment rules.
- Integration must read the effective copy views rather than duplicate current copy authority across the old CMS and new override tables. Audit system copy definitions before launch and extend the catalog as other supported copy keys are identified.

- Feature Section has nine system copy definitions: headline, paragraph and icon for each of three slots. The six text and three bundled SVG defaults reproduce existing application fallbacks. `value_type` distinguishes text from icon definitions and is enforced through composite FKs. Icons are overridden via tenant-scoped registry IDs on `app_copy` or `app_copy_locations`; the system default icon path is separate. The effective property view resolves only active icons available at that property, then falls back to the bundled path. The canonical write layer must enforce location eligibility. Property icon backlinks participate in `icon_links`. The existing feature-section setting controls visibility. Import verified Webflow feature overrides during M5 and preserve prior feature revisions as historical evidence, not duplicate live authority.

- The nine system setting definitions use the approved scope split: New Uploads, Configurable Rate Cards, Enable Feature Section, Production Layout and Demo Layout are global within the tenant; Member Rates, Rate Geo Targeting, Enable Demo Engine and Enable Event Dates Quick Selection are location-capable. Visual Rate Product Card is retired as a redundant legacy setting. Historical source values remain import evidence. Feature copy and icons retain location customization.

## DB-10 — Curated Instagram feed

- `instagram_posts` is the canonical property-scoped curated feed. Store name, slug, permalink, shortcode, username, media route classification, plain and rich caption, sort order, lifecycle status and publication timestamps as dedicated fields.
- The hosted Image references a same-tenant media asset; the original Instagram Image URL is distinct source information. Preserve the historical Webflow payload and staged source references as evidence; do not fabricate media asset IDs or conflate an Instagram post route with a specific image format. Enforce property availability and media identity in the canonical write layer.
- Normalize archived/draft flags to status, preserve source item identity and timestamps during M5 import, and keep CMS-specific collection and locale IDs in the source archive. The existing 20 historical posts are validated against the new table, not imported into the schema-only candidate.

## DB-11 — User profile avatars

- Optional `users.avatar_asset_id` references the same tenant's `media_assets` record and resolves its current version. Clear the reference to remove an avatar. Validate image media type, authorize account-scoped uploads and private delivery, and exclude profile images from public galleries in the canonical application layer.

## DB-12 — Verified urgency trigger configuration

- `sys_urgency_triggers` defines supported conversion signals, source/metric contracts and defaults. `urgency_triggers` and `urgency_trigger_locations` store sparse tenant and same-tenant property overrides. Resolve each field from property to tenant to system. Invalid inherited configurations are not eligible for evaluation.
- All nine new rules default disabled. Preserve verified scarcity and savings thresholds, and seven-day booked wording; leave unknown demand, viewer, rating and freshness thresholds unset. Separate percentage and monetary savings rules by unit. Stars is decorative.
- Configuration is not live evidence: evaluate only verified, fresh availability, reservation, review, analytics, quote or inventory-hold inputs. No synthetic viewer/booked counts, popularity, holds or countdowns. Actual same-stay analytics context and numeric review ratings remain integration prerequisites. Unset age limits do not waive freshness; template wording must match the actual window and verified metric. The write layer must validate metric semantics and claims.

## Review gate

The original M4 candidate contained 88 triggers. The [standards-aligned review candidate](../generated/schema-coverage-20261202/m4-standards/README.md) implements zero triggers, neutral reference naming and direct foreign keys for the identified single-choice relationships. Its trigger replacement register maps 19 triggers to declarative constraints and 69 to nine shared application-hook contracts. Hook implementation and atomic/concurrent mutation validation are required before operational use. Reference data, remaining domain ownership and final cardinality decisions remain subject to owner review. Continue to expand this working document with the remaining naming, identity, lifecycle, authority, security, retention and governance rules as the owner reviews them.

Technical references: [SQLite CREATE TRIGGER](https://www.sqlite.org/lang_createtrigger.html), [D1 Database API — batch](https://developers.cloudflare.com/d1/worker-api/d1-database/).
