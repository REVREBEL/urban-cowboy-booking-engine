# COW-162 — Menu Builder scope and schema decision

Status: decision recorded — explicit deferral of persistence and guest release. No menu schema is approved or implemented by this document.
Prepared: 2026-12-13 for COW-162.
Extends: D09 of the [COW-142 decision register](./schema-decisions.md), owner-approved 2026-12-08.

## 1. Question

What menu functionality does the blueprint's Menu Builder page intend, what schema would it require, and what is decided for now? The issue forbids persistence against nonexistent tables; acceptance is an owner-approved schema or explicit deferral from release.

## 2. Intended functionality (blueprint v2.9)

| Source | Evidence |
| --- | --- |
| [Registry](./registry.json) | `pages["Menu Builder"]`: navigation `Eat & Drink`, status `audit_pending_ui`, `tables: []`, unresolved: "No dedicated menu schema identified; requires decision." |
| [Admin nav](../../../admin-app/lib/blueprint-nav.ts) | Description: "Food and drink menus, dietary tags, seasonal provisions, and bar specials." Classification `backend-only`, `repoRoute: null`, `isDelivered: false`, owning issue COW-162. |
| Linear relations | COW-162 blocks COW-163, COW-164, COW-165, COW-166 (M6); blocked by COW-155, COW-156, COW-157, COW-158 (M4). |

The sibling page Outlets (COW-161) owns dining spaces, cocktail lounges and operating-hour schedules; any menu model would hang off outlets.

## 3. Evidence: no menu schema exists

| Surface | Menu tables | Evidence |
| --- | ---: | --- |
| Production D1 (captured 2026-12-08) | 0 of 95 | [schema-reference](./reports/schema-reference/2026-12-08T20-29-17-558Z-76175/schema-reference.md) (dated capture; the `current` symlink points here) |
| v10 candidate (M4 baseline) | 0 of 103 | [v10 DDL](../../generated/schema-coverage-20261202/m4-owner-feedback-v10/target-schema.sql) — no menu tables; `outlets` and `ref_outlet_types` present |
| v12 candidate (successor) | 0 of 106 | [v12 DDL](../../generated/schema-coverage-20261202/m4-owner-feedback-v12/target-schema.sql) — zero `menu` matches |
| Live migrations 0001–0008 | 0 | `migrations/*.sql` — zero `menu` matches |
| Legacy Webflow CMS | collection exists, 0 rows | `Menu Items` (`6abc8145eb90b8f4d6d650f4`) is configured in the portal; the 2026-11-15 export is empty; the [source audit](../../source-system-audit.md) records "Empty collection" and explicitly excludes it from migration (§6.4) |
| Booking Worker / admin API | none | No menu-specific data routes, queries or persistence in `worker/` or `admin-app/`. The generic admin `[section]` route serves `/menu-builder` as a read-only blueprint spec view only (no delivered panel, no tables) |

The observed source field surface for `menuItems` is `id`, `name`, `slug` plus Webflow publication metadata (`isDraft`, `isArchived`, `lastPublished`, …) — no pricing, modifier, dietary or availability field was ever exported ([CMS field mapping](../../generated/cms-field-mapping.json), `sourceCollection: "menuItems"`).

Admin runtime state is read-only: route capability `read` ([routes.ts](../../../admin-app/lib/routes.ts)), the generic `[section]` route renders the shared blueprint spec view (`BlueprintSectionView`) with generated specification records, and [adminBlueprint.test.ts](../../../tests/adminBlueprint.test.ts) enforces that Menu Builder is the one classified page with zero tables. Presentation gap: the spec view's inspection dialog shows a generic "Schema Reconciled / UI Delivery Pending" status ([blueprint-section-view.tsx](../../../admin-app/components/admin-shell/blueprint-section-view.tsx)) even though Menu Builder has no schema and its persistence is deferred, so the placeholder does not yet state the deferral explicitly. Changing that shared view affects every blueprint page and is out of scope for this documentation-only issue; it is recorded as follow-up Q6.

## 4. Decision — explicit deferral (D09)

D09 of the owner-approved register states:

> Explicitly defer persistence and guest release. No dedicated menu schema exists in v10 or v12. Do not use generic content sections to fabricate menu pricing, modifiers, availability or ordering. Keep navigation placeholder disabled or read-only with clear status; obtain separate approved menu model and rollout scope.

