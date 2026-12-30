---
name: shadcn
description: Build, install, discover, compose, style, audit, and migrate shadcn/ui components and design systems. Use for components.json, shadcn CLI, MCP, registries, presets, DESIGN.md, UI SDK, React Aria, Radix UI, Base UI, chat interfaces, Next.js, Tailwind v4, responsive layouts, accessibility, and Radix-to-Base UI migration.
---

# shadcn

Use this single entry point for shadcn/ui work. Load only the guides needed for the task; each guide links to its own references, templates and examples. All paths below are relative to this skill directory unless otherwise stated.

## Project preflight

1. Identify project root, package manager, package.json, lockfile, components.json, framework, aliases, installed components, primitive base, Tailwind version, appearance preset and existing design system. Run the appropriate package runner with `shadcn@latest info --json` when available and authorized; otherwise inspect local configuration.
2. Read the [core guide](guides/shadcn-core/GUIDE.md) for component work, registry operations, CLI patterns and composition rules. Check installed types and component docs before applying examples; use the actual package runner and alias paths.
3. Reuse existing wrappers and semantic tokens first. Inspect authorized registry items before implementing custom code; preview dependency and file changes. Do not assume paid registry access, change primitive base, overwrite customized files, switch presets, or migrate framework versions implicitly.
4. Preserve project component boundaries, accessibility, current visual intent and behavioral contracts. Treat older examples as patterns, not version-independent commands.

## Route by intent

| Intent | Guide |
| --- | --- |
| CLI, installation, configuration, updates, preset management, core composition | [Core](guides/shadcn-core/GUIDE.md) |
| MCP and CLI operations | [MCP](guides/shadcn-core/mcp.md), [CLI](guides/shadcn-core/cli.md) |
| Registry discovery and candidate selection | [Discovery](guides/shadcn-component-discovery/GUIDE.md), [registry-first](guides/shadcn-registry-first/GUIDE.md) |
| Registry authoring and distribution | [Registry authoring](guides/shadcn-core/registry.md) |
| Component integration, examples, forms and recipes | [UI integration](guides/shadcn-ui/GUIDE.md) |
| Architecture and component ownership | [Component boundaries](guides/shadcn-component-boundaries/GUIDE.md) |
| Audit implementation, accessibility, theme drift | [Component review](guides/shadcn-component-review/GUIDE.md) |
| Flex, grid, height, overflow, scroll and responsive layouts | [Layouts](guides/shadcn-layouts/GUIDE.md) |
| Tailwind v4/Vite, CSS variables, dark mode and upgrade | [Tailwind v4](guides/tailwind-v4-shadcn/GUIDE.md) |
| Next.js UI design and project architecture | [Next.js](guides/nextjs-shadcn/GUIDE.md) |
| Frontend-to-Next.js migration or scaffolding | [Next.js builder](guides/nextjs-shadcn-builder/GUIDE.md) |
| DESIGN.md, brand tokens, variants, showroom, state matrix | [Design system](guides/shadcn-core/design-system.md), [design system page](guides/shadcn-core/design-system-page.md) |
| Chat, streaming, message scroll, attachment and trace | [Chat rules](guides/shadcn-core/rules/chat.md) |
| UI SDK base | [UI SDK](guides/shadcn-core/rules/ui-sdk.md) |
| Radix versus Base UI APIs | [Base comparison](guides/shadcn-core/rules/base-vs-radix.md) |
| Single-component or project-wide Radix-to-Base migration | [Migration](guides/migrate-radix-to-base/GUIDE.md) |

## Reconciliation and version precedence

- User-approved project requirements and actual installed component APIs take precedence over all examples. The newer core guidance is canonical for CLI, composition, base-specific APIs, toast, forms, semantic styling and supported presets. Older specialists supply additional patterns only.
- For chat utilities or UI SDK primitives, verify availability in the installed version before use. React Aria is not interchangeable with Radix or Base UI; consult its actual docs and types.
- For migrations, use the dedicated migration guide, not generic update instructions. Its official registry golden-pair comparison is a narrow exception to routine CLI-only updates. Preserve custom wrappers; scan app consumers as well as wrappers; remove old dependencies only after the final migration and verification. Preview and obtain authorization before overwrites.
- A user-authorized existing standard registry can be used directly for an unambiguous primitive; ambiguous blocks, external or paid registries require source selection and authorization. Candidate comparison is optional.
- For old-form APIs, toast examples, aliases, styles, deprecated CLI flags, and historical framework commands in supplemental guides, consult the current core and project versions instead of copying blindly. Do not force migration solely to match newer examples.
- Resolve example script paths from their containing guide, not from the user's project root. Review scripts before execution; pass explicit project paths and never expose registry credentials.

## Verification and reporting

- Verify imports, types, dependency changes, lint and build using the project scripts. Test keyboard navigation, accessible names, focus behavior, disabled/loading/error states and responsive overflow in the browser when available.
- For design work, check semantic tokens, light/dark appearance, contrast, spacing and component state coverage. For review tasks, report findings with severity, file/line evidence, impact, actionable correction and verification.
- For migrations, follow the dedicated per-component reporting format and distinguish baseline failures, actual migrations, remaining wrappers and behavior differences.
- Read only relevant supplementary references; the [resource inventory](REFERENCES.md) lists every bundled guide, reference, script, template, asset and evaluation.

