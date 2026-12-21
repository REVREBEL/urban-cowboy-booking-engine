# Application Theme Token Map

This document inventories the application-specific `--ap-*` CSS custom properties found in the current Urban Cowboy admin blueprint and records how they connect to the editable theme variables. It is a reference for implementation and theme handoff; it does not change runtime behavior.

## Mapping model

The theme editor exposes the semantic design tokens (`--background`, `--foreground`, `--primary`, etc.) and the four font inputs (`--font-display`, `--font-sans`, `--font-serif`, `--font-mono`). Application tokens are an abstraction layer consumed by admin UI components. Where an `--ap-*` token aliases a semantic token, changing the semantic theme value updates the application token automatically through `var(...)`.

`--spacing` is the spacing scale used by dimensional mappings (`calc(var(--spacing) * N)`). `--radius` is the shared corner-radius token. Literal values and fallback values are called out explicitly.

## Current blueprint application tokens

| Application token | Mapping / default | Purpose |
|---|---|---|
| `--ap-border` | `var(--border, #e5e5e5)` | Border color fallback used by blueprint sections and separators. |
| `--ap-button-accent` | `var(--accent)` | Accent button background. |
| `--ap-button-accent-foreground` | `var(--accent-foreground)` | Text/icon color on accent buttons. |
| `--ap-button-border-width` | `1px` | Button border thickness. |
| `--ap-button-destructive` | `var(--destructive)` | Destructive button background. |
| `--ap-button-destructive-foreground` | `var(--destructive-foreground)` | Text/icon color on destructive buttons. |
| `--ap-button-disabled` | `var(--muted)` | Disabled button background. |
| `--ap-button-disabled-foreground` | `var(--muted-foreground)` | Disabled button text/icon color. |
| `--ap-button-icon-padding` | `8px` | Button icon spacing/padding. |
| `--ap-button-outline` | `var(--background, #fff)` | Outline button surface. |
| `--ap-button-outline-border` | `var(--input, #aaa)` | Outline button border color. |
| `--ap-button-outline-foreground` | `var(--foreground, #171717)` | Outline button text/icon color. |
| `--ap-button-padding` | `calc(var(--spacing) * 4)` | Standard button padding scale. |
| `--ap-button-primary` | `var(--primary)` | Primary button background. |
| `--ap-button-primary-foreground` | `var(--primary-foreground)` | Text/icon color on primary buttons. |
| `--ap-button-radius` | `var(--radius)` | Button corner radius. |
| `--ap-button-secondary` | `var(--secondary)` | Secondary button background. |
| `--ap-button-secondary-foreground` | `var(--secondary-foreground)` | Text/icon color on secondary buttons. |
| `--ap-card-border-width` | `1px` | Card border thickness. |
| `--ap-card-padding` | `calc(var(--spacing) * 9)` | Standard card padding. |
| `--ap-card-padding-compact` | `12px` fallback at use site | Compact card padding; referenced with a local fallback rather than a global token declaration. |
| `--ap-card-radius` | `var(--radius)` | Card corner radius. |
| `--ap-control-height` | `54px` fallback at use site; a local rule also uses `calc(var(--spacing) * 10)` | Shared minimum/target height for form controls and toggles. |
| `--ap-control-py` | `calc(var(--spacing) * 2)` | Vertical control padding. |
| `--ap-font-body` | `var(--font-sans)` | Body copy font. |
| `--ap-font-button` | `var(--font-serif)` | Button text font. |
| `--ap-font-eyebrow` | `var(--font-mono)` | Eyebrow/overline font. |
| `--ap-font-headline` | `var(--font-display)` | Headline/display font. |
| `--ap-font-label` | `var(--font-serif)` | Form and interface label font. |
| `--ap-font-number` | `var(--font-mono)` | Numeric/data font. |
| `--ap-font-subheading` | `var(--font-serif)` | Subheading font. |
| `--ap-form-column-gap` | `calc(var(--spacing) * 6)` | Horizontal gap between form columns. |
| `--ap-form-label-gap` | `calc(var(--spacing) * 2)` | Gap between a field label and its control. |
| `--ap-form-row-gap` | `calc(var(--spacing) * 6)` | Vertical gap between form rows. |
| `--ap-input-border-width` | `1px` | Input/select/textarea border thickness. |
| `--ap-input-padding` | `calc(var(--spacing) * 3)` | Input content padding. |
| `--ap-input-radius` | `var(--radius)` | Input/select/textarea corner radius. |
| `--ap-list-hover-multiplier` | `2` | Multiplier used by list-item hover treatment. |
| `--ap-muted` | `#777` fallback at use site | Muted helper/status text where no explicit alias is declared in the blueprint. Semantically align with `--muted-foreground`. |
| `--ap-muted-foreground` | `#737373` fallback at use site | Muted secondary text; semantically aligns with `--muted-foreground`. |
| `--ap-secondary-hover-strength` | `10%` | Strength of secondary-surface hover adjustment. |
| `--ap-secondary-ink` | `var(--foreground, #171717)` | Foreground/ink color on secondary surfaces. |
| `--ap-secondary-surface` | `var(--background, #fff)` | Secondary surface background. |
| `--ap-section-gap` | `calc(var(--spacing) * 6)` | Standard spacing between section elements. |
| `--ap-section-major-gap` | `calc(var(--spacing) * 18)` | Larger separation between major sections. |

