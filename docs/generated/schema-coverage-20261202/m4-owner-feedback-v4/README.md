> **Superseded:** See [M4 owner feedback v5](../m4-owner-feedback-v5/README.md) for the system catalog, settings split and validated fallback/color references.

# M4 — Rate-card separation and upload storage

Current review candidate, superseding v3. No operational D1 deployment. The 15 global reference seeds are preserved, with no tenant or property records. See v3 for prior decisions and the reference seed registry.

## Rate structure

- `rates` owns rate identity, name, long description, eligibility, dates, external rate product ID, access codes, geographic settings and sort order.
- `rate_cards` has a tenant-first primary key `(tenant_id, rate_id)` and a cascading foreign key to rates. There is at most one optional card per rate. Nine fields moved from rates: eyebrow, headline, description, cta_label, theme_id, desktop_overlay_position_code, mobile_overlay_position_code, is_default_theme, default_card. Created/updated timestamps belong to the card.
- `ref_themes` remains reusable; the three theme/overlay FKs remain on cards. Explicit theme overrides the single tenant default-theme card. The default-card flag is independent.
- The existing `booking.configurable_rate_cards` tenant-global Boolean gates the rate-card and theme configuration UI. `configurable_rate_cards` exposes existing card rows and effective theme only when enabled and true. UI integration must hide both configurable surfaces when off and use standard presentation, preserving stored configuration. The view is not a publication or access filter.
- Rate policies and existing editorial aggregate remain rate-owned. Additional media placements reference the card using its rate key. The three named artwork variants are directly owned by the card, and duplicate full/compact/horizontal card placements are rejected. Clear other card media placements before deleting the card.

## Upload storage

| Column | Storage locator |
|---|---|
| rate_cards.full_card_path | rate-cards/{tenant_id}/{rate_id}/full/{file_id}.{ext} |
| rate_cards.compact_card_path | rate-cards/{tenant_id}/{rate_id}/compact/{file_id}.{ext} |
| rate_cards.horizontal_card_path | rate-cards/{tenant_id}/{rate_id}/horizontal/{file_id}.{ext} |
| ref_fonts.source_uri | external HTTPS URL, bundled path, or fonts/{tenant_id}/{file_id}.{ext} |

All three artwork paths are nullable, with blank values rejected. Source URLs for the three historical offer-card images remain archived and will be resolved into canonical upload keys during M5; no file availability or geometry is invented. The previous ref_fonts.source_url is renamed source_uri and retains its nullable TEXT representation. Local dedicated upload staging folders are created at `~/Documents/Urban-Cowboy-Database-Review/uploads/fonts/` and `~/Documents/Urban-Cowboy-Database-Review/uploads/rate-cards/`. Their tenant subdirectories will be created on upload. These are local review staging roots; the production provider and upload/delivery integration have not been configured. Do not store signed URLs, absolute host paths, or unvalidated user-provided traversal keys.

## Validation

99 tables, 1,022 columns, 219 FK groups, 356 indexes, 11 views, zero triggers. All 1,015 previous columns have physical destinations and all 322 source fields have updated dispositions. 33 targeted tests cover optional cards, tenant-scoped relationships, setting gate, theme fallback, distinct artwork paths, duplicate artwork placement rejection, URL/path font locators, delete behavior, and SQLite integrity. Fifteen global reference seed records match the manifest; 13 definitions remain pending. The prior revision's tests are retained as historical evidence; application integration remains separate.

Review SQLite: `~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v4-final.sqlite`
Review HTML: `~/Documents/Urban-Cowboy-Database-Review/schema-m4-owner-feedback-v4.html`

Regenerate with split_rate_cards.py against the v3 SQLite candidate, then catalog_database_standards.py with the generated previous-column-dispositions.csv, test_rate_card_split.py, and audit_reference_seeds.py.
