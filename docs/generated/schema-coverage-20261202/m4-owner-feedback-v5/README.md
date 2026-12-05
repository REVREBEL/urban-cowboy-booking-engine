> **Superseded:** See [M4 owner feedback v6](../m4-owner-feedback-v6/README.md) for the system copy catalog.

# M4 — System catalogs, sparse settings and typography validation

Current schema review candidate. Supersedes v4; retains the rate-card separation and artwork paths. This is a local review schema with seeded system catalogs and no tenant/property records.

## System ownership

Ten system catalogs use `sys_*`, no tenant_id and no is_system_owned. Six fixed vocabularies moved from ref_* (border styles, button styles, overlay positions, time units, geographic regions and policy types); all policy types now exist once for all tenants. Added sys_websafe_fonts and sys_app_settings, and globalized schema_tables and schema_fields. Thirteen tenant-scoped master ref_* tables retain is_system_owned with default 0. Rate geography assignment exceptions remain unchanged.

## Settings and UI

sys_app_settings defines supported keys, labels, types, JSON defaults and global scope. Seed definitions are grounded in the historical M3 records: four booking capabilities (Configurable Rate Cards, Rate Geo Targeting, Member Rates, Visual Rate Product Card) default false, and the existing new-icon global default is true. Five additional property-capable settings are registered: Enable Feature Section (false), Production Layout (card), Demo Layout (card), Enable Demo Engine (false), and Enable Event Dates Quick Selection (false). Defaults and scope follow src/types/site-settings.ts; the allowed layout values are card and photo. Layout enum validation remains in the application schema; database validation enforces the declared JSON value type.

app_settings stores sparse tenant overrides and tenant associations; its setting key, type and scope are constrained by a composite system-definition FK. app_settings_locations keeps same-tenant, property-capable overrides. The first property override needs its tenant parent row. The effective_app_settings and effective_app_settings_locations views resolve system defaults, tenant overrides and allowed property overrides. A disabled tenant setting gates the capability. Disabling a location override reverts to the parent value. configurable_rate_cards reads the effective tenant setting and retains theme fallback. No placeholder cards/themes or per-tenant setting copies are fabricated. UI integration and trusted system-table write authorization remain subsequent work.

The five former site_settings JSON values map to app_settings_locations.value during M5, using booking.* keys and a tenant parent setting where required. Historical revisions and their section relationships are retained; they are not a second runtime settings authority. Feature headlines, descriptions and icons remain location-specific feature content, not setting values. The existing enableFeatureSection section key maps to booking.enable_feature_section when integrating the new resolver. Reconcile published/source discrepancies before importing actual property values.

## Typography and color

ref_fonts.fallback_font_code is required, defaults to sans_serif, and references sys_websafe_fonts(code). The 11 approved fallback choices provide name and CSS family, with no duplicated strings on the font. Source URI supports URL and uploaded path. ref_colors enforces TEXT storage, six hex digits with leading #, no embedded NUL, no alpha, and no invalid characters. Both letter cases are accepted. Future write layer normalizes case.

## Seed data and schema metadata

The canonical v2 manifest contains 1,163 system-owned rows: 18 fixed vocabulary records, 11 font choices, 10 application settings, 101 table definitions and 1,023 field definitions. Table/column labels and descriptions are generated from the current schema catalog; relevant historical labels/tooltips are retained. The historical v1 manifest remains for prior review candidates. All 13 unresolved tenant seed sets remain tracked; strict seed acceptance is not yet passed.

## Validation

101 tables, 1,023 columns, 219 FK groups, 364 indexes, 13 views, zero triggers. All 1,022 preceding columns have dispositions: 1,013 retained or mapped, 9 redundant ownership/scope columns removed. All 322 source fields have verified destinations. 60 v5 checks passed, plus 15 historical seed regression tests. The local database passes integrity and foreign-key checks; all 1,163 global seed rows match the manifest.

Review SQLite: `~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v5.sqlite`
Review HTML: `~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v5.html`

Regenerate using apply_system_catalog.py, catalog_database_standards.py, build_system_seed_manifest.py, seed_reference_data.py, test_system_catalog.py, and audit_reference_seeds.py. The current review candidate remains distinct from the older DbGate review database; no D1 deployment is performed.
