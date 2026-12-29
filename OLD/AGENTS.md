### Execution Scope and Usage Efficiency

> Do not launch a browser for routine, nonvisual changes. Perform targeted visual verification when changes affect rendered layouts, responsive behavior, or interactive workflows.
Retain this section, except change the browser verification instruction to:

For small, localized changes such as swapping icons, adjusting styling, modifying button labels, or updating a single component:
- Inspect only the directly relevant files and dependencies.
- Reuse existing components and design tokens.
- Make the smallest necessary change.
- Do not run the full test suite unless specifically requested.
- Do not launch a browser or perform visual verification unless explicitly requested.
- Do not run production builds or restart servers for simple UI changes unless required to diagnose a reported problem.
- Avoid repeated searches, redundant file reads, and unnecessary tool calls.
- Run one targeted verification when appropriate.
- Report any additional issues without attempting unrelated fixes.
- If broader investigation becomes necessary, explain why before proceeding.

For larger features, architectural changes, integrations, and critical fixes, use the full verification workflow appropriate to the task.

**Optimize for correctness with proportional effort, not maximum activity.**

### Tailwind CSS v4 (Required)

This repository uses **Tailwind CSS v4**, not v3. Before changing UI classes or theme tokens, inspect `src/styles/index.css`, `src/styles/colors.css`, and `src/styles/utilities.css`. The app uses `@import "tailwindcss"`, `@theme` / `@theme inline`, and `@utility` for its CSS-first configuration.

- Write **Tailwind v4 syntax** in React `className` and styles. For example, use the v4 suffix important modifier `border-0!`, not a v3-style prefixed `!border-0`. Numeric spacing such as `w-38.5` is valid in v4.
- Do not add v3 `@tailwind base;`, `@tailwind components;`, `@tailwind utilities;`, or introduce a `tailwind.config.js` / v3-style plugin configuration as the source of truth.
- Use the project's existing semantic theme variables and v4 `group` / `data` state variants. Component styling belongs in the component where practical; do not create one-off global stylesheets for FocusAmenity.
- Before reusing the shared `Button`, account for its default hover opacity, pressed scaling, and rectangular focus ring. The photo hotspot medallion intentionally uses its own native accessible button and a **circular** keyboard-focus indicator.


Both applications use Tailwind v4. The syntax and styling requirements remain valid.
The stylesheet references should be application-specific:

| Booking Engine             | Admin Portal                  |
| -------------------------- | ----------------------------- |
| `src/styles/index.css`     | `admin-app/styles/index.css`  |
| `src/styles/colors.css`    | `admin-app/styles/colors.css` |
| `src/styles/utilities.css` | `admin-app/styles/theme.css`  |
| `src/styles/theme.css`     | `admin-app/app/globals.css`   |

The FocusAmenity and photo hotspot instructions are Booking Engine-specific.

### Shared Control Design Contract (Required for All Agents)

`src/components/ui/Button.tsx` and `src/components/ui/Pill.tsx` own all button and pill presentation. Screens, rate cards, and compositions only control placement, data, and callbacks.
- Use approved control props for the appearance: `variant`, `colorScheme`, `size`, `textCase`, `borderColor`, and the documented icon/loading/disabled props.
- **Do not override** radius, padding, border, fonts, tracking, colors, opacity, height, hover/focus, or pressed behavior with local classes, inline `style`, ancestor selectors, or important modifiers.
- Use `className` on shared controls **only** for approved placement classes such as `w-full`, `shrink-0`, `self-end`, or grid order/span. Place other layout styles on a wrapper.
- Do not forward opaque prop spreads into shared controls: explicitly pass the supported behavior props.
- If a new appearance is needed, extend the shared component's documented variant or token styles and its Fumadocs examples and relevant tests rather than introducing a screen-local workaround.
- An icon's own asset mask or dimensions belong on the icon child, not on the Button element.
- Run `pnpm run lint:controls` before committing. CI compares changed TSX files against `main` and **rejects newly introduced** overrides. Existing violations elsewhere are technical debt, not precedent; use `pnpm run lint:controls:all` for a full audit.

| Reference                    | Booking Engine | 
| ---------------------------- | -------------- | 
| Shared Button                | Exists         | 
| Shared Pill                  | Exists         | 
| `lint:controls`              | Configured     | 
| `lint:controls:all`          | Configured     | 
| `check-control-contract.mjs` | Exists         | 

