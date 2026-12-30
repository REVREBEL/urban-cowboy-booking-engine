---
name: typescript
description: TypeScript and JavaScript engineering master skill for idiomatic code, advanced types, enterprise contracts, compiler diagnostics, module resolution, monorepos, migrations, project scaffolding, React and Node.js patterns, runtime validation, strict configuration, and diagnostic utilities.
---

# TypeScript Master Skill

Select the relevant route below and read the linked guide or reference before implementation. Combine routes when a task spans concerns; do not load every document by default. All paths are relative to this file unless otherwise stated. Guides are internal resources, not separately invoked skills.

## Task router

| Task | Primary destination |
|---|---|
| Language fundamentals, idioms, async, functions, anti-patterns | [Core](guides/typescript-core/GUIDE.md) |
| Generics, conditional and mapped types, inference, reusable type utilities | [Advanced Types](guides/typescript-advanced-types/GUIDE.md) |
| Enterprise architecture, public contracts, decorators, strictness | [Pro](guides/typescript-pro/GUIDE.md) |
| Compiler diagnostics, performance, ESM/CJS, migrations, monorepos | [Expert](guides/typescript-expert/GUIDE.md) |
| Node.js, React, Next.js, Vite and library project setup | [Scaffold](guides/typescript-scaffold/GUIDE.md) |
| Runtime validation, Zod schemas and DTOs | [Validation Patterns](references/validation-patterns.md) |
| Coding standards and strict configuration | [TypeScript Standards](references/typescript-standards.md) |
| Tooling detection, diagnostics and automation | [Adapter](references/typescript-adapter.md) and scripts below |

## Shared reference library

Frontend and backend references were recovered from the supplied development-guidelines archives. Their examples reflect their original application conventions, not universal requirements. Match the actual repository and installed versions.

- [Async And Errors](references/async-and-errors.md)
- [Backend Complete Examples](references/backend-complete-examples.md)
- [Component Patterns](references/component-patterns.md)
- [Data Fetching](references/data-fetching.md)
- [Database Patterns](references/database-patterns.md)
- [Frontend Complete Examples](references/frontend-complete-examples.md)
- [Loading And Error States](references/loading-and-error-states.md)
- [Routing And Controllers](references/routing-and-controllers.md)
- [Sentry And Monitoring](references/sentry-and-monitoring.md)
- [Services And Repositories](references/services-and-repositories.md)
- [Typescript Adapter](references/typescript-adapter.md)
- [Typescript Standards](references/typescript-standards.md)
- [Validation Patterns](references/validation-patterns.md)

## Specialist resources

- [implementation-playbook.md](guides/typescript-advanced-types/resources/implementation-playbook.md)
- [tsconfig-strict.json](guides/typescript-expert/references/tsconfig-strict.json)
- [typescript-cheatsheet.md](guides/typescript-expert/references/typescript-cheatsheet.md)
- [utility-types.ts](guides/typescript-expert/references/utility-types.ts)

## Utility scripts

- [Project diagnostics](scripts/ts_diagnostic.py): inspect TypeScript project and configuration.
- [Type coverage](scripts/type_coverage.py): heuristic source analysis, not compiler-derived coverage.
- [Component generator](scripts/component_generator.py): React/Next.js component scaffolding, optional tests and Storybook.

Inspect script source and CLI options before running; use the project root and explicit output paths as appropriate. Do not install dependencies, overwrite files, or execute mutating commands without authorization.

## Execution and verification

Inspect existing configuration, runtime, dependency versions and conventions. Prefer project-local tooling and scripts. Make focused changes; validate with relevant type checks, lint, tests and builds. Treat bundled examples as starting points and verify compatibility with the target environment. External specialist skills and project scripts mentioned in source material are not guaranteed to be installed. Report any validation gaps.
