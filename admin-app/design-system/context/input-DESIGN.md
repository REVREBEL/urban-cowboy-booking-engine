---
name: "Admin Portal Design System"
category: Brands
surface: web
colors:
  canvas: "#e2e4dd"
  surface: "#ffffff"
  foreground: "#000000"
  muted: "#828c97"
  border: "#d0d2c8"
  accent: "#ffb200"
  accent-secondary: "#ff6100"
---

# Admin Portal Design System

> Category: Brands

> Surface: web

*High-clarity operational admin interface: blueprint-grid surfaces, charcoal structure, amber/ember action accents, tactile pill controls.*

Scoped Admin Portal design system built for React, TypeScript, Vinext/Vite, and Tailwind CSS v4.

## Color Palette

| Role | Name | Hex | Usage |
| --- | --- | --- | --- |
| background | Canvas | `#e2e4dd` | page canvas (olive drafting) |
| surface | Surface | `#ffffff` | cards, panels, containers |
| foreground | Foreground | `#000000` | body text and headings |
| muted | Muted | `#828c97` | muted text, placeholders (steel) |
| border | Border | `#d0d2c8` | rules, dividers, grid lines (linen) |
| accent | Accent | `#ffb200` | primary actions (amber) |
| accent-secondary | Accent Secondary | `#ff6100` | ember CTA accent |

## Typography
- **Display:** Rotonto — weights 400, 700 — fallbacks: Helvetica Neue, Arial, sans-serif
- **Body:** Aeonik — weights 400, 500, 700 — fallbacks: Inter, system-ui, -apple-system, Segoe UI, Helvetica Neue, Arial, sans-serif
- **Mono:** JetBrains Mono — weights 600 — fallbacks: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace

## Voice & Tone

- **Adjectives:** high-clarity, operational, tactile, scannable
- **Tone:** High-clarity developer/operational structure with approachable, tactile controls.

### Messaging pillars
- High-clarity developer/operational structure with approachable, tactile controls.
- Technical blueprint grids, high-contrast action cues, structured container grouping.
- Quick scannability, predictable baselines, unmistakable primary actions over ornamental noise.

### Vocabulary
- **Use:** --ap-* tokens, ap-* utilities, TopNavBar, .ap / [data-portal="ap"] scoping
- **Avoid:** raw hex literals, tailwind.config.*, unscoped portaled overlays, competing primary CTAs

## Imagery

- **Style:** Technical blueprint grids; Mux Pricing-inspired structured grouping.
- **Subjects:** Admin dashboards, pricing tiers, navigation headers, cards, strips
- **Treatment:** Light grid surfaces with charcoal structure and amber/ember accents; no heavy drop shadows; softened radii 4-12px.
- **Avoid:** Ornamental noise, crowded corner badges, generated placeholders for real referents

## Layout

- **Radius:** 8px (range 4px-12px; pill controls 9999px/112px)
- **Border weight:** 1px
- **Spacing:** 8px baseline grid

### Posture rules
- Sticky full-bleed TopNavBar with centered 1200px container; brand left, nav center, secondary link + primary pill CTA right; collapse below lg.
- Tier/feature cards stack title -> summary -> scannable rows -> bottom-aligned primary CTA for a shared finish line.
- Nested sub-rows and tabs use subtle surface or hairline separation, not heavy double borders.
- Full-width horizontal strips beneath multi-column grids for distinct qualification/action paths.
- Portaled overlays (modal, dropdown, popover, menu, tooltip) must carry .ap or data-portal="ap".
- Visible :focus-visible outlines (#0091ff) on all interactive controls.