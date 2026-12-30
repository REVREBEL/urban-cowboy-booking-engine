# Styling Standards

## Authority and hierarchy

Use approved primitives, supported variants, and Tailwind utilities, in that order. Use embedded component-scoped CSS only for exceptional rendering that cannot reasonably be expressed using those methods.

The canonical styles in `src/styles/` own semantic tokens, theme mappings, typography, base styles, resets and shared utilities. Follow [APP-THEME-TOKEN-MAP.md](APP-THEME-TOKEN-MAP.md) and [AGENT-COMPONENT-AUTHORING.md](AGENT-COMPONENT-AUTHORING.md). Do not introduce alternative palettes, token definitions or component-specific rules into application-wide stylesheets.

## Standard styling

Colors, typography, standard spacing, borders, radius and elevation must consume approved tokens. Use supported primitive variants; obtain approval for required new variants. Do not override primitive internals or use arbitrary !important declarations.

## Embedded component CSS exception

Specialized photography geometry, image masks, effects, hotspot coordinates, scroll behavior, complex responsive positioning and animation choreography may require CSS. Define and render that CSS directly in the owning TSX component. No separate component stylesheet, CSS Module, page stylesheet or centralized collection of component rules is permitted.

Use kebab-case component names and underscore-delimited element or state names:
- Root: .photo-gallery
- Element: .photo-gallery_fx-halo
- State: .photo-gallery_is-active
- Keyframe: photo-gallery_image-enter
- Local variable: --photo-gallery_ratio

Embedded style elements participate in the document cascade. Scope selectors to the owning root and namespaced elements. Do not target unrelated components, generic global classes, or primitive internals. The nearest common owning parent coordinates shared interaction through explicit state and props. Document-level selectors require explicit approval and narrowly bounded ownership.

Example inside PhotoGallery.tsx:

```tsx
<style>{`
  .photo-gallery .photo-gallery_fx-halo {
    position: absolute;
    inset: -6%;
    width: 112%;
    height: 112%;
    object-fit: cover;
    filter: blur(64px) saturate(160%);
    opacity: 0.55;
    pointer-events: none;
    z-index: 0;
  }
`}</style>
```

Use a static stylesheet string; supply dynamic geometry through namespaced local custom properties. Preserve accessibility, focus and reduced-motion behavior. Avoid repeated style injection for repeated component instances where practical.

## Token boundaries

| Property | Rule |
|---|---|
| Color, typography, standard spacing, radius, border and elevation | Approved canonical tokens |
| Geometry, aspect ratios, coordinates, viewport calculations | Explicit specialized values permitted |
| Filters, compositing, gradient stops, animation choreography | Explicit rendering parameters permitted; colors still use approved tokens |
| Local custom properties | Namespaced rendering parameters only; no replacement design tokens |

A blur radius is a rendering parameter, not a spacing token. A background color remains a design-system value. Component styles must move with their owning component when ownership changes.

## Compliance and acceptance

The drift detector must inspect embedded CSS, utility classes and stylesheet locations. Enforce namespaces, selector boundaries, token usage, primitive integrity and canonical token ownership. Permit necessary specialized numeric geometry, filters, transforms and motion values. Reject unauthorized global overrides, separate component stylesheets and alternative token systems. Do not disable checks or introduce blanket exclusions.

Verify responsive rendering, accessibility, interaction states and visual appearance. Required CI checks and visual and functional approval must pass before merge.