Owner approval: Gary Stringham, 2026-12-08 — "I approve D01–D10 and the M0 implementation matrix." Recorded in [COW-142](https://linear.app/revrebel/issue/COW-142/resolve-open-schema-and-workflow-decisions) and PR #552 (commit `ff425706`).

Consequences, all in force:

1. No menu persistence, DDL, API or guest behavior ships from this issue.
2. Generic `content_items` / `content_sections` must not be used to fabricate menu pricing, modifiers, availability or ordering.
3. The Menu Builder placeholder stays read-only/disabled with clear status; the current read-only state is verified in §3, including the presentation gap recorded there (the generic spec view does not yet state the deferral — follow-up Q6).
4. Any future menu work requires a separately approved menu model and rollout scope.

## 5. Acceptance mapping

Acceptance: "owner-approved schema or explicit deferral from release." The **deferral** branch is satisfied: D09 is an explicit, owner-approved deferral. This document completes the issue's documentation obligation (intended functionality and the required-schema analysis in §6). No new schema is approved here, and none is required for this issue's acceptance.

## 6. Required-schema analysis (candidate only — not approved DDL)

If the owner commissions a menu model later, the blueprint intent implies these areas. Everything below is inference for planning, explicitly not approved:

| Area | Implication | Precondition |
| --- | --- | --- |
| Menu identity | Menus scoped to outlets/locations; menu sections and items with display ordering | COW-161 outlets model (`outlets`, `ref_outlet_types` exist in the v10 candidate) |
| Dietary tags / allergens | Lookup-backed tags, not free text | D07 reference seeds and approved lookup values (no dietary lookups exist today) |
| Seasonal provisions, bar specials | Availability windows / seasonal flags | Owner scope decision |
| Display pricing | Menu prices are editorial display data; any orderable or transactional F&B must respect Mews authority (D01/D02 pattern) | Owner decision: display-only vs Mews-integrated |
| Dish media | Typed media placement target for menus | D05 pattern; the v10 generated `target_table` has no menu branch |
| Publication | Editorial revision/publication contract if menus are versioned content | D06 pattern |

Alternatives considered:

1. **Dedicated menu tables** (menus, menu items, and their lookups) — the most complete option and fully compatible with D09; it would need the full D01 path (forward migration numbering after approval, rehearsal, cutover gates).
2. **Reuse `content_items` / `content_sections` for display-only editorial menus** — D09 prohibits using generic content sections to fabricate menu pricing, modifiers, availability or ordering; it does not decide whether display-only editorial menus may otherwise use generic content storage. That narrower option remains an unresolved design question for the future menu-model approval (Q1), not a rejected one.
3. **Import from the legacy Webflow `menuItems` collection** — blocked: the source collection is empty (0 rows) and its observed field surface (name/slug only) cannot express the intended functionality.

Confidence: high that no menu schema exists anywhere (verified across all six surfaces above); high that deferral is the approved decision (owner-approved register). The candidate areas are inference from blueprint intent, not owner commitments.

## 7. Gates to un-defer

1. Owner approval of a concrete menu model and rollout scope (the D09 requirement).
2. A pricing-authority decision: display-only vs Mews-transactional.
3. COW-161 outlets availability as the menu anchor.
4. D07 lookup seeds if dietary tags are in scope; the D06 publication contract if versioned; the D05 typed placement if dish media is in scope.
5. D01 migration discipline: no DDL originates from this document; forward numbering, rehearsal and cutover gates apply.

## 8. Open questions for the owner

- Q1. Are menus display-only editorial content, or should any F&B item become orderable/bookable (Mews authority)?
- Q2. Which outlets/locations are in the first rollout scope?
- Q3. Are dietary tags, allergens and seasonal windows in the first scope?
- Q4. Retire the empty legacy Webflow `Menu Items` collection, or keep it for a future import?
- Q5. COW-163–166 are linked as blocked by COW-162; confirm they are gated on this decision record only, not on a menu model.
- Q6. Should the shared blueprint spec view's placeholder presentation be corrected so deferred pages (Menu Builder first) state their deferral instead of the generic "Schema Reconciled / UI Delivery Pending" status? This changes a component shared by all blueprint pages and needs its own scope and approval.

## 9. What this decision does not do

- No DDL, migration, API, persistence or UI change; no guest behavior change.
- Does not approve a menu model or invent columns.
- Does not alter the owner-supplied registry or the approved D01–D10 register.

## 10. Sources

- [v2.9 registry](./registry.json) — Menu Builder page entry and the 103-table candidate inventory.
- [COW-142 decision register](./schema-decisions.md) — D09 and the owner approval record.
- [Source system audit](../../source-system-audit.md) — Menu Items collection, empty export, migration exclusion §6.4.
- [CMS field mapping](../../generated/cms-field-mapping.json) — `menuItems` field dispositions.
- `migrations/0001–0008` and the v10/v12 candidate DDL — absence of menu tables.
- `admin-app/lib/routes.ts`, `admin-app/lib/blueprint-nav.ts`, `tests/adminBlueprint.test.ts` — read-only placeholder state.
- Linear: COW-162, COW-142, COW-161, COW-163–166. GitHub: PR #552.