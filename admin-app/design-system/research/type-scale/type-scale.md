# Mux `/pricing` — Effective Type Scale

## Evidence basis and limits

- **Bound target**: `mux.com/pricing` — re-confirmed from the saved mirror (`<title>` and `og:url` = `https://www.mux.com/pricing`). **No browser tool is mounted this session**, so the live tab could not be inspected and `getComputedStyle()` could not be run.
- **Verified values** come from compiled CSS declarations in `_next/static/immutable/chunks/37pyuc_dwm6w6.css` (the `:root,:host` token block and the utility rules) plus class strings in `pricing.html`. Pixel values use a 16px root (`1rem = 16px`). Nothing below is inferred from a utility class name alone.
- **Unverified**: final rendered computed styles, whether `--body` / `--display` / `--mono` runtime vars are overridden by an injected font, and whether webfonts actually load. Screenshots: unavailable.

## Token scale (verified from compiled `:root,:host`)

| Step | Token | rem | px | Adjacent ratio |
|---|---|---|---|---|
| xs | `--text-xs` | 0.75rem | 12 | — |
| sm | `--text-sm` | 0.875rem | 14 | 1.167 |
| base | `--text-base` | 1rem | 16 | 1.143 |
| md | `--text-md` | 1.125rem | 18 | 1.125 |
| lg | `--text-lg` | 1.3125rem | 21 | 1.167 |
| xl | `--text-xl` | 1.5rem | 24 | 1.143 |
| 2xl | `--text-2xl` | 1.75rem | 28 | 1.167 |
| 3xl | `--text-3xl` | 2rem | 32 | 1.143 |
| 4xl | `--text-4xl` | 2.25rem | 36 | 1.125 |
| 5xl | `--text-5xl` | 3.125rem | 50 | 1.389 |
| 6xl | `--text-6xl` | 4.125rem | 66 | 1.320 |

**Ratio finding**: this is **not** a strict modular scale. Steps 12→36 follow a repeating ~1.125–1.167 pattern (equivalent to alternating major/minor thirds), then jump at 5xl (×1.389) and 6xl (×1.32) to create display sizes. Do not model it as a single ratio such as 1.25.

## Line-height tokens (verified)

| Token | Value | Typical pairing |
|---|---|---|
| `--leading-none` | 1 | — |
| `--leading-heading-sm` | 1.05 | — |
| `--leading-heading` | 1.15 | h1/h3/h4 |
| `--leading-heading-2` | 1.2 | h2 section titles |
| `--leading-heading-4` | 1.4 | — |
| `--leading-mono` | 1.2 | mono buttons/badges |
| `--leading-code` | 1.6 | — |
| `--leading-normal` | 1.5 | body copy |

Computed line boxes for the main pairings: h1 `66px × 1.15 = 75.9px`; h2 `50px × 1.2 = 60px`; h3 `32px × 1.15 = 36.8px`; body `16px × 1.5 = 24px`; mono button `14px × 1.2 = 16.8px`.

## Font families (verified from compiled utility rules)

| Role | Class | Declared stack |
|---|---|---|
| Display | `.font-display` | `var(--display, "Rotonto", "Rotonto Fallback", Helvetica, sans-serif)` |
| Body | `.font-body` | `var(--body, "Aeonik", "Aeonik Fallback", Helvetica, sans-serif)` |
| Mono | `.font-mono` | `var(--mono, "JetBrains Mono", "JetBrains Mono Fallback", monaco, monospace)` |

Note: a `.825em` font-size rule exists only as the descendant selector `.[\&_\.font-mono]\:text-\[0\.825em\] .font-mono` — it is **not** a global `.font-mono` rule, so `font-mono text-sm` still computes to 14px.

## Weights, casing, tracking

- `--font-weight-normal: 400` (`.font-normal`), `--font-weight-bold: 700` (`.font-bold`) — no intermediate weights declared.
- `.uppercase` → `text-transform: uppercase`; `.normal-case` → `none`.
- `--tracking-normal: 0em`; `--tracking-wide: .02em`, applied by `.tracking-wide` (which also sets `font-feature-settings: "kern", "dlig"`). `.text-base` separately applies `letter-spacing: .02em`.
- Underline offsets: `--text-underline-offset-normal: .3em`, `--text-underline-offset-heading: .22em`, mono `.125em`.

## Effective per-tag scale (from actual markup class strings)

| Tag | Families | Sizes used | Weight | Line-height | Case / tracking | Count |
|---|---|---|---|---|---|---|
| h1 | display | `text-3xl` (32) base → `sm:4xl` (36) → `md:5xl` (50) → `lg:6xl` (66) | 400 | 1.15 | uppercase, `.02em` | 1 |
| h2 | display / body / mono | `text-3xl` (32) base → `md:5xl` (50); also `md:2xl` (28), `text-xl` (24), mono `text-sm` (14) | 400 / 700 | 1.2, some 1.15 / 1.2 | mostly normal-case, some uppercase | 8 |
| h3 | body | `text-xl` (24), `md:3xl` (32), `text-lg` (21), `text-base` (16) | 700 mostly, some 400 | 1.15, some 1.5 | normal-case | 31 |
| h4 | body | `text-md` (18) / `sm:lg` (21) and `text-xl` (24) / `xl:3xl` (32) | 700 | 1.15 | normal-case | 6 |
| h5 / h6 | — | — | — | — | — | **0 on this page** |
| p | body | `text-base` (16), `text-md` (18) | 400 mostly, 700 for emphasis | 1.5 | normal-case, `.02em` | 61 |
| button | mono / body | `text-sm` (14), `text-xs` (12), `text-md` (18), `text-lg` (21) | 400 | 1.2 (mono) | uppercase (mono), some normal-case | 55 |
| label | body | `text-base` (16) | 700 | 1.5 | normal-case, `.02em` | 17 (1 with type classes) |

Representative exact class strings:

- h1: `font-display text-3xl tracking-wide sm:text-4xl md:text-5xl lg:text-6xl leading-heading font-normal uppercase`
- h2 section title: `font-display text-3xl tracking-wide md:text-5xl leading-heading-2 font-normal normal-case`
- h3 card title: `font-body text-xl md:text-3xl leading-heading font-bold normal-case`
- h4: `font-body leading-heading font-bold normal-case text-md sm:text-lg`
- p: `font-body text-base tracking-wide leading-normal font-normal normal-case`
- button (CTA label): `font-mono text-sm leading-mono font-normal uppercase`

## Responsive breakpoints (verified from compiled media queries)

| Variant | Min-width |
|---|---|
| `sm:` | 504px |
| `md:` | 784px |
| `lg:` | 1176px |
| `xl:` | 1456px |

Note: `.text-6xl` has **no base rule** in the compiled CSS — it exists only as `lg:text-6xl` / `xl:text-6xl`, matching the h1 usage above.

## Evidence files

- `research/type-scale/type-scale.md` — this scale.
- `research/type-scale/type-specimen.html` — self-contained rendered specimen of the exact tokens and pairings.
- `research/type-scale/dom-type-stats.json` — per-tag type-class counts.
- `research/type-scale/evidence-manifest.json` — sources, selectors, and verification status.

## Follow-up

Mount a browser tool or paste `getComputedStyle()` output to confirm runtime font loading and the responsive breakpoint results, and to capture screenshots.
