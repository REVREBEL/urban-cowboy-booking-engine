# Component dependency audit

Use this guide for inventorying component dependencies, shared primitives, version divergence, migration impact, and dependency manifest review. It is a newly authored workflow, not a recovered upstream guide.

## Audit workflow

1. Identify the audit scope: applications, packages, component directories, entry points, frameworks, and the baseline or proposed migration. Record the repository revision and available evidence.
2. Inventory dependencies from package manifests, lockfiles, imports, re-exports, aliases, registry metadata, and build manifests where available. Resolve aliases and workspace packages using the actual project configuration. Include peer dependencies and distinguish runtime from development dependencies.
3. Map component consumers to shared primitives, tokens, providers, and external packages. Distinguish direct dependencies from transitive ones; preserve unknown relationships rather than guessing. Follow re-exports and wrapper components to identify the actual implementation. Note dynamic imports and other discovery limitations.
4. Compare versions using resolved lockfile versions where possible. Flag multiple versions, unsatisfied peer ranges, incompatible APIs, duplicate primitives, circular dependencies, and obsolete imports. Multiple versions are evidence of divergence, not automatically a conflict; verify compatibility and impact.
5. For a migration, identify affected consumers, shared dependencies, public exports, accessibility behavior, styling contracts, and required tests. Prioritize by verified impact and confidence. Consult [architecture](../component-architecture/GUIDE.md) and [distribution](../../references/distribution.md) for related guidance.
6. Report findings with evidence paths, dependency identity, version, classification, consumer, impact, priority, and recommended remediation. Separate confirmed findings from hypotheses. Do not modify dependencies during a read-only audit. For authorized changes, verify build, types, tests, and representative component behavior.

## Bundled SPFx manifest examples

- [react-news.json](react-news.json) (also supplied under the identical filename alias `SP-News-Webpart.json`, deduplicated).
- [React-News-Webpart.json](React-News-Webpart.json).
- [SharePoint-News-Webpart.json](SharePoint-News-Webpart.json).

These historical examples describe SharePoint Framework bundles; they are not a current package compatibility baseline or a generic npm lockfile.

Parse each document's `bundles` object, then each bundle's `dependencies` array. Record `componentId`, `componentName`, `componentVersion`, and `isDirectDependency`. Preserve the source filename and bundle key. Group by component ID and compare names and versions across bundles; separately flag same-name/different-ID cases for investigation. Treat `isDirectDependency: false` as indirect within the manifest's scope, not as proof of a specific parent dependency. The flat list does not establish full dependency paths. Report absent fields or contradictory records and retain source evidence. Compare with current project manifests before making any migration recommendation.

## Deliverable

Provide scope and evidence, a dependency inventory, shared primitive/consumer relationships, version and compatibility findings, migration impact, prioritized remediation, and verification status. Explicitly distinguish missing evidence from confirmed absence.
