# V14 design-system audit

Run `node audit-design-system.mjs FILE [--audit|--dry-run|--fix] [--strict|--strict-all]`.

- `--strict` exits non-zero only when **violations** exist (allowing manual-review candidates to pass CI).
- `--strict-all` exits non-zero when any violation or manual-review candidate remains.

### V14 Improvements
- **False-positive elimination:**
  - `DS-011` excludes list `Edit`/`View` buttons that already carry `button outline` or `button secondary`.
  - `DS-012` validates `data-component` attributes against `registry.components` in `design-system.rules.json` (`shadcn-switch`, `number-stepper`) and only flags unregistered components.
  - `DS-005` expands specialized interactive surface recognition (`collection-card`, `catalog-item`, `tile`, `tile-mini`, `admin-image`, `available`, `lock-badge`, `context-link`) and strips `${...}` interpolations before matching static base classes (fixing `lib-tab${...}`).
  - `DS-003` excludes approved inline label/icon micro-gaps (`.admin-field-label`, `.user-field-label` 4–8px) and `DS-004` excludes `input[type=color]`.
  - `DS-014` records nearby CSS selector hints and excludes explicit `[data-border-intent="guide"]` / `.photo` / `.guide` selectors.
- **Violation vs. Manual Review split:** Every finding is classified as either `violation` (definite missing token, legacy alias, unregistered component, or rogue static button) or `review` (semantic checks like `.eyebrow`, `<h1>`, inline layout styles, dynamic template buttons, or guide-border verification), rendered in dedicated report tables.

Run `node --test button-registry.test.mjs` for regression fixtures.