## Font mapping contract

These seven mappings were explicitly specified for the application font roles:

| Application font token | Theme editor font token | Mapping |
|---|---|---|
| `--ap-font-body` | `--font-sans` | `var(--font-sans)` |
| `--ap-font-headline` | `--font-display` | `var(--font-display)` |
| `--ap-font-subheading` | `--font-serif` | `var(--font-serif)` |
| `--ap-font-button` | `--font-serif` | `var(--font-serif)` |
| `--ap-font-label` | `--font-serif` | `var(--font-serif)` |
| `--ap-font-eyebrow` | `--font-mono` | `var(--font-mono)` |
| `--ap-font-number` | `--font-mono` | `var(--font-mono)` |

## Semantic color source tokens

The application aliases above resolve through these theme-editor variables. They are not `--ap-*` tokens themselves.

| Theme editor token | Used as the source for |
|---|---|
| `--background` | Outline/secondary surfaces; `--ap-button-outline`, `--ap-secondary-surface`. |
| `--foreground` | Outline/secondary text; `--ap-button-outline-foreground`, `--ap-secondary-ink`. |
| `--primary` / `--primary-foreground` | Primary action background and foreground. |
| `--secondary` / `--secondary-foreground` | Secondary action background and foreground. |
| `--accent` / `--accent-foreground` | Accent action background and foreground. |
| `--destructive` / `--destructive-foreground` | Destructive action background and foreground. |
| `--muted` / `--muted-foreground` | Disabled and muted UI states. |
| `--border` / `--input` | General borders and outline control borders. |
| `--radius` | Button, card and input corner radius. |
| `--spacing` | Button, card, form and section spacing dimensions. |

## Legacy migration-only tokens

The following additional names occur in archived Fumadocs migration originals under `admin-app/migration/fumadocs-m2/originals`. They are historical component-registry references, not current active theme-editor tokens. They are retained here so a migration or handoff does not mistake them for live aliases.

| Legacy token | Historical semantic intent / nearest current equivalent | Status |
|---|---|---|
| `--ap-action-primary` | Primary action; nearest current token `--ap-button-primary` → `--primary`. | Archived only |
| `--ap-action-primary-text` | Primary action foreground; nearest `--ap-button-primary-foreground` → `--primary-foreground`. | Archived only |
| `--ap-action-emphasis` | Emphasized action; nearest `--ap-button-accent` → `--accent`. | Archived only |
| `--ap-action-emphasis-text` | Emphasized action foreground; nearest `--ap-button-accent-foreground` → `--accent-foreground`. | Archived only |
| `--ap-bg-surface` | Surface background; nearest `--card` or `--background` depending on component layer. | Archived only; confirm per component |
| `--ap-bg-surface-dark` | Dark navigation/surface background; no direct current semantic alias. | Archived only |
| `--ap-bg-surface-subtle` | Subtle surface; nearest `--muted` or `--secondary`. | Archived only; confirm per component |
| `--ap-border-subtle` | Subtle border; nearest `--border`. | Archived only |
| `--ap-focus` | Focus indicator; nearest `--ring`. | Archived only |
| `--ap-overlay-backdrop` | Overlay backdrop; no direct semantic theme-editor token. | Archived only |
| `--ap-radius-full` | Fully rounded radius; no direct current semantic token (could be a fixed full-pill radius). | Archived only |
| `--ap-radius-lg` | Large radius; nearest `--radius` only if a single global radius is intended. | Archived only; scale lost |
| `--ap-radius-md` | Medium radius; nearest `--radius` only if a single global radius is intended. | Archived only; scale lost |
| `--ap-status-danger-text` | Danger status foreground; nearest `--destructive-foreground` only where contrast semantics match. | Archived only |
| `--ap-status-error-text` | Error status foreground; nearest `--destructive-foreground` only where contrast semantics match. | Archived only |
| `--ap-status-success-bg` | Success status background; no direct current semantic token. | Archived only |
| `--ap-status-success-text` | Success status foreground; no direct current semantic token. | Archived only |
| `--ap-status-warning-bg` | Warning status background; no direct current semantic token. | Archived only |
| `--ap-text-inverse` | Inverse text; no direct current semantic token. | Archived only |
| `--ap-text-muted` | Muted text; nearest `--muted-foreground`. | Archived only |
| `--ap-text-primary` | Primary text; nearest `--foreground`. | Archived only |
| `--ap-text-secondary` | Secondary text; nearest `--muted-foreground`. | Archived only |

## Notes for implementation handoff

- The current active admin-app source tree does not define a central `--ap-*` token stylesheet; the current blueprint is where the 45-token application layer was found. Treat the declarations and fallbacks above as the blueprint's current contract, not proof that every token is wired into the production admin app.
- The seven font mappings are explicitly represented in the Theme & Tokens editor's mapping UI.
- The legacy migration table is intentionally not silently mapped where the current theme system lacks an equivalent (status colors, overlay backdrop, inverse text, and radius scale need explicit design decisions).
- Keep semantic theme tokens (`--background`, `--primary`, `--font-display`, etc.) separate from application-role aliases (`--ap-*`). This preserves the ability to reuse the theme across different app components.
