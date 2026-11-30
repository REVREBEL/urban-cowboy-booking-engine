# Mux `/pricing` — Component Inventory

## Evidence basis and limits

- **Bound target**: `mux.com/pricing` (title `Scalable and affordable video streaming and storage | Pricing | Mux`, `og:url=https://www.mux.com/pricing`). Confirmed from the saved mirror `pricing.html`, not from a live tab — **no browser-automation tool is mounted in this session**, so the live tab state could not be confirmed and `window.getComputedStyle()` could not be run.
- **Source of truth used**: downloaded mirror of the exact URL at `/Users/garystringham/github-revrebel/urban-cowboy-booking-engine/webflow_backend/mux/pricing.html` (730,053 bytes) plus the compiled stylesheet it references, primarily `_next/static/immutable/chunks/37pyuc_dwm6w6.css` (185,914 bytes).
- **Verified** = read directly from compiled CSS declarations or the DOM markup. **Unverified** = would require a live render (screenshots, final computed cascade, responsive breakpoint resolution, pseudo-element states at runtime). No pixel value, color, or shape below was inferred from a Tailwind class name — every value is resolved to its compiled declaration.
- **Screenshots: not available** — no browser tool to capture them.

## Design tokens resolved from compiled CSS (verified)

| Token | Value | Compiled declaration |
|---|---|---|
| `--spacing` | `1.75rem` = **28px** | `:root,:host` in `37pyuc_dwm6w6.css` |
| `--color-putty` (canvas) | `#e2e4dd` | same |
| `--color-putty-deep` (border) | `#d0d2c8` | same |
| `--color-white` | `#ffffff` | same |
| `--color-black` | `#000000` | same |
| `--color-gray` | `#828c97` | same |
| `--color-gray-dark` | `#565e67` | same |
| `--color-yellow` | `#ffb200` | same |
| `--color-yellow-dark` | `#bd8209` | same |
| `--color-orange` | `#ff6100` | same |
| `--font-body` | `"Aeonik", "Aeonik Fallback", Helvetica, sans-serif` | `--font-body:var(--body,...)` |
| `--font-display` | `"Rotonto", "Rotonto Fallback", Helvetica, sans-serif` | `.font-display` |
| `--font-mono` | `"JetBrains Mono", "JetBrains Mono Fallback", monaco, monospace` | `.font-mono` |
| `--radius-1` | `var(--spacing)` = **28px** | `.rounded-1{border-radius:var(--spacing)}` |
| `--ease-in-out-energetic` | `cubic-bezier(.7, 0, .3, 1)` | `:root` |
| `--default-transition-duration` | `.15s` | `:root` |
| `--leading-heading` | `1.15`; `--leading-mono` `1.2`; `--leading-normal` `1.5` | `:root` |
| `--tracking-wide` | `.02em` | `:root` |

Derived utilities: `.rounded-4` = `calc(var(--spacing)*4)` = **112px**; `.min-h-2` = `calc(var(--spacing)*2)` = **56px**; `.gap-1`/`.px-1` = 28px; `.py-2` = 56px; `.py-0.5` = `calc(var(--spacing)*.5)` = 14px; `.duration-short` = **.12s**; `.duration-medium` = **.2s**; `.border` = **1px solid**; grid background `.bg-mux-build-putty` uses a 56×56 SVG grid (stroke `#e2e4dd`) — **defined in CSS but not applied on this page**.

## Component families

Counts are exact string matches against `pricing.html`; class strings are verbatim.

### 1. Pricing plan cards — 3 primary `row-span-4` grid cards (8 instances incl. responsive variants)

Selector: `div.rounded-1.overflow-hidden.border-ctx-gray.bg-white….-m-0.5px.relative.row-span-4.grid.auto-rows-auto`

