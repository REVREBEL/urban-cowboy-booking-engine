# Storybook and quality checks

1. Use the existing Storybook version and repository conventions for story metadata, args, controls, provider decorators, and module imports. Supply real context wrappers when needed. Use deterministic fixture data and predictable async behavior.
2. Add or update stories for the public defaults, meaningful variants and states, and one realistic composition when it proves integration. Show controlled usage when it is part of the public API. Keep story args aligned with supported props. Include a constrained viewport or container for layout-sensitive components.
3. Use interaction tests where behavior needs verification. Drive actions through accessible roles and names and assert the visible result, callback, keyboard operation, or focus recovery. Include failure or pending cases where async behavior is consequential. Reuse existing automation and visual comparison tooling.
4. Review real rendering across relevant widths and themes. Check focus visibility, long content, icon alignment, contrast, clipping, overflow, and layout changes. Automated accessibility checks can supplement manual keyboard and screen-reader checks.
5. Run existing typecheck, lint, tests, and Storybook build as applicable. Verify the component in the product when app-level providers, routing, form submission, CSS, or responsive containers can change the outcome. Keep screenshots or source design links available when visual fidelity needs review.

See the installed version's [Storybook documentation](https://storybook.js.org/docs) for story and test APIs.
