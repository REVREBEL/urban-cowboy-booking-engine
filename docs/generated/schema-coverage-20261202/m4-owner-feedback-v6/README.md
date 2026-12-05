> **Superseded:** See [M4 owner feedback v7](../m4-owner-feedback-v7/README.md) for typed feature copy and icon definitions.

# M4 — System copy catalog and sparse customization

Current candidate, supersedes v5. Prior system settings, typography, rate-card and seed decisions are retained.

## Copy ownership

- sys_app_copy is a global catalog with copy_key, group_name, portal_name, description, default_text, is_global, sort_order and updated_at. No tenant ID or row ownership flag.
- app_copy contains tenant-specific text and optional existing amenity/icon associations. The copy key and scope must match the system definition. app_copy_locations contains same-tenant property overrides and can only reference property-capable copy. Create the tenant parent row as needed for the first property override.
- effective_app_copy and effective_app_copy_locations implement system default, tenant override and property override resolution. Blank or NULL text inherits the next fallback, matching the existing policy-language behavior. This choice is specific to the current copy design; deliberate blank-label support may require a separate future decision.
- Ten policy-language entries are initialized with exact defaults from src/types/policy-language.ts. All permit tenant and property customization. The supplied Webflow field headers map to stable copy keys in policy-language-source-fields.csv. Source metadata is import evidence, not a system copy definition. Only headers and application defaults are available for this change; actual property text and Webflow metadata values are not imported. M5 must reconcile and import verified published source values, and retain revision/source history as evidence. Do not assume a missing source location means a tenant-global override.
- The application policy-language API must read the effective copy resolver at integration; existing runtime adapters remain historical sources until cutover. Copy is presentation text and does not change cancellation/payment rules.

## Validation

102 tables, 1,029 columns, 220 foreign-key groups, 368 indexes, 15 views, zero triggers. All 1,023 previous columns mapped; all 322 prior source fields retain destinations; 21 additional supplied Webflow headers have explicit dispositions. 11 system tables contain 1,180 verified seed rows, including 10 system copy definitions. 27 targeted copy checks, 60 v5 checks and 15 historical seed tests passed. The 13 tenant seed classifications remain pending. The copy catalog is the first ten definitions, not a comprehensive inventory of every application's copy string.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v6.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v6.html

Regenerate using apply_copy_catalog.py from the v5 candidate, catalog_database_standards.py, build_copy_seed_manifest.py, seed_reference_data.py, test_copy_catalog.py and audit_reference_seeds.py.