- Container: `border-radius: 28px` (`.rounded-1`); `border: 1px solid` (`.border` + `.border-ctx-gray` → `var(--mux-border-ctx, #828c97)`); `padding-inline: 28px` (`.px-1`), `padding-block: 56px` (`.py-2`), responsive `sm:px-2` / `lg:px-1` / `xl:px-2` [breakpoint values unverified without render]; `background-color: #ffffff` (`.bg-white`); `box-shadow`: none declared.
- Inner layout: `display:grid`, `auto-rows-auto`, `align-content:start`, `gap:28px` (`.gap-1`), subgrid via `@supports (grid-template-rows: subgrid)`.
- Adjacent cards: `-m-0.5px` = `calc(var(--spacing)*-.5)` = **-14px** margin overlap → borders visually meet/flush (not a 56px gap). Section wrapper: `relative -my-px border-y grid grid-cols-xs|sm|lg|xl bg-putty border-ctx-gray` on `#e2e4dd` canvas with hairline borders.
- Plan names: `Free`, `Pay as you go`, `Pre-pay`, plus `Enterprise` variant. No standalone price display in card header; header holds only `<h3>`.
- Typography: header `h3.font-body.text-xl.md:text-3xl.leading-heading.font-bold.normal-case` = Aeonik, `var(--text-xl)`=24px (3xl=32px at md), `line-height:1.15`, weight 700.
- No highlighted/disabled variant, no "most popular" badge in the card set; all cards share uniform border treatment. (A `span.font-mono…uppercase` badge pattern exists elsewhere on the page, 14 instances.)
- **Unverified**: final rendered pixel geometry at each breakpoint; computed `border-ctx-gray` if a context override (`--mux-border-ctx`) is set at runtime.

### 2. Feature list rows — 13

Selector: `li.-my-px.flex.min-h-1.items-center.gap-0.5.border-putty.py-0.125.border-b.pr-0.5.last:border-b-0`

- `display:flex`, `align-items:center`, `gap: calc(var(--spacing)*.5)` = 14px, `min-height:28px` (`.min-h-1`), `padding-block: 3.5px` (`.py-0.125` = 28×0.125).
- Divider: `border-bottom: 1px solid var(--color-putty)` = `#e2e4dd`, removed on `:last-child` (`last:border-b-0`). No divider under the card header/description.
- Each row: `svg[role=img]` (16×16 icon, `stroke-current`/`fill-current`, `text-black`) + `span.font-body.text-base.tracking-wide.leading-normal.font-normal.normal-case` Aeonik 1rem/`--tracking-wide: .02em`/1.5.
- Accessible icon naming: `aria-describedby` → hidden `<text class="sr-only">` (e.g. "Clock", "Star").

### 3. Pricing CTA buttons — 16 `relative group/button` anchors (2 primary card CTAs: `pricing-video-signup`, `pricing-video-payg-signup`)

Selector: `a.relative.group\/button.inline-block` → two stacked `<span>` layers.

- Rest layer: `min-h-2` = **56px** min-height; `display:flex; align-items:center; justify-content:center`; `padding-inline:56px` (`.px-2`), `padding-block:14px` (`.py-0.5`); `background-color:var(--color-putty)` = `#e2e4dd`; `border: 1px solid var(--mux-border-ctx,#bd8209)`; `border-radius:112px` (`.rounded-4`).
- Hover/focus layer (absolute inset-0, `aria-hidden=true`): `background-color:#ffb200`, `border-color:#bd8209`, `color:#000000`, `translate-y:0` at rest → `group-hover/button:-translate-y-[5.25px]` and `group-focus-visible/button:-translate-y-[5.25px]` → back to `translate-y:0` on `group-active/button`. Motion: `transition-property:transform,translate,scale,rotate`, `duration:.12s` (`.duration-short`), `ease:cubic-bezier(.7,0,.3,1)` (`.ease-in-out-energetic`), `will-change:transform`.
- Label: `span.font-mono.text-sm.leading-mono.font-normal.uppercase` = JetBrains Mono, `var(--text-sm)`=14px, line-height 1.2, weight 400, uppercase.
- Width: **inline** (`inline-block` anchor with intrinsic padding), not full-width.
- **Unverified**: computed rendered width/height in the live cascade; radio-range of the exact `-5.25px` at runtime (value is literal in compiled CSS).

### 4. FAQ accordion — 8 triggers, 12 `data-state` panels, 8 chevrons

