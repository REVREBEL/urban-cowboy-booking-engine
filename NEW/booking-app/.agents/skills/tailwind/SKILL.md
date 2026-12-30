---
name: tailwind
description: Implement, review, and debug Tailwind CSS v4. Use for CSS-first configuration, Vite or PostCSS setup, source detection, shared design tokens and shadcn/ui themes, dark mode, responsive and container-query layouts, custom utilities and variants, scoped CSS, and upgrades to Tailwind CSS v4. Also use for component design systems, theme-provider setup, advanced utilities, complex grid and flex layouts, masonry, sticky positioning, scroll snap, print layouts, accessibility checks, and official documentation lookup.
---

# Tailwind

1. Identify the installed v4 minor, styling entry point, build integration, and affected app or package. Trace which stylesheet actually reaches the page, Storybook preview, or library consumer. Check the pinned version before using a directive, utility, or variant introduced in a later v4 minor.
2. Classify the problem. Missing generated selectors indicate a candidate detection or compiler configuration issue. Generated CSS with no visual effect calls for inspecting stylesheet delivery, active variant conditions, the cascade, and resolved theme variables.
3. Use the existing semantic tokens and v4 utilities. Keep candidates statically discoverable. Add a theme token for a shared design role, a custom utility for reusable variant-aware behavior, or plain CSS for a local rule. For reusable layouts, choose between a viewport and container query based on what controls the available space.
4. Verify the production CSS output and the rendered component through the normal entry point. Check representative widths, themes, keyboard focus, and any package or Storybook consumers affected. State which checks ran.

| Task | Reference |
| --- | --- |
| Installation, missing classes, monorepos, and upgrade to v4 | [Build and migration](references/build-and-migration.md) |
| CSS-first tokens, semantic aliases, shadcn/ui, and dark mode | [Themes and tokens](references/themes-and-tokens.md) |
| Responsive layouts, utilities and variants, cascade, and scoped CSS | [Utilities and layout](references/utilities-and-layout.md) |
| Copyable v4 stylesheet illustrating semantic tokens and class-driven dark mode | [Theme example](assets/theme.css) |

## Specialist routing

Choose the primary route based on task intent. Read only the relevant guide and linked resources; combine routes when needed. The master workflow and actual installed version take precedence over generalized specialist advice.

| Task | Specialist guide |
| --- | --- |
| shadcn/ui theming, dark mode, theme providers and migration assets | [Theme Builder](guides/tailwind-theme-builder/GUIDE.md) |
| Responsive layouts, container queries, utility composition, new features and accessibility | [Patterns](guides/tailwind-patterns/GUIDE.md) |
| Complex Grid/Flexbox, subgrid, masonry, sticky positioning, scroll snap, full-bleed, logical spacing and print layouts | [Advanced Layouts](guides/tailwind-advanced-layouts/GUIDE.md) |
| Advanced CSS-first configuration, migrations, custom utilities and variants | [v4 Expert](guides/tailwind-v4-expert/GUIDE.md) |
| Official documentation, version-specific questions and snapshot synchronization | [v4 Docs](guides/tailwind-v4-docs/GUIDE.md) |
| Shared tokens, component variants and production component libraries | [Design System](guides/tailwind-design-system/GUIDE.md) |

## Supporting resources

- [implementation-playbook.md](guides/tailwind-design-system/resources/implementation-playbook.md) — tailwind-design-system.
- [components.json](guides/tailwind-theme-builder/assets/components.json) — tailwind-theme-builder.
- [index.css](guides/tailwind-theme-builder/assets/index.css) — tailwind-theme-builder.
- [theme-provider.tsx](guides/tailwind-theme-builder/assets/theme-provider.tsx) — tailwind-theme-builder.
- [tsconfig.app.json](guides/tailwind-theme-builder/assets/tsconfig.app.json) — tailwind-theme-builder.
- [utils.ts](guides/tailwind-theme-builder/assets/utils.ts) — tailwind-theme-builder.
- [vite.config.ts](guides/tailwind-theme-builder/assets/vite.config.ts) — tailwind-theme-builder.
- [migration-guide.md](guides/tailwind-theme-builder/references/migration-guide.md) — tailwind-theme-builder.
- [docs-source.txt](guides/tailwind-v4-docs/references/docs-source.txt) — tailwind-v4-docs.
- [engineering-playbook.md](guides/tailwind-v4-docs/references/engineering-playbook.md) — tailwind-v4-docs.
- [gotchas.md](guides/tailwind-v4-docs/references/gotchas.md) — tailwind-v4-docs.
- [sync_tailwind_docs.py](guides/tailwind-v4-docs/scripts/sync_tailwind_docs.py) — tailwind-v4-docs.
- [1-migration.md](guides/tailwind-v4-expert/references/1-migration.md) — tailwind-v4-expert.
- [2-design-system.md](guides/tailwind-v4-expert/references/2-design-system.md) — tailwind-v4-expert.
- [3-layout-and-containers.md](guides/tailwind-v4-expert/references/3-layout-and-containers.md) — tailwind-v4-expert.
- [4-custom-utilities.md](guides/tailwind-v4-expert/references/4-custom-utilities.md) — tailwind-v4-expert.

The official docs snapshot is optional and generated locally only with explicit license acceptance. Do not distribute generated snapshot content with the skill. Use bundled engineering guidance if initialization is unavailable, and distinguish it from current official documentation.