This is enforced by `scripts/check-control-contract.mjs`. Only scoped exceptions approved in the shared design-system implementation should bypass this contract.


## Component Organization & Import Contracts (Required)
### Component Directory Structure

- All reusable React components must reside within `src/components/`, organized into logical, feature-specific subdirectories.
- Do not create standalone component directories directly under `src/`, at the application root, or outside the designated components directory.
- Shared, application-wide components belong in `components/global/`.
- Foundational UI primitives belong in `components/ui/`.
- Feature-specific components belong in their respective domain directories, such as `components/rooms/`, `components/rates/`, or `components/policies/`.
- Framework-required pages, layouts, and route handlers may remain in their designated routing directories. Reusable components consumed by those files must reside within `components/`.
- Before creating a component or directory, inspect the existing component library to prevent duplication.
- For the Admin Portal, apply these same conventions relative to `admin-app/components/`.

### Barrel Exports

- Every component directory must maintain an `index.ts` barrel file defining its public exports.
- The root `components/index.ts` must expose the public component library through its domain-level barrel files.
- When creating, moving, renaming, or removing a component, update all affected barrel exports in the same change.
- Use explicit named exports. Avoid wildcard exports that unintentionally expose internal implementation details.
- Consumers must import components through their designated barrel files rather than directly referencing individual component implementation files.
- Internal component dependencies may use direct relative imports within the same directory to prevent circular dependencies.
- Do not import from a barrel file that re-exports the importing component itself.

### Path Aliases
Use the configured TypeScript path aliases for all cross-directory imports:

| Alias | Directory |
|---|---|
| `@/*` | `src/*` |
| `@components/*` | `src/components/*` |
| `@data/*` | `src/data/*` |
| `@icons/*` | `public/assets/icons/*` |
| `@lib/*` | `src/lib/*` |
| `@hooks/*` | `src/hooks/*` |
| `@types/*` | `src/types/*` |

**Required:**
`import { SmartImage } from "@components/global";`

**Prohibited:**
`import { SmartImage } from "../../components/global/SmartImage";`
`import { SmartImage } from "@components/global/SmartImage";`

Relative imports are permitted for internal dependencies within the same directory. Cross-directory relative imports must not be introduced.

Path aliases must remain consistent across TypeScript, application bundlers, development environments, and test configurations. Each application must resolve aliases against its own designated source directories.


### Enforcement

Before submitting changes:

- Verify that all new components reside in their designated component directories.
- Verify that all public components are exposed through their corresponding barrel files.
- Verify that imports use the configured aliases and public export contracts.
- Check for circular dependencies, duplicate components, broken imports, and orphaned exports.
- Run TypeScript validation.
- Correct violations within the scope of the current change before submission.

These requirements are mandatory architectural conventions, not optional formatting preferences.

> Architectural conventions must be enforced through automated linting and CI validation. Documentation alone is not sufficient enforcement. New violations must fail validation, while existing violations must be tracked and resolved through deliberate migration.

**The primary outstanding issue is configuration and enforcement, not the architectural rules themselves.** The Admin Portal needs its own complete alias configuration and automated component/import contract validation.

## Canonical API Contract & Route Discovery (Required for All Agents)

`docs/api/` is the single canonical API contract for the booking engine and `admin-app/`. Feature-specific API notes are not authoritative.

- [`docs/api/openapi.yaml`](docs/api/openapi.yaml) — OpenAPI 3.1 specification (every discovered route/method).
- [`docs/api/route-inventory.json`](docs/api/route-inventory.json) — machine-readable canonical inventory.
- [`docs/api/route-matrix.md`](docs/api/route-matrix.md) — production / local-preview / admin-proxy availability and `file:line` source references.
- [`docs/api/route-evidence.md`](docs/api/route-evidence.md) — per-operation runtime evidence (request identity, observed status/response shape, explicit unsupported environments).
- [`docs/api/d1-audit-evidence.md`](docs/api/d1-audit-evidence.md) — per-operation D1 read and mutation evidence (seeded fixture surfaced, canonical tables changed, independent read-back, persistence, fail-closed outcomes).
- [`docs/api/README.md`](docs/api/README.md) — auth, tenant/property scope, errors, storage, verification procedure.
- [`docs/api/reference.html`](docs/api/reference.html) — self-hosted Scalar API Reference.

