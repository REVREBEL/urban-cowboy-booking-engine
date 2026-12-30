# Application Theme Token Map

## Contents

- [01. Architecture](#01-architecture)
- [02. Colors](#02-colors)
- [03. Typography](#03-typography)
- [04. Radii](#04-radii)
- [05. Spacing and layout](#05-spacing-and-layout)
- [06. Borders](#06-borders)
- [07. Elevation](#07-elevation)
- [08. Controls](#08-controls)
- [09. Motion](#09-motion)
- [10. Migration reference](#10-migration-reference)

## 01. Architecture

This document is the **single canonical dictionary** of CSS custom properties in the system. No other Markdown document should duplicate full token tables.

### Token pipeline

| Stage | Responsibility | Source |
| --- | --- | --- |
| 1 | Palette ramps and approved Tailwind colors | `app/styles/colors.css` |
| 2 | Editable tenant inputs (`:root`, `.dark`) | `app/styles/theme-base.css`, `serializeSysThemeCss` |
| 3 | Immutable application calculations and `@theme inline` scales | `app/styles/theme-calculations.css` |
| 4 | Composable control utilities and motion | `app/styles/utilities.css`, `app/styles/keyframes.css` |

Components consume Layer 4 utilities or Layer 3 `--bk-*` tokens. Never redefine Layer 3 calculations.

1. **Palette & Tailwind Color Guardrail (`app/styles/colors.css`):** Derives 50–950 OKLCH ramps (`*-muted = *-50`, `*-fade = *-200`) from base seeds and locks Tailwind to approved tokens (`--color-*: initial;`).
2. **Editable Base Inputs (`app/styles/theme-base.css` & `serializeSysThemeCss`):** Raw `:root` and `.dark` shadcn-compatible inputs ONLY (palette seeds, semantic colors, charts, sidebar, font slots, typography knobs, base `--radius-*` scale, optional `--ratio-*` surface multipliers, `--spacing`, control scale, border widths, and shadow primary knobs).
3. **Derived Application Tokens (`app/styles/theme-calculations.css`):** Immutable `--bk-*` tokens that consume base inputs via `calc()`, `clamp()`, `max()`, `color-mix(in oklch, ...)`, and `oklch(from ...)`, plus `@layer components` guardrails (`.type-lockup`, toolbars) and consolidated `@theme inline` scales.
4. **Control & Utility Engine (`app/styles/utilities.css` & `app/styles/keyframes.css`):** Composable button/pill/input utilities (`btn-*`, `pill-*`, `*-rounded`, `checkout-field`), variant/state layer (`control-filled` / `outline` / `pill-outline` / `translucent` / `transparent`), switchable color schemes (`control-color-*`), and `@theme` keyframe animations with `prefers-reduced-motion` guardrails.

---

## 02. Colors

Source: `theme-base.css`, `colors.css`

### Palette Seeds *(placeholder brand names)*

| Seed Token | Default OKLCH Value (`:root`) | Base Stop | Derived Stops | Tailwind Prefix |
| :--- | :--- | :--- | :--- | :--- |
| `--mist-base` | `oklch(96.115% 0.00011 271.152)` | `--mist` | Single-stop neutral | `--color-mist` |
| `--ash-base` | `oklch(83.035% 0.01728 88.003)` | `--ash` | Single-stop neutral | `--color-ash` |
| `--paper-base` | `oklch(98.2% 0 11.251)` | `--paper-500` (`--paper`) | `50..950`, `--paper-muted`, `--paper-fade` | `--color-paper*` |
| `--alpine-linen-base` | `oklch(93.112% 0.01107 89.719)` | `--alpine-linen-500` | `50..950`, `*-muted`, `*-fade` | `--color-alpine-linen*` |
| `--nude-ember-base` | `oklch(80.63% 0.0853 20)` | `--nude-ember-500` | `50..950`, `*-muted`, `*-fade` | `--color-nude-ember*` |
| `--bandana-red-base` | `oklch(61.112% 0.16959 30.026)` | `--bandana-red-500` | `50..950`, `*-muted`, `*-fade` | `--color-bandana-red*` |
| `--oxblood-base` | `oklch(37.2% 0.0993 4.1)` | `--oxblood-500` | `50..950`, `*-muted`, `*-fade` | `--color-oxblood*` |
| `--oxidized-teal-base` | `oklch(49.17% 0.0748 217.82)` | `--oxidized-teal-500` | `50..950`, `*-muted`, `*-fade` | `--color-oxidized-teal*` |
| `--lake-forest-base` | `oklch(27.726% 0.05667 152.427)` | `--lake-forest-500` | `50..950`, `*-muted`, `*-fade` | `--color-lake-forest*` |
| `--lodge-yellow-base` | `oklch(89.78% 0.1586 95.79)` | `--lodge-yellow-500` | `50..950`, `*-muted`, `*-fade` | `--color-lodge-yellow*` |
| `--whiskey-sour-base` | `oklch(83.522% 0.0518 75.687)` | `--whiskey-sour-500` | `50..950`, `*-muted`, `*-fade` | `--color-whiskey-sour*` |
| `--copper-base` | `oklch(52.61% 0.1011 45.09)` | `--copper-500` | `50..950`, `*-muted`, `*-fade` | `--color-copper*` |
| `--cowboy-umber-base` | `oklch(35.13% 0.0409 33.02)` | `--cowboy-umber-500` | `50..950`, `*-muted`, `*-fade` | `--color-cowboy-umber*` |
| `--smoke-base` | `oklch(33.51% 0.0102 139.44)` | `--smoke-500` | `50..950`, `*-muted`, `*-fade` | `--color-smoke*` |

### Semantic Colors (`:root` Light & `.dark`)

| Semantic Token | Light Default (`:root`) | Dark Default (`.dark`) | Tailwind | Primary App / Utility Target |
| :--- | :--- | :--- | :--- | :--- |
| `--background` | `--paper` | `--smoke-950` | `--color-background` | `--bk-secondary-surface`, `--bk-button-outline` |
| `--foreground` | `--smoke` | `--paper` | `--color-foreground` | `--bk-secondary-ink`, `--bk-button-outline-foreground` |
| `--card` | `--paper` | `--smoke-900` | `--color-card` | Card surface fill (`bg-card`) |
| `--card-foreground` | `--smoke` | `--paper` | `--color-card-foreground` | Card text color (`text-card-foreground`) |
| `--popover` | `--paper` | `--smoke-900` | `--color-popover` | Popover surface fill (`bg-popover`) |
| `--popover-foreground` | `--smoke` | `--paper` | `--color-popover-foreground` | Popover text color (`text-popover-foreground`) |
| `--primary` | `--lake-forest` | `--alpine-linen` | `--color-primary` | `--bk-button-primary`, `--bk-button-primary-hover` |
| `--primary-foreground` | `--paper` | `--lake-forest-950` | `--color-primary-foreground` | `--bk-button-primary-foreground` |
| `--secondary` | `--alpine-linen` | `--smoke-700` | `--color-secondary` | `--bk-button-secondary`, `--bk-button-secondary-hover` |
| `--secondary-foreground` | `--lake-forest` | `--alpine-linen` | `--color-secondary-foreground` | `--bk-button-secondary-foreground` |
| `--accent` | `--copper` | `--copper-300` | `--color-accent` | `--bk-button-accent`, `--bk-button-accent-hover` |
| `--accent-foreground` | `--paper` | `--smoke-950` | `--color-accent-foreground` | `--bk-button-accent-foreground` |
| `--destructive` | `--bandana-red` | `--bandana-red-400` | `--color-destructive` | `--bk-button-destructive`, `--bk-button-destructive-hover` |
| `--destructive-foreground` | `--paper` | `--paper` | `--color-destructive-foreground` | `--bk-button-destructive-foreground` |
| `--muted` | `--alpine-linen-muted` | `--smoke-800` | `--color-muted` | `--bk-button-disabled` |
| `--muted-foreground` | `--smoke-300` | `--alpine-linen-600` | `--color-muted-foreground` | `--bk-muted`, `--bk-muted-foreground`, `--bk-button-disabled-foreground` |
| `--border` | `--alpine-linen-600` | `--smoke-700` | `--color-border` | `--bk-border` (default divider & card border color) |
| `--input` | `--alpine-linen-700` | `--smoke-600` | `--color-input` | `--bk-button-outline-border`, `.checkout-field` |
| `--ring` | `--copper` | `--copper-300` | `--color-ring` | Default keyboard `:focus-visible` ring color |

### Charts & Sidebar

**Charts** *(data visualization series colors)*:
| Base token | Default (`:root`) | Tailwind | Utility prefix |
| :--- | :--- | :--- | :--- |
| `--chart-1` | `--lodge-yellow` | `--color-chart-1` | `*-chart-1` |
| `--chart-2` | `--nude-ember` | `--color-chart-2` | `*-chart-2` |
| `--chart-3` | `--bandana-red` | `--color-chart-3` | `*-chart-3` |
| `--chart-4` | `--oxidized-teal` | `--color-chart-4` | `*-chart-4` |
| `--chart-5` | `--copper` | `--color-chart-5` | `*-chart-5` |

**Sidebar** *(defined on `:root` and intentionally preserved in `.dark`)*:
| Base token | Default (`:root`) | Tailwind | Utility prefix |
| :--- | :--- | :--- | :--- |
| `--sidebar` | `--lake-forest` | `--color-sidebar` | `*-sidebar` |
| `--sidebar-foreground` | `--alpine-linen` | `--color-sidebar-foreground` | `*-sidebar-foreground` |
| `--sidebar-primary` | `--lake-forest-muted` | `--color-sidebar-primary` | `*-sidebar-primary` |
| `--sidebar-primary-foreground` | `--lake-forest-800` | `--color-sidebar-primary-foreground` | `*-sidebar-primary-foreground` |
| `--sidebar-accent` | `--lake-forest-800` | `--color-sidebar-accent` | `*-sidebar-accent` |
| `--sidebar-accent-foreground` | `--alpine-linen-800` | `--color-sidebar-accent-foreground` | `*-sidebar-accent-foreground` |
| `--sidebar-border` | `--lake-forest` | `--color-sidebar-border` | `*-sidebar-border` |
| `--sidebar-ring` | `--lake-forest-muted` | `--color-sidebar-ring` | `*-sidebar-ring` |

### Palette derivation

- **Guardrail:** `@theme inline` declares `--color-*: initial;` to disable default Tailwind palettes so only approved brand and semantic tokens compile.
- **Mapping Transition:**
  ```text
  --<name>-base (theme-base.css)
    → --<name>-500 / --<name> + --<name>-50..950 + --<name>-muted (50) + --<name>-fade (200) (colors.css)
      → @theme inline --color-<name>* (colors.css)
        → bg-<name>-*, text-<name>-*, border-<name>-* (Tailwind)
  ```

### Brand Ramp Stop Progression (`<name>` listed under Palette Seeds)
| Step / Alias | Derivation | `@theme inline` Token | Utility example |
| :--- | :--- | :--- | :--- |
| **`50`** | `oklch` tint from `--<name>-base` | `--color-<name>-50` | `bg-<name>-50`, `text-<name>-50` |
| **`100`** | `oklch` tint from `--<name>-base` | `--color-<name>-100` | `bg-<name>-100`, `text-<name>-100` |
| **`200`** | `oklch` tint from `--<name>-base` | `--color-<name>-200` | `bg-<name>-200`, `text-<name>-200` |
| **`300`** | `oklch` tint from `--<name>-base` | `--color-<name>-300` | `bg-<name>-300`, `text-<name>-300` |
| **`400`** | `oklch` tint from `--<name>-base` | `--color-<name>-400` | `bg-<name>-400`, `text-<name>-400` |
| **`500`** | `var(--<name>-base)` (alias `--<name>`) | `--color-<name>-500`, `--color-<name>` | `bg-<name>-500`, `bg-<name>` |
| **`600`** | `oklch` shade from `--<name>-base` | `--color-<name>-600` | `bg-<name>-600`, `text-<name>-600` |
| **`700`** | `oklch` shade from `--<name>-base` | `--color-<name>-700` | `bg-<name>-700`, `text-<name>-700` |
| **`800`** | `oklch` shade from `--<name>-base` | `--color-<name>-800` | `bg-<name>-800`, `text-<name>-800` |
| **`900`** | `oklch` shade from `--<name>-base` | `--color-<name>-900` | `bg-<name>-900`, `text-<name>-900` |
| **`950`** | `oklch` shade from `--<name>-base` | `--color-<name>-950` | `bg-<name>-950`, `text-<name>-950` |
| **`muted`** | `var(--<name>-50)` | `--color-<name>-muted` | `bg-<name>-muted` (`--_ctrl-muted`) |
| **`fade`** | `var(--<name>-200)` | `--color-<name>-fade` | `border-<name>-fade` (`--_ctrl-border`) |

---

## 03. Typography

Source: `theme-base.css`, `theme-calculations.css`

### Editable inputs

| Category | Token | Default | Derived mapping |
| --- | --- | --- | --- |
| **Font Slot** | `--font-display` | `"DesertRain", Georgia, serif` | `--bk-font-headline` |
| **Font Slot** | `--font-sans` | `"Uchen", Georgia, serif` | `--bk-font-body` |
| **Font Slot** | `--font-serif` | `"Brothers", "Rockwell", "Clarendon", Georgia, serif` | `--bk-font-subheading`, `--bk-font-button`, `--bk-font-label` |
| **Font Slot** | `--font-mono` | `"Bianco Sans", "League Spartan", sans-serif` | `--bk-font-eyebrow`, `--bk-font-number` |
| **Font Slot** | `--font-blockquote` | `"Cedarville", cursive` | `--bk-font-blockquote` |
| **Font Slot** | `--font-emoji` | `"Noto Emoji", sans-serif` | `--bk-font-emoji` |
| **Font Slot** | `--font-accent` | `"Tequila Blanco Squat", sans-serif` | `--bk-font-accent` |
| **Typography** | `--body-base-size` | `1.05rem` | `--text-size-base`, `--bk-body-font-size` |
| **Typography** | `--body-ratio` | `1.1` | `--_b-ratio` `--text-size-xxs`..`xl` |
| **Typography** | `--heading-base-size` | `1.25rem` (`md`) | `--_h-base-raw` `--bk-heading-font-size-base` |
| **Typography** | `--heading-ratio` | `1.25` (`x2`) | `--bk-heading-font-size-xs`..`xl`, `.type-lockup` |
| **Typography** | `--heading-zoom` | `1` | `--_h-base-raw` `--bk-heading-font-size-xs`..`xl` |
| **Typography** | `--tracking-normal` | `0.02em` | `--bk-tracking-tighter`..`widest` |

### Font Family Roles
| Base Input | Derived Role | `@theme inline` Token | Tailwind Utilities | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `--font-sans` | `--bk-font-body` | `--font-sans`, `--font-body`, `--font-ap-body` | `font-sans`, `font-body`, `font-ap-body` | Body copy font. |
| `--font-display` | `--bk-font-headline` | `--font-display`, `--font-headline`, `--font-heading`, `--font-ap-headline` | `font-display`, `font-headline`, `font-heading`, `font-ap-headline` | Headline / display font. |
| `--font-serif` | `--bk-font-subheading` | `--font-serif`, `--font-subheading`, `--font-ap-subheading` | `font-serif`, `font-subheading`, `font-ap-subheading` | Subheading font. |
| `--font-serif` | `--bk-font-button` | `--font-button`, `--font-ap-button` | `font-button`, `font-ap-button` | Button label font. |
| `--font-serif` | `--bk-font-label` | `--font-label`, `--font-ap-label` | `font-label`, `font-ap-label` | Form and interface label font. |
| `--font-mono` | `--bk-font-eyebrow` | `--font-mono`, `--font-eyebrow`, `--font-ap-eyebrow` | `font-mono`, `font-eyebrow`, `font-ap-eyebrow` | Eyebrow / kicker font. |
| `--font-mono` | `--bk-font-number` | `--font-number`, `--font-ap-number` | `font-number`, `font-ap-number` | Numeric / tabular data font. |
| `--font-blockquote` | `--bk-font-blockquote` | `--font-blockquote` | `font-blockquote` | Editorial pull-quote / script face. |
| `--font-emoji` | `--bk-font-emoji` | `--font-emoji` | `font-emoji` | Emoji font stack. |
| `--font-accent` | `--bk-font-accent` | `--font-accent` | `font-accent` | Specialty brand accent face. |

### Fluid UI Scale & Component Font Sizes (`xxs → xl`)
**Transition:** `--body-base-size` & `--body-ratio` (`--_b-ratio`) `--text-size-*` `@theme inline --text-*` (`text-*`) `--bk-{button,pill,input}-font-size-*` `utilities.css`

| Step | Base Formula (`--text-size-*`) | TW4 Class | Buttons (`× --bk-button-font-ratio`) | Pills (`× --bk-pill-font-ratio`) | Inputs (`× --bk-input-font-ratio`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`xxs`** | `clamp(0.6875rem, base / ratio^3, 0.95rem)` | `text-xxs` | — | `--bk-pill-font-size-xs` | — |
| **`xs`** | `clamp(0.75rem, base / ratio^2, 1.05rem)` | `text-xs` | `--bk-button-font-size-xs` | `--bk-pill-font-size-sm` | `--bk-input-font-size-xs` |
| **`sm`** | `clamp(0.85rem, base / ratio, 1.15rem)` | `text-sm` | `--bk-button-font-size-sm` | `--bk-pill-font-size` | `--bk-input-font-size-sm` |
| **`base`** | `var(--body-base-size)` | `text-base` | `--bk-button-font-size` | `--bk-pill-font-size-lg` | `--bk-input-font-size` |
| **`md`** | `clamp(1rem, base * ratio, 1.4rem)` | `text-md` | `--bk-button-font-size-md` | — | `--bk-input-font-size-md` |
| **`lg`** | `clamp(1.1rem, base * ratio^2, 1.6rem)` | `text-lg` | `--bk-button-font-size-lg` | — | `--bk-input-font-size-lg` |
| **`xl`** | `clamp(1.25rem, base * ratio^3, 1.85rem)` | `text-xl` | `--bk-button-font-size-xl` | — | `--bk-input-font-size-xl` |

- **Optional per-component font multipliers:** `--ratio-button-font` (feeds `--bk-button-font-ratio`), `--ratio-pill-font` (feeds `--bk-pill-font-ratio`), and `--ratio-input-font` (feeds `--bk-input-font-ratio`), all defaulting to `1`.
- **Direct consumers (`utilities.css`):** `.btn` / `.btn-xs..xl` consume `--bk-button-font-size*`, `.pill-xs..lg` / `.pill-default` consume `--bk-pill-font-size*`, and `.checkout-field` consumes `--bk-input-font-size`.

### Modular Heading & Editorial Size Ladder (`xs → xl`)
**Transition:** `--heading-base-size` × `--heading-zoom` (`--_h-base-raw`) & `--heading-ratio` `--bk-heading-font-size-*` `@theme inline --text-ap-h-*` `text-ap-h-*` / `.type-lockup`

| Step | Formula (`clamp` over `--_h-base-raw` & `--heading-ratio`) | Derived token | `@theme inline` | TW4 / Component Consumer |
| :--- | :--- | :--- | :--- | :--- |
| **`xs`** | `clamp(0.75rem, _h-base-raw / ratio^2, 2rem)` | `--bk-heading-font-size-xs` | `--text-ap-h-xs` | `text-ap-h-xs`, `.type-lockup[data-size="xs"]` |
| **`sm`** | `clamp(0.875rem, _h-base-raw / ratio, 2.25rem)` | `--bk-heading-font-size-sm` | `--text-ap-h-sm` | `text-ap-h-sm`, `.type-lockup[data-size="sm"]` |
| **`base`** | `clamp(0.95rem, _h-base-raw, 2.5rem)` | `--bk-heading-font-size-base` | `--text-ap-h-base` | `text-ap-h-base`, `.type-lockup[data-size="base"]` |
| **`md`** | `clamp(1.05rem, _h-base-raw * ratio, 3.25rem)` | `--bk-heading-font-size-md` | `--text-ap-h-md` | `text-ap-h-md`, `.type-lockup[data-size="md"]` |
| **`lg`** | `clamp(1.15rem, _h-base-raw * ratio^2, 4.25rem)` | `--bk-heading-font-size-lg` | `--text-ap-h-lg` | `text-ap-h-lg`, `.type-lockup[data-size="lg"]` |
| **`xl`** | `clamp(1.25rem, _h-base-raw * ratio^3, 5.5rem)` | `--bk-heading-font-size-xl` | `--text-ap-h-xl` | `text-ap-h-xl`, `.type-lockup[data-size="xl"]` |
| **Body** | `var(--body-base-size)` | `--bk-body-font-size` | `--text-ap-body` | `text-ap-body` |
| **Eyebrow** | `0.75rem` floor (`max(min, headline / 2)`) | `--bk-eyebrow-min-size` | — | `.type-lockup [data-role="eyebrow"]` |

### Tracking Scale (`tighter → widest`)
**Transition:** `--tracking-normal` (`theme-base.css`) `--bk-tracking-*` `@theme inline --tracking-*` `tracking-*`

| Step | Formula (`calc` over `--tracking-normal`) | Derived token | `@theme inline` | Utility |
| :--- | :--- | :--- | :--- | :--- |
| **`tighter`** | `calc(var(--tracking-normal) - 0.05em)` | `--bk-tracking-tighter` | `--tracking-tighter` | `tracking-tighter` |
| **`tight`** | `calc(var(--tracking-normal) - 0.025em)` | `--bk-tracking-tight` | `--tracking-tight` | `tracking-tight` |
| **`normal`** | `var(--tracking-normal)` | `--bk-tracking-normal` | `--tracking-normal` | `tracking-normal` |
| **`wide`** | `calc(var(--tracking-normal) + 0.025em)` | `--bk-tracking-wide` | `--tracking-wide` | `tracking-wide` |
| **`wider`** | `calc(var(--tracking-normal) + 0.05em)` | `--bk-tracking-wider` | `--tracking-wider` | `tracking-wider` |
| **`widest`** | `calc(var(--tracking-normal) + 0.1em)` | `--bk-tracking-widest` | `--tracking-widest` | `tracking-widest` |

### Role Weight & Case Selectors (`data-*` Attributes)
| Role | Weight Attribute (`normal\|semibold\|bold`) | Weight Token (Default) | Case Attribute (`lower\|normal\|title\|upper`) | Case Token (Default) | Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Eyebrow** | `data-eyebrow-weight` | `--bk-eyebrow-weight` (`600`) | `data-eyebrow-case` | `--bk-eyebrow-case` (`uppercase`) | `.type-lockup [data-role="eyebrow"]` |
| **Headline** | `data-headline-weight` | `--bk-headline-weight` (`600`) | `data-headline-case` | `--bk-headline-case` (`none`) | `.type-lockup [data-role="headline"]` |
| **Subhead** | `data-subhead-weight` | `--bk-subhead-weight` (`400`) | `data-subhead-case` | `--bk-subhead-case` (`none`) | `.type-lockup [data-role="subhead"]` |
| **Body** | `data-body-weight` | `--bk-body-weight` (`400`) | `data-body-case` | `--bk-body-case` (`none`) | Body typography |
| **Button** | — *(always `400` in `.btn*`)* | — | `data-button-case` | `--bk-button-case` (`uppercase`) | `.btn`, `.btn-xs`..`xl` |

---

## 04. Radii

Source: `theme-base.css`, `theme-calculations.css`, `utilities.css`

### Editable inputs

| Category | Token | Default | Derived mapping |
| --- | --- | --- | --- |
| **Base Radius** | `--radius-xs` | `max(0px, calc(var(--radius) - 4px))` | `--bk-{button,pill,input,card}-radius-xs` |
| **Base Radius** | `--radius-sm` | `max(0px, calc(var(--radius) - 2px))` | `--bk-{button,pill,input,card}-radius-sm` |
| **Base Radius** | `--radius` | `14px` | `--bk-{button,pill,input,card}-radius` |
| **Base Radius** | `--radius-md` | `calc(var(--radius) + 2px)` | `--bk-{button,pill,input,card}-radius-md` |
| **Base Radius** | `--radius-lg` | `calc(var(--radius) + 4px)` | `--bk-{button,pill,input,card}-radius-lg` |
| **Base Radius** | `--radius-xl` | `calc(var(--radius) + 6px)` | `--bk-{button,pill,input,card}-radius-xl`, `--radius-panel-xs` |
| **Base Radius** | `--radius-2xl` | `calc(var(--radius) + 10px)` | `--radius-panel-sm`, `--radius-panel`, `--radius-panel-lg` |
| **Base Radius** | `--radius-3xl` | `calc(var(--radius) + 18px)` | `--radius-modal`, `--radius-modal-lg` |
| **Base Radius** | `--radius-4xl` | `calc(var(--radius) + 26px)` | `--radius-modal-xl`, `--radius-modal-2xl` |
| **Radius Ratio** | `--ratio-card` | `1` | Multiplies `--radius-xs..xl` `--bk-card-radius*` |
| **Radius Ratio** | `--ratio-button` | `1` | Multiplies `--radius-xs..xl` `--bk-button-radius*` |
| **Radius Ratio** | `--ratio-pill` | `999` | Multiplies `--radius-xs..xl` `--bk-pill-radius*` |
| **Radius Ratio** | `--ratio-input` | `1` | Multiplies `--radius-xs..xl` `--bk-input-radius*` |

### Granular Component Radius Matrix (`xs → xl → rounded`)
Use component-scoped radius tokens in components rather than raw `--radius-*` so each surface can scale independently via `--ratio-*`.

| Base token | Base TW4 Class | Buttons (`--ratio-button: 1`) | Pills (`--ratio-pill: 999`) | Inputs (`--ratio-input: 1`) | Cards (`--ratio-card: 1`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--radius-xs` | `rounded-xs` | `--bk-button-radius-xs` | `--bk-pill-radius-xs` | `--bk-input-radius-xs` | `--bk-card-radius-xs` |
| `--radius-sm` | `rounded-sm` | `--bk-button-radius-sm` | `--bk-pill-radius-sm` | `--bk-input-radius-sm` | `--bk-card-radius-sm` |
| `--radius` | `rounded` | `--bk-button-radius` | `--bk-pill-radius` | `--bk-input-radius` | `--bk-card-radius` |
| `--radius-md` | `rounded-md` | `--bk-button-radius-md` | `--bk-pill-radius-md` | `--bk-input-radius-md` | `--bk-card-radius-md` |
| `--radius-lg` | `rounded-lg` | `--bk-button-radius-lg` | `--bk-pill-radius-lg` | `--bk-input-radius-lg` | `--bk-card-radius-lg` |
| `--radius-xl` | `rounded-xl` | `--bk-button-radius-xl` | `--bk-pill-radius-xl` | `--bk-input-radius-xl` | `--bk-card-radius-xl` |
| *(full-pill `9999px`)* | `rounded-full` | `--bk-button-rounded` | `--bk-pill-rounded` | `--bk-input-rounded` | — *(Cards excluded)* |

```css
/* Standard derivation pattern for [component] ∈ {button, pill, input, card} */
--bk-[component]-radius-xs: max(0px, calc(var(--radius-xs) * var(--ratio-[component], 1)));
--bk-[component]-radius-sm: max(0px, calc(var(--radius-sm) * var(--ratio-[component], 1)));
--bk-[component]-radius:    max(0px, calc(var(--radius)    * var(--ratio-[component], 1)));
--bk-[component]-radius-md: max(0px, calc(var(--radius-md) * var(--ratio-[component], 1)));
--bk-[component]-radius-lg: max(0px, calc(var(--radius-lg) * var(--ratio-[component], 1)));
--bk-[component]-radius-xl: max(0px, calc(var(--radius-xl) * var(--ratio-[component], 1)));

/* Full-pill rounded token (button, pill, input only — card intentionally excluded) */
--bk-[component]-rounded: 9999px;
```
*(For `pill`, the default fallback multiplier is `999` instead of `1`, producing full pills out of the box while allowing `--ratio-pill: 1` to snap pills back to `--radius-*`.)*

### `@theme inline` & Utility Radius Progression (`xs → xl → rounded`)
| Step | Buttons (`rounded-button*` / `rounded-control*`) | Pills (`rounded-pill*`) | Inputs (`rounded-input*`) | Cards (`rounded-card*`) | Utility Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`xs`** | `rounded-button-xs` / `rounded-control-xs` | `rounded-pill-xs` | `rounded-input-xs` | `rounded-card-xs` | `.btn-xs`, `.pill-xs` |
| **`sm`** | `rounded-button-sm` / `rounded-control-sm` | `rounded-pill-sm` | `rounded-input-sm` | `rounded-card-sm` | `.btn-sm`, `.pill-sm` |
| **default** | `rounded-button` / `rounded-control` | `rounded-pill` | `rounded-input` | `rounded-card` (`-media` +1px) | `.btn`, `.pill-default`, `.checkout-field` |
| **`md`** | `rounded-button-md` / `rounded-control-md` | `rounded-pill-md` | `rounded-input-md` | `rounded-card-md` | `.btn-md` |
| **`lg`** | `rounded-button-lg` / `rounded-control-lg` | `rounded-pill-lg` | `rounded-input-lg` | `rounded-card-lg` | `.btn-lg`, `.pill-lg` |
| **`xl`** | `rounded-button-xl` / `rounded-control-xl` | `rounded-pill-xl` | `rounded-input-xl` | `rounded-card-xl` | `.btn-xl` |
| **rounded** | `rounded-button-rounded` | `rounded-pill-rounded` | `rounded-input-rounded` | — *(Cards excluded)* | `.btn-rounded`, `.pill-rounded`, `.input-rounded` |

### Structural Panel, Modal & Fixed Radii (`theme-calculations.css`)
| Category | Base / Static Value | `@theme inline` / `@theme` | Utility | Role |
| :--- | :--- | :--- | :--- | :--- |
| **Panel** | `var(--radius-xl)` | `--radius-panel-xs` | `rounded-panel-xs` | Extra-small panel radius. |
| **Panel** | `var(--radius-2xl)` | `--radius-panel-sm` | `rounded-panel-sm` | Small panel radius. |
| **Panel** | `calc(var(--radius-2xl) + 2px)` | `--radius-panel` | `rounded-panel` | Default panel radius. |
| **Panel** | `calc(var(--radius-2xl) + 4px)` | `--radius-panel-lg` | `rounded-panel-lg` | Large panel radius. |
| **Modal** | `var(--radius-3xl)` | `--radius-modal` | `rounded-modal` | Default modal radius. |
| **Modal** | `calc(var(--radius-3xl) + 4px)` | `--radius-modal-lg` | `rounded-modal-lg` | Large modal radius. |
| **Modal** | `var(--radius-4xl)` | `--radius-modal-xl` | `rounded-modal-xl` | Extra-large modal radius. |
| **Modal** | `calc(var(--radius-4xl) + 8px)` | `--radius-modal-2xl` | `rounded-modal-2xl` | 2XL modal radius. |
| **Fixed Micro** | `2px` | `--radius-hairline` | `rounded-hairline` | Fixed hairline corner. |
| **Fixed Micro** | `5px` | `--radius-field` | `rounded-field` | Fixed micro-field corner. |
| **Fixed Micro** | `1rem` | `--radius-xl2` | `rounded-xl2` | Fixed `1rem` corner token. |

---

## 05. Spacing and layout

Source: `theme-base.css`, `theme-calculations.css`

### Editable inputs

| Category | Token | Default | Derived mapping |
| --- | --- | --- | --- |
| **Spatial** | `--spacing` | `0.25rem` | `--_space-unit` all padding & layout gaps |
| **Spatial** | `--density` | `1` | Master spacing/padding multiplier `--_space-unit` |
| **Spatial** | `--control-scale` | `1` | `--_ctrl-unit` button & pill padding |
| **Spatial** | `--button-step-ratio` | `1.125` | Step ratio reference between `xs`..`xl` controls |
| **Padding Ratio** | `--ratio-card-ptb` | `1` | Multiplies `--bk-card-ptb`, `--bk-card-ptb-compact` |
| **Padding Ratio** | `--ratio-card-plr` | `1` | Multiplies `--bk-card-plr`, `--bk-card-plr-compact` |
| **Padding Ratio** | `--ratio-button-ptb` | `1` | Multiplies `--bk-button-ptb-xs`..`xl` |
| **Padding Ratio** | `--ratio-button-plr` | `1` | Multiplies `--bk-button-plr-xs`..`xl` |
| **Padding Ratio** | `--ratio-pill-ptb` | `1` | Multiplies `--bk-pill-ptb-xs`..`lg` |
| **Padding Ratio** | `--ratio-pill-plr` | `1` | Multiplies `--bk-pill-plr-xs`..`lg` |
| **Padding Ratio** | `--ratio-input-ptb` | `1` | Multiplies `--bk-input-ptb` |
| **Padding Ratio** | `--ratio-input-plr` | `1` | Multiplies `--bk-input-plr` |

### Surface × Axis Padding Ladders (`xs → xl`)
**Transition:** `--spacing` (`0.25rem`) × `--density` `--_space-unit` (× `--control-scale` `--_ctrl-unit`) × Tailwind step × `--ratio-{surface}-{ptb|plr}` `--bk-{surface}-{ptb|plr}*`

| Surface / Size | Base Unit | Top / Bottom (`ptb`) Token (`step`) | Left / Right (`plr`) Token (`step`) | Shorthand / Primary Consumer |
| :--- | :--- | :--- | :--- | :--- |
| **Card (compact)** | `--_space-unit` | `--bk-card-ptb-compact` (`3`) | `--bk-card-plr-compact` (`3`) | `--bk-card-padding-compact` |
| **Card (default)** | `--_space-unit` | `--bk-card-ptb` (`8`) | `--bk-card-plr` (`8`) | `--bk-card-padding` |
| **Button (`xs`)** | `--_ctrl-unit` | `--bk-button-ptb-xs` (`2`) | `--bk-button-plr-xs` (`3`) | `.btn-xs` |
| **Button (`sm`)** | `--_ctrl-unit` | `--bk-button-ptb-sm` (`2.5`) | `--bk-button-plr-sm` (`3.5`) | `.btn-sm` |
| **Button (default)** | `--_ctrl-unit` | `--bk-button-ptb` (`2.5`) | `--bk-button-plr` (`4`) | `--bk-button-padding`, `.btn` |
| **Button (`md`)** | `--_ctrl-unit` | `--bk-button-ptb-md` (`3`) | `--bk-button-plr-md` (`4`) | `.btn-md` |
| **Button (`lg`)** | `--_ctrl-unit` | `--bk-button-ptb-lg` (`3.5`) | `--bk-button-plr-lg` (`5`) | `.btn-lg` |
| **Button (`xl`)** | `--_ctrl-unit` | `--bk-button-ptb-xl` (`4`) | `--bk-button-plr-xl` (`6`) | `.btn-xl` |
| **Button (icon)** | `--_ctrl-unit` | `--bk-button-icon-padding` (`2`) | `--bk-button-icon-padding` (`2`) | Square icon padding |
| **Pill (`xs`)** | `--_ctrl-unit` | `--bk-pill-ptb-xs` (`0.5`) | `--bk-pill-plr-xs` (`2`) | `.pill-xs` |
| **Pill (`sm`)** | `--_ctrl-unit` | `--bk-pill-ptb-sm` (`1`) | `--bk-pill-plr-sm` (`2.5`) | `.pill-sm` |
| **Pill (default)** | `--_ctrl-unit` | `--bk-pill-ptb` (`1.5`) | `--bk-pill-plr` (`3.5`) | `.pill-default` |
| **Pill (`lg`)** | `--_ctrl-unit` | `--bk-pill-ptb-lg` (`2`) | `--bk-pill-plr-lg` (`4`) | `.pill-lg` |
| **Input (default)** | `--_space-unit` | `--bk-input-ptb` (`2`) | `--bk-input-plr` (`3`) | `--bk-input-padding`, `--bk-control-py`, `.checkout-field` |



### Layout rhythm

| Base Input / Multiplier | Derived token | Formula / Value | Consumer / Purpose |
| :--- | :--- | :--- | :--- |
| `--_space-unit` | `--bk-control-height` | `calc(var(--_space-unit) * 10)` | Aligned toolbar height for inputs, selects, and toggles. |
| `--_space-unit` | `--bk-form-label-gap` | `calc(var(--_space-unit) * 2)` | Form field label-to-input gap. |
| `--_space-unit` | `--bk-form-row-gap` | `calc(var(--_space-unit) * 6)` | Form vertical row gap. |
| `--_space-unit` | `--bk-form-column-gap` | `calc(var(--_space-unit) * 6)` | Form horizontal column gap. |
| `--_space-unit` | `--bk-section-gap` | `calc(var(--_space-unit) * 6)` | Intra-section spacing. |
| `--_space-unit` | `--bk-section-major-gap` | `calc(var(--_space-unit) * 18)` | Major section spacing. |

---

## 06. Borders

Source: `theme-base.css`, `theme-calculations.css`

### Editable inputs

| Category | Token | Default | Derived mapping |
| --- | --- | --- | --- |
| **Border** | `--border-width` | `1px` | Base thickness `--bk-{card,input,button}-border-width` |
| **Border Ratio** | `--ratio-card-border` | `1` | `--bk-card-border-width` |
| **Border Ratio** | `--ratio-input-border` | `1` | `--bk-input-border-width` |
| **Border Ratio** | `--ratio-button-border` | `2` | `--bk-button-border-width` (`2px`), `--bk-button-border-width-lg` |

### Derived widths

| Base Input / Multiplier | Derived token | Formula / Value | Consumer / Purpose |
| :--- | :--- | :--- | :--- |
| `--border-width` × `--ratio-card-border` | `--bk-card-border-width` | `calc(var(--border-width, 1px) * var(--ratio-card-border, 1))` | Card border thickness. |
| `--border-width` × `--ratio-input-border` | `--bk-input-border-width` | `calc(var(--border-width, 1px) * var(--ratio-input-border, 1))` | `.checkout-field` and form inputs. |
| `--border-width` × `--ratio-button-border` | `--bk-button-border-width` | `calc(var(--border-width, 1px) * var(--ratio-button-border, 2))` | `.btn`, `.btn-xs`, `.btn-sm`, `.btn-md` border thickness (`2px`). |
| `--bk-button-border-width` × `1.125` | `--bk-button-border-width-lg` | `calc(var(--bk-button-border-width) * 1.125)` | `.btn-lg`, `.btn-xl` border thickness. |

### Surface and interaction aliases

| Base Input / Multiplier | Derived token | Formula / Value | Consumer / Purpose |
| :--- | :--- | :--- | :--- |
| `--border` | `--bk-border` | `var(--border)` | Standard section and card border color. |
| `--background` | `--bk-secondary-surface` | `var(--background)` | Secondary surface fill. |
| `--foreground` | `--bk-secondary-ink` | `var(--foreground)` | Foreground ink on secondary surfaces. |
| *(constant)* | `--bk-secondary-hover-strength` | `10%` | Secondary surface hover strength. |
| *(constant)* | `--bk-list-hover-multiplier` | `2` | List-item hover multiplier. |
| `--muted-foreground` | `--bk-muted` | `var(--muted-foreground)` | Muted text alias. |
| `--muted-foreground` | `--bk-muted-foreground` | `var(--muted-foreground)` | Muted secondary / helper text. |

---

## 07. Elevation

Source: `theme-base.css`, `theme-calculations.css`

### Editable inputs

| Category | Token | Default | Derived mapping |
| --- | --- | --- | --- |
| **Shadow Knob** | `--shadow-distance` | `2px` | `--_sd` `--bk-shadow-2xs..2xl / card / float` |
| **Shadow Knob** | `--shadow-blur` | `4px` | `--_sb` `--bk-shadow-2xs..2xl / card / float` |
| **Shadow Knob** | `--shadow-color` | `oklch(0% 0 0)` | `--_sc-ambient`, `--_sc-key`, `--_sc-deep` |
| **Shadow Knob** | `--shadow-opacity` | `0.14` (`0.30` dark) | Alpha base for `--_sc-ambient` / `--_sc-key` / `--_sc-deep` |

**Transition:** `--shadow-distance` (`--_sd`), `--shadow-blur` (`--_sb`), `--shadow-color`, `--shadow-opacity` `--_sc-ambient` (`0.6×`) / `--_sc-key` (`1×`) / `--_sc-deep` (`min(1, 1.35×)`) `--bk-shadow-*` `@theme inline --shadow-*` `shadow-*`

| Size | Derived token | `@theme inline` Token | Utility | Layer 1 (`y` / `blur` / `spread` / `alpha`) | Layer 2 (`y` / `blur` / `spread` / `alpha`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`2xs`** | `--bk-shadow-2xs` | `--shadow-2xs` | `shadow-2xs` | `0.5×` / `0.25×` / `0` / `--_sc-ambient` | — |
| **`xs`** | `--bk-shadow-xs` | `--shadow-xs` | `shadow-xs` | `0.5×` / `0.5×` / `0` / `--_sc-ambient` | — |
| **`sm`** | `--bk-shadow-sm` | `--shadow-sm` | `shadow-sm` | `1×` / `1×` / `0` / `--_sc-key` | `0.5×` / `0.5×` / `-0.5×` / `--_sc-ambient` |
| **default** | `--bk-shadow` | `--shadow` | `shadow` | `1×` / `1.5×` / `0` / `--_sc-key` | `0.5×` / `1×` / `-0.5×` / `--_sc-ambient` |
| **`md`** | `--bk-shadow-md` | `--shadow-md` | `shadow-md` | `2×` / `2.5×` / `-0.5×` / `--_sc-key` | `1×` / `1×` / `-1×` / `--_sc-ambient` |
| **`lg`** | `--bk-shadow-lg` | `--shadow-lg` | `shadow-lg` | `4×` / `4×` / `-1×` / `--_sc-key` | `2×` / `2×` / `-1.5×` / `--_sc-ambient` |
| **`xl`** | `--bk-shadow-xl` | `--shadow-xl` | `shadow-xl` | `8×` / `6.5×` / `-2×` / `--_sc-deep` | `4×` / `3×` / `-2×` / `--_sc-key` |
| **`2xl`** | `--bk-shadow-2xl` | `--shadow-2xl` | `shadow-2xl` | `12×` / `10×` / `-3×` / `--_sc-deep` | — |
| **`card`** | `--bk-shadow-card` | `--shadow-card` | `shadow-card` | `2×` / `5×` / `-1×` / `--_sc-ambient` | — |
| **`float`** | `--bk-shadow-float` | `--shadow-float` | `shadow-float` | `5×` / `7.5×` / `-2×` / `--_sc-deep` | — |

*(Setting `--shadow-blur: 0px` produces crisp hard-offset shadows across every step while preserving all `y` and `spread` ratios.)*

---

## 08. Controls

Source: `theme-calculations.css`, `utilities.css`

### Button Variant Token Transitions
| Variant | Base Input | Background | Foreground | Hover (OKLCH Mix) | Border |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary** | `--primary` / `--primary-foreground` | `--bk-button-primary` | `--bk-button-primary-foreground` | `--bk-button-primary-hover` (`88%` + `--foreground`) | `--bk-button-primary-border`\* |
| **Secondary** | `--secondary` / `--secondary-foreground` | `--bk-button-secondary` | `--bk-button-secondary-foreground` | `--bk-button-secondary-hover` (`88%` + `--foreground`) | `--bk-button-secondary-border`\* |
| **Accent** | `--accent` / `--accent-foreground` | `--bk-button-accent` | `--bk-button-accent-foreground` | `--bk-button-accent-hover` (`88%` + `--foreground`) | `--bk-button-accent-border`\* |
| **Destructive** | `--destructive` / `--destructive-foreground` | `--bk-button-destructive` | `--bk-button-destructive-foreground` | `--bk-button-destructive-hover` (`86%` + black) | `--bk-button-destructive-border`\* |
| **Outline** | `--background` / `--foreground` / `--input` | `--bk-button-outline` | `--bk-button-outline-foreground` | `--bk-button-outline-hover` (`92%` + `--foreground`) | `--bk-button-outline-border` |
| **Disabled** | `--muted` / `--muted-foreground` | `--bk-button-disabled` | `--bk-button-disabled-foreground` | — | `--bk-button-disabled-border`\* |

*\*Pending CSS implementation: only `--bk-button-outline-border` is currently defined in `theme-calculations.css`. The five starred `--bk-button-*-border` tokens are reserved in this map and can be added to `theme-calculations.css` once confirmed.*

### Tailwind Button Color Aliases (`utilities.css` `@theme inline`)
| Derived token | `@theme inline` Token | Utility example |
| :--- | :--- | :--- |
| `--bk-button-primary` | `--color-button-primary` | `bg-button-primary`, `text-button-primary` |
| `--bk-button-primary-foreground` | `--color-button-primary-foreground` | `text-button-primary-foreground` |
| `--bk-button-primary-hover` | `--color-button-primary-hover` | `hover:bg-button-primary-hover` |
| `--bk-button-secondary` | `--color-button-secondary` | `bg-button-secondary`, `text-button-secondary` |
| `--bk-button-secondary-foreground` | `--color-button-secondary-foreground` | `text-button-secondary-foreground` |
| `--bk-button-secondary-hover` | `--color-button-secondary-hover` | `hover:bg-button-secondary-hover` |

### Control Engine Composition (`utilities.css`)
```text
Layer A1 (Size & Geometry)     +  Layer B (Color Scheme)          +  Layer A2 (Variant & States)
.btn / .btn-xs..xl                .control-color-<palette>           .control-filled / .control-outline
.pill-xs..lg / .pill-default      sets private --_ctrl-bg,           .control-pill-outline / .control-translucent
.btn-rounded / .pill-rounded      --_ctrl-fg, --_ctrl-border,        .control-transparent
.input-rounded / .checkout-field  --_ctrl-muted, --_ctrl-ring-*      .control-border-{background|foreground|faded}
```

| Variant Utility | Fill (`background-color`) | Text (`color`) | Border (`--selected-control-border` fallback) | `:focus-visible` Ring (`2px solid`, `offset: 3px`) |
| :--- | :--- | :--- | :--- | :--- |
| `.control-filled` | `--_ctrl-bg` | `--_ctrl-fg` | `2px solid var(--_ctrl-bg)` | `--_ctrl-ring-filled` (`*-800`) |
| `.control-outline` | `transparent` | `--_ctrl-bg` | `2px solid var(--_ctrl-bg)` | `--_ctrl-ring-outline` (`*-300`) |
| `.control-pill-outline` | `transparent` | `--_ctrl-bg` | `2px solid var(--_ctrl-bg)` | `--_ctrl-ring-outline` (`*-300`) |
| `.control-translucent` | `color-mix(15% --_ctrl-bg, transparent)` | `--_ctrl-bg` | `2px solid var(--_ctrl-bg)` | `--_ctrl-ring-translucent` (`*-100`) |
| `.control-transparent` | `transparent` | `--_ctrl-bg` | `none` (`transparent`) | `color-mix(50% --_ctrl-bg, transparent)` |

- **Border intent override:** `.control-border-background` (`--_ctrl-bg`), `.control-border-foreground` (`--_ctrl-fg`), and `.control-border-faded` (`--_ctrl-border`) set `--selected-control-border`.
- **Border widths:** `.btn*` utilities consume `--bk-button-border-width` / `--bk-button-border-width-lg` directly; private `--_ctrl-*` vars never shadow global `--border` or `--muted`.
- **Legacy `focus-*` utilities:** `--button-bg`, `--button-fg`, `--icon-bg`, `--icon-fg`, `--invert-bg`, `--invert-fg` are flagged `TODO` pending usage audit.

---

## 09. Motion

Source: `keyframes.css`

| Knob / Default | `@theme` Token | Utility | Purpose |
| :--- | :--- | :--- | :--- |
| *(static)* | `--animate-spin` (`spin 1s linear infinite`) | `animate-spin` | Spinner rotation. |
| `--animation-delay` (`0s`) | `--animate-fade-in` (`fade-in 1s var(--animation-delay, 0s) ease forwards`) | `animate-fade-in` | Entrance fade. |
| `--animation-delay` (`0s`) | `--animate-fade-up` (`fade-up 1s var(--animation-delay, 0s) ease forwards`) | `animate-fade-up` | Upward entrance fade. |
| `--duration` (`20s`), `--gap` (`1rem`) | `--animate-marquee` (`marquee var(--duration, 20s) infinite linear`) | `animate-marquee` | Horizontal marquee. |
| `--duration` (`20s`), `--gap` (`1rem`) | `--animate-marquee-vertical` (`marquee-vertical var(--duration, 20s) linear infinite`) | `animate-marquee-vertical` | Vertical marquee. |
| `--shimmer-width` (`100px`) | `--animate-shimmer` (`shimmer 8s infinite`) | `animate-shimmer` | Shimmer sweep. |

*(All animations and transitions are safeguarded by a global `@media (prefers-reduced-motion: reduce)` rule in `keyframes.css`.)*

---

## 10. Migration reference

Archived Fumadocs migration tokens must **never** appear in new or refactored code:

| Banned Legacy Token | Use Instead |
| :--- | :--- |
| `--bk-action-primary` | `--bk-button-primary` |
| `--bk-action-primary-text` | `--bk-button-primary-foreground` |
| `--bk-action-emphasis` | `--bk-button-accent` |
| `--bk-action-emphasis-text` | `--bk-button-accent-foreground` |
| `--bk-bg-surface` | `--bk-secondary-surface` or `--background` |
| `--bk-bg-surface-subtle` | `--muted` |
| `--bk-bg-surface-dark` | `--bk-secondary-surface` (`.dark`) |
| `--bk-border-subtle` | `--bk-border` |
| `--bk-focus` | `--ring` |
| `--bk-radius-md` | `--bk-{card,button,pill,input}-radius-md` or `--radius-md` |
| `--bk-radius-lg` | `--bk-{card,button,pill,input}-radius-lg` or `--radius-lg` |
| `--bk-radius-full` | `--bk-{button,pill,input}-rounded` or Tailwind `rounded-full` |
| `--bk-text-primary` | `--foreground` |
| `--bk-text-secondary` | `--bk-muted-foreground` |
| `--bk-text-muted` | `--bk-muted-foreground` |
| `--bk-text-inverse` | `--primary-foreground` or surface `*-foreground` |
| `--bk-status-*` | Explicit design tokens (do not resurrect legacy names) |
| `--bk-overlay-backdrop` | Explicit design tokens (do not resurrect legacy names) |
