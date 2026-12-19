# V15 design-system audit (Static + Rendered Layout)

### 1. Run rendered browser layout audit (2-level route & record-editor traversal)
```bash
python3 audit-browser.py ../urban-cowboy-admin-blueprint-v15.html
```
Traverses every top-level `[data-nav]` section **and** clicks into the first record editor (e.g. `Events -> Sample evening event`) at `1440x1000` to measure real DOM geometry and write `browser-report.json`:
- **DS-001 (Rendered Breadcrumbs):** Flags plain-text `/` or `.eyebrow` paths missing `<nav aria-label="Breadcrumb">` and clickable parent links.
- **DS-003 (Rendered Form Spacing & Collisions):** Flags stacked `.admin-field` / conditional field blocks closer than `16px` (`--ap-form-row-gap: 24px`) and touching/overlapping controls (`< 4px`, such as `[Remove image]` touching file inputs or `Alt text` labels).
- **DS-013 (Route Coverage):** Flags routes rendering `Layout not yet developed.`.
- **DS-015 (Action Bar Compliance):** Flags editor/publication action groups (`Delete`, `Cancel`, `Preview`, `Save draft`, `Publish changes`) that stack/wrap vertically on desktop (`> 6px` vertical delta), lack `>= 8px` horizontal button spacing, or omit a shared `.action-bar` / `[data-action-bar]` container.

### 2. Run static audit & unified HTML report
```bash
node audit-design-system.mjs ../urban-cowboy-admin-blueprint-v15.html [--dry-run|--fix] [--strict]
```
Automatically ingests `browser-report.json` (when present) into `design-system-report.html` and `design-system-report.json`, separating **Rendered layout findings**, **Static violations**, **Manual review candidates**, and **Approved exclusions**.

### 3. Regression tests
```bash
node --test button-registry.test.mjs remediate.test.mjs
```

Rendered status is **Not tested** when no usable browser report exists; JSON rendered counts are null. Static strict mode remains independent of browser execution.