For migrated routes, author reusable Zod schemas in the Hono/Chanfana registration and regenerate OpenAPI and Orval clients; never duplicate their payload schema in the documentation. Run `pnpm run api:generate` and `pnpm run api:toolchain:generate`; SQL migrations remain authoritative. See the automated contracts section in `docs/api/README.md`.

Before implementing or calling any endpoint, **discover the route** in the matrix and read the referenced handler (`worker/index.ts`, nested handlers, or `admin-app/lib/api-proxy.ts`). Do not invent endpoint paths, methods, request bodies or response shapes. If the route is not in the inventory, add or fix the routing guard first, then regenerate; never document an unimplemented route as functional.

Generated artifacts must not be hand-edited. After any API, migration, proxy-allowlist or handler change:

```bash
node scripts/api/generate-route-inventory.mjs
node scripts/api/generate-openapi.mjs
node scripts/api/generate-route-matrix.mjs
node scripts/api/generate-route-evidence.mjs
node scripts/api/generate-d1-evidence.mjs
node scripts/api/verify-api-contract.mjs
```

`node scripts/api/verify-api-contract.mjs` is the CI gate (`.github/workflows/api-contract.yml`). It rejects specification errors, undocumented routes, contract drift, stale source references, admin-proxy allowlist changes, and false-success fallback behaviour. `tests/apiRouteAudit.test.ts` independently exercises every discovered operation for dispatch/status/response shape (not domain persistence or external-provider correctness), every unsupported path/method pair, unknown `/api/*` paths, nested-router authorization and admin-proxy exposure against the bundled Worker; `tests/d1ApiAudit.test.ts` and `node scripts/api/generate-d1-evidence.mjs` add structural D1 read/write coverage (`docs/api/d1-audit-evidence.md`) with exact field-level assertions in domain-specific tests, while field-level D1 coverage, runtime parity and external-provider gaps remain tracked under COW-215/216/217/218. **Unknown or unimplemented routes must return explicit errors; unsupported API methods must fail before the ASSETS/SPA fallback; never fabricate successful mutations or mock success responses.** SVG upload/check routes are explicitly flagged in the matrix; their local availability is conditional and missing handlers must fail loudly.

**End-to-end write / read-back verification is mandatory** before declaring an integration complete. A `200` from a write is not evidence of persistence. Using authorized test data, perform the write, then read the value back through the corresponding admin or guest read path and assert it persisted; also assert that an unsupported environment combination returns an explicit error. See `docs/api/README.md#end-to-end-write--read-back-verification` for the Wordsmith pilot procedure (group/subgroup metadata, database-driven character limits, tenant/property override persistence, local/production parity).

**Metadata-driven integrations require a traced end-to-end proof.** When groups, subgroups, content slots, layouts or reusable component props come from catalog metadata instead of hardcoded keys:

- Trace the full path **database → API → adapter → component → write → database → reload** against a migrated database and the real Worker handlers; keep `copyKey`/ids as persistence identities and never parse them to decide grouping, ordering or layout.
- Demonstrate both empty and populated override states, inheritance/clearing, server-enforced limits and selector persistence, plus at least one changed or newly added subgroup/slot that renders and writes without code changes.
- Verify **local/production parity** for the catalog schema, rows and views before declaring the task complete; repair drift forward-only and never rewrite an applied migration.
- Keep the reusable presentation component domain-agnostic: it receives metadata-derived props and callbacks, not Wordsmith/copy-key rules.
- Track this evidence in tests (for Wordsmith: `tests/appCopyMapper.test.ts`, `tests/wordsmithCatalogIntegration.test.ts`, `tests/adminWordsmithRoute.test.ts`, `tests/appCopy.test.ts`) and in a parity check such as `node scripts/verify-wordsmith-catalog-parity.mjs` (full schema contract, catalog rows and Worker API projection). A unit test of one layer is not sufficient evidence for a metadata-driven integration.

For cross-stack work, define or verify shared TypeScript interfaces in `src/shared/` / `src/types/` and SQL migrations in `migrations/` before implementing UI, Worker or analytics layers. SQL migrations remain authoritative; the approved Drizzle/Zod/Hono+Chanfana/Orval toolchain is introduced incrementally, never as an automatic unrestricted table exposure or wholesale rewrite.

