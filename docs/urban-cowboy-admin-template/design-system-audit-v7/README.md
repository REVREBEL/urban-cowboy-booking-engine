# Design system audit V4
Requires Node.js. Run `node audit-design-system.mjs PATH --dry-run` to preview, `--fix` to apply (timestamped backup), `--audit` to report, or `--strict` to fail on remaining candidates. Reports are written beside the script. `applied-changes.json` records the bundled V4 migration.

V4 expands literal stylesheet remediation for recognized field/row spacing, radius aliases and selected border widths. It does not rewrite JavaScript-generated markup or infer button semantics. Static exclusions distinguish specialized control dimensions and route fallback definitions from standard control violations. These are not runtime validation. Remaining rules use heuristic matching; review cascade, guide intent and component registry before applying further changes.

Optional browser check: install Python Playwright and Chromium (`python -m playwright install chromium`), then `python audit-browser.py PATH`. Browser report is separate.

## V5 button registry
`button-registry.mjs` defines exact attribute mappings and action suffix mappings. Exact mappings take precedence. Unknown controls and specialized classes remain for review. The V5 blueprint migrates standalone `btn` references and includes semantic color mappings. `applied-changes.json` records initial remediation. Browser verification is separate.

## V6
Column filters are cumulative and case-insensitive. Button findings include complete markup when a closing tag is found, static labels and nearby function/record/heading hints (not verified routes). Exact label mappings extend the existing registry; unknown dynamic labels and specialized controls remain review candidates. Disabled shared buttons use muted semantic tokens in the V6 blueprint. Run the same CLI commands as V5 with the V6 filename.

## V7 regression repair
Run the fix against the blueprint with `node audit-design-system.mjs FILE --fix`. The migration updates legacy selectors and markup together, installs the shared button contract, and corrects login/home variants. Legacy scoped CSS remains; specialized controls and list-hover findings are not closed by this repair. Migration is logged as one contract-level change; subsequent edits use offsets in the migrated source.

Run `python check-buttons.py FILE` after installing Playwright and Chromium (`python -m playwright install chromium`). Optionally set CHROMIUM_PATH to an installed Chromium executable. This checks computed styles for the three reported buttons using inline document loading, not full route traversal.
