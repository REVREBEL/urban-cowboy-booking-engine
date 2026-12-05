> **Superseded:** See [M4 owner feedback v8](../m4-owner-feedback-v8/README.md) for corrected setting scopes and uploaded font paths.

# M4 — Feature section copy and icon definitions

Current candidate, supersedes v6. Adds nine system copy definitions for the three date-selection feature cards, preserving all prior policy-language, settings and rate-card decisions.

## Definitions and inheritance

Each feature slot has independent headline, paragraph and icon keys under feature_section. The six text defaults and three bundled SVG paths come from the existing FALLBACK_PILLARS in src/journey/PhotoArrival.tsx; the paths exist in public assets. These are existing Urban Cowboy-specific fallbacks, not new generic brand copy.

sys_app_copy adds value_type (text/icon) and default_icon_path. app_copy and app_copy_locations carry the constrained type; property icon overrides use a same-tenant icon_id FK. Text overrides remain separate. All nine definitions allow property overrides. The existing Enable Feature Section setting controls visibility; no content is automatically activated. Effective property text inherits property, tenant, system. Icons resolve active property-available property selection, then eligible tenant selection, then bundled fallback. The property view excludes inactive or unavailable icons from selection; canonical write hooks must also validate active/location eligibility during integration. icon_links includes property icon references using JSON array [copy_id, location_id] as target_id.

All nine existing Webflow feature fields are mapped to typed app_copy_locations overrides. Prior location_feature revisions and staged icon source references are historical evidence retained for M5 reconciliation, not parallel runtime authority. Actual source data is not imported in this schema review. The original content section relationships remain as legacy evidence until reconstruction and resolver integration.

## Validation

102 tables, 1,034 columns, 221 FK groups, 369 indexes, 15 views, zero triggers. All 1,029 preceding columns and 322 source fields accounted for. 11 system catalogs contain 1,194 verified rows, including 19 copy definitions. 25 feature copy tests and 27 v6 copy regression tests passed. SQLite integrity and FK checks passed. Strict acceptance remains pending 13 tenant seed classifications. System table authorization and runtime resolver wiring are subsequent integration work.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v7.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v7.html

Regenerate with apply_feature_copy.py, catalog_database_standards.py, build_feature_copy_manifest.py, seed_reference_data.py, test_feature_copy.py and audit_reference_seeds.py.
