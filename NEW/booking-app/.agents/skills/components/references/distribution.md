# Distribution

- Identify the actual consumer route: source import, workspace package, package registry, or design-tool integration. Reuse the package's entry points and manifest conventions. Expose only intended components, types, styles, and stable composition points.
- Verify built artifacts and types against a real consumer entry point when possible. Check required peer dependencies, assets and CSS inclusion, any applicable module formats, and server/client boundaries. For generated manifests or registries, use the established generator and check the resulting consumer import.
- For migrations, find usages and compare variants, defaults, event payloads and order, refs, CSS hooks, and accessible behavior. Map legacy props to the new surface and preserve existing behavior until migration is explicitly in scope. Retain a compatibility path when callers still depend on it.
- For Webflow or another host integration, follow its adapter conventions and verify host-facing properties and rendered behavior in the actual host where available. Account for differences in style isolation and provider availability.
