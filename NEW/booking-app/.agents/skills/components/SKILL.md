---
name: "components"
description: >-
  For designing, building, auditing, documenting, and distributing accessible reusable UI components, component libraries, design-system primitives, and React/Tailwind UI implementations. Select the appropriate internal guide and examples for the task. Skills include specify, design, implement, review, document, and release reusable UI components and design-system primitives. Use for component anatomy, variants and states, Figma-to-code handoff, tokens and themes, accessible interactions, typed props and slots, compound and headless components, primitive dependency audits, Storybook stories and interaction tests, responsive visual QA, package or registry exports, and component migrations.
---
# Components

Use this **single skill entry point** for all component-design and component-engineering work. The linked guides are internal reference documents, **not independently installable skills**. Read only the guides needed for the user's task, then consult their referenced source files.

## Routing table

| User request / intent | Internal guide | Scope |
| --- | --- | --- |
| Architecture, compound components, component APIs, composition, testing patterns | [Component architecture](guides/component-architecture/GUIDE.md) | Architectural patterns and examples |
| Build accessible, composable primitives or publish a reusable component library | [Building components](guides/building-components/GUIDE.md) | Reference hub for accessibility, polymorphism, tokens, distribution, and docs |
| Generate a new component in an existing StyleSeed/Tailwind v4 project | [UI component](guides/ui-component/GUIDE.md) | Project-specific conventions; apply **only** if its prerequisites hold |
| Work with core library, semantic tokens, layout, common component APIs, or showcases | [Core components](guides/core-components/GUIDE.md) | Design-system patterns (platform-specific examples) |
| Audit component dependencies, shared primitives, version divergence, or migration impact | [Component dependency audit](guides/component-dependency-audit/GUIDE.md) | Dependency inventory, impact analysis, and SPFx examples |
| Examine existing UI component implementations | [UI examples](examples/ui/) | Source examples; adapt to project's dependencies |


## Execution workflow

1. Determine whether the work is architecture, construction, audit, documentation, showcase, or distribution; choose relevant guides from the table.
2. Inspect the actual project's framework, versions, tokens, components, imports, accessibility conventions, and test setup before applying any guide's examples. Trace the normal product entry point for an existing component.
3. Prefer existing project components and design tokens over inventing parallel primitives. Treat StyleSeed, React Native-like token APIs, and shadcn/Radix-style examples as distinct conventions, not universal defaults.
4. For new or modified components, define the accessible interaction model, controlled/uncontrolled API, typing, state, keyboard/focus behavior, styling, variants, and integration boundaries.
5. Establish the component contract. Describe required anatomy, states, interactions, responsive behavior, accessibility, and compatibility. Map design variants to meaningful props or slots. Resolve mismatches between design and implemented behavior using the task and repository conventions.
6. Implement with the existing primitive and semantic tokens where possible. Keep state ownership explicit, preserve native semantics and caller behavior, and expose focused composition points. Inspect the rendered result at representative sizes and themes.
7. Validate with the project's formatter, type checker, tests, story/preview system, and accessibility checks when available. Do not claim tests ran unless they did.
8. Document and verify the requested surface. When the project uses Storybook, use its existing story and provider patterns to expose meaningful states. Exercise the normal product path for integration-dependent behavior. Check public imports when packaging changes and report what was verified.
9. For npm/registry publishing or external distribution, consult the distribution references under `guides/building-components/references/`.


## Further references

The [Building Components guide](guides/building-components/GUIDE.md) links to its topic-level `.mdx` references, including accessibility, composition, design tokens, state, types, documentation, registry, and npm distribution.
The `examples/ui/` folder contains **source examples**, not a ready-to-install standalone library; check local dependencies and aliases before reuse.


| Task | Reference |
| --- | --- |
| Component anatomy, spec, variants, tokens, and Figma handoff | [Specification and design](references/specification.md) |
| Props, slots, controlled state, semantics, and accessibility | [Implementation and accessibility](references/implementation.md) |
| Stories, interaction tests, visual review, and integration QA | [Storybook and quality checks](references/verification.md) |
| Compound and headless APIs, polymorphism, CVA, StyleSeed, and bundled React primitives | [Architecture and source examples](references/architecture-and-examples.md) |
| Exports, manifests, packaging, and migration | [Distribution](references/distribution.md) |

Use the repository's installed framework and tooling. Use React Master for React app-level concerns and TypeScript Master for advanced type design when available.
