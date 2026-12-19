# V9 design-system audit package

Use `urban-cowboy-admin-blueprint_compliance-v9.html` as the updated blueprint.

## Remediation policy
- The fixer only changes buttons when an exact registered `data-*` mapping, a specifically registered page/navigation identifier, or an existing valid variant is present.
- There is no default/fallback variant and no suffix/label guessing. Unknown or ambiguous buttons are left unchanged and remain audit/review candidates.
- A missing variant is not permission to assume `primary`, `outline`, or any other style.
- Existing `button` variants are preserved. The secondary-to-outline conversion remains a one-time migration already applied to the blueprint, not a recurring rule.

## Audit Logs controls
- Search and date inputs use the same global form control height, padding, border width, and input radius tokens as other form fields.
- Search remains full-width and filters the current tenant's audit rows as the query changes.
- Date filters are inclusive and compare normalized calendar dates, independent of the time portion of `created_at`.
- From/To inputs constrain one another with `min` and `max`; an inverted range is rejected with an inline message.

## Run
`node audit-design-system.mjs FILE --dry-run`
`node audit-design-system.mjs FILE --fix`

Unknown button classifications are deliberately not auto-corrected.

V10: shared hover and size contract, hidden sidebar scrollbars, restored stepper-btn class. Run `python check-variants.py BLUEPRINT` for computed-style samples in Chromium (set CHROMIUM_PATH if needed). This test uses injected component specimens, not full route traversal. The static remediation retains V9's explicit-only mapping policy.