- Trigger: `button.group.flex.w-full.items-center.[text-align:inherit].min-h-3.py-0.5.px-1.sm:px-2.md:px-0` (min-height `calc(28px*3)` = 84px); heading `h3.font-body.text-xl…group-hover:underline group-focus-visible:underline`.
- Panel: `div.overflow-hidden.data-state-open:animate-radix-accordion-content-down.data-state-closed:animate-radix-accordion-content-up`, `role=region`, `aria-labelledby`, Radix `data-state`, animation `.2s cubic-bezier(.7,0,.3,1)`.
- Chevron: `svg.duration-short.ease-in-out-energetic.ml-auto.h-0.5.w-0.5.shrink-0.transition-transform.group-data-state-closed:rotate-45`.
- A11y: `aria-expanded` (24), `aria-controls` (31), `role=region` (12).

### 5. Tabs — 2 tablists, 7 tabs, 7 tabpanels

- `button[role=tab][aria-selected][data-state=active|inactive]`, `role=tablist` with `aria-orientation=horizontal`, panel wrapper `role=tabpanel`.
- Track: `div.border-putty.dark:border-gray-dark.relative.flex.justify-between.border-b`, `outline:none`.
- `aria-selected` (7), `aria-controls`, Radix `data-state`. Unverified: active-indicator computed color/width.

### 6. Billing usage slider — 3 thumbs

- `span[role=slider][aria-valuemin=0][aria-valuemax=200000][aria-orientation=horizontal][tabindex=0]`, Radix `data-orientation`.
- Track fill `span.bg-yellow.h-0.125`, thumb `span.rounded-4.h-0.5.w-0.5.transition-color.group-hover:bg-white`.
- `aria-valuemin`/`aria-valuemax`/`aria-valuetext` (3 each), `aria-hidden` (21).

### 7. Toggle group — 10 `aria-pressed` buttons

- `button.group.border-gray-dark.h-1.w-1.shrink-0.cursor-default.border` (28×28px, 1px `#565e67`) with `span.relative.flex.h-full.w-full…opacity-0 → group-data-[state=on]:opacity-100` and `span.rounded-1.content-empty.block.h-0.5.w-0.5.border.bg-green.border-green-dark` (green dot `#00be43` / `#00802d`).

### 8. Pricing comparison table — 1 table, 9 `<th>`, 14 `<td>`

- `td.relative.px-0.75.py-0.5.text-center` (`padding-inline:21px`, `padding-block:14px`, `text-align:center`).
- 29 `<dt>` / 29 `<dd>` definition pairs; `dd.text-right.tabular-nums` (27 instances).
- `th` header row present; exact computed header fill unverified (defined via context tokens `set-bg-ctx-*`).

### 9. Navigation & footer

- 53 anchors with `normal-case underline-offset-normal cursor-pointer group-hover:underline group-focus-visible:underline hover:underline focus-visible:underline` plus 19 with the inverse `no-underline` variant — the repeated nav/link pattern.
- `header` ×7, `section` ×13, `footer` ×1. Sticky nav wrapper uses `bg-putty border-ctx-gray text-black set-bg-ctx-putty set-border-ctx-gray sticky -top-px z-50`.

### 10. Icons and accessibility texture

- `svg` ×88; `path` ×139 with `stroke-current`/`fill-current` (29 combined); icons sized via inline `style="width:1rem;height:1rem;basis:1rem"`.
- `sr-only` appears 189× (74 `<text class="sr-only">` inside SVGs) — icon labels; `<a>` skip-link present.
- Roles observed: `img` 74, `region` 12, `tab` 7, `tabpanel` 7, `slider` 3, `tablist` 2, `group` 1.

## Evidence files (in project)

- `research/component-inventory/component-inventory.md` — this inventory.
- `research/component-inventory/specimens.html` — representative markup specimens (11 component types), extractable by hand.
- `research/component-inventory/dom-stats.json` — tag counts, top classes, repeated exact class strings, ARIA/role/data attributes.
- `research/component-inventory/body-clean.html` — script/noscript/on*=stripped `<body>` extract (215,123 bytes).
- `research/component-inventory/evidence-manifest.json` — source paths, counts, and verification status.

## Follow-up needed

- Mount a browser-automation tool (`@agent-browser` / Playwright) or paste `getComputedStyle()` output to convert the `[unverified]` live-render items into verified values and to capture screenshots.
- Confirm how many plan cards should be treated as the canonical "pricing tier card" (3 primary `row-span-4` cards vs. the 4 plan headings including Enterprise) before porting into the `.ap` design-system kit.
