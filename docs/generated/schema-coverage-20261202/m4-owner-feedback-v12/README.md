# M4 — Urgency and conversion trigger configuration

Current review candidate, superseding v11.

## Architecture

sys_urgency_triggers registers nine supported rules, their metric/source contracts, units and defaults. urgency_triggers and urgency_trigger_locations store sparse tenant and property overrides. Composite keys prevent cross-tenant assignments. Property override values take precedence over tenant values, which take precedence over system defaults, field by field. NULL means inherit, including thresholds; an explicit zero is not NULL. Property customization requires a tenant parent row. Effective views expose requested_enabled, configuration_valid and enabled (eligible for evaluation, not proof that a signal qualifies). Invalid inherited ranges, missing required thresholds/windows/sample counts and incompatible metric ranges fail closed.

All nine defaults are disabled pending data-source integration. This is a conservative configuration decision, not a change to the current runtime. Verified original scarcity bounds (1–3), rounded savings threshold (1%), positive savings amount and seven-day booked window are retained. Other demand/viewer/rating thresholds and freshness limits are unset rather than fabricated. Savings percentage and amount are separate rules because their units differ. Savings amount thresholds use quote-currency minor units; no comparison across currencies. High Demand Banner uses confirmed bookings for the selected stay dates. Hold Timer requires a verified active inventory hold, not a simulated ten-minute timer. Guest Favourite requires verified ratings and a minimum sample count, not the featured-room flag. Stars is decorative and does not need a trigger.

## Integration requirements

The tables contain configuration only, never live counts or countdown values. Use fresh Mews availability, comparable eligible rate quotes, verified reservations, review ratings and distinct active sessions when available. Current analytics events lack sufficient stay-date context for same-stay claims, and reviews lack numeric ratings. These are prerequisites for later integration, not fields manufactured here. Exclude demo and current-session activity; suppress unsupported, stale or missing signals. An unset max_age_seconds does not waive source freshness. No inventory-hold source is established yet. Do not display a configured rule unless actual data independently satisfies its condition. Dynamic wording must match the real measurement window and count; do not reuse the historical demo cancellation claims. Write-layer validation must enforce metric-specific semantics and reject unsupported template claims. Priority values are initial display ordering, not a mandatory conflict-resolution policy.

## Validation

106 tables, 1,099 columns, 228 FK groups, 380 indexes, 17 views, zero triggers. All 1,054 previous columns and 322 tracked source fields accounted for. 1,271 system seed rows verified. 29 urgency configuration checks and 12 historical avatar checks passed. SQLite integrity and foreign-key checks passed. Strict seed acceptance remains pending 13 tenant reference classifications.

SQLite: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v12.sqlite

HTML: ~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v12.html

Regenerate with apply_urgency_triggers.py, catalog_database_standards.py, build_urgency_manifest.py, seed_reference_data.py, test_urgency_triggers.py and audit_reference_seeds.py.
