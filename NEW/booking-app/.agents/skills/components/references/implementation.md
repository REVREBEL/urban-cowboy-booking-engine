# Implementation and accessibility

- Prefer native elements for actions, links, and form inputs. Preserve browser behavior, including form submission, cancellation, and disabled semantics. Name icon-only controls and associate descriptions and errors with their inputs. Support keyboard and pointer interactions without depending on hover.
- Reuse the app's accessible primitive for complex interactions where possible. Match its keyboard model and focus movement to the pattern. Verify default focus, escape behavior, focus restoration, scroll behavior, and disabled items as applicable. Apply live announcements to meaningful status changes and respect reduced-motion preferences.
- Set clear ownership for controlled state and callbacks. Keep initial defaults distinct from actively controlled values. Define reset, pending, and display behavior and preserve caller callback ordering. Keep ephemeral state close to the component and use feature-owned state when multiple steps coordinate.
- Use typed slots or children for meaningful composition. Keep event handlers, ref wiring, styling attributes, and accessibility props intact when composing primitives or forwarding to another element. Use the repo's existing polymorphic or as-child contract when changing element semantics.
- Use semantic CSS variables or the project's token utilities and layer caller overrides in the established order. Expose documented data attributes when CSS or tooling needs actual component state. Check responsive sizing and overflow at the component's real container widths.
- Preserve existing import paths, DOM semantics, defaults, and public behavior during refactors. Verify SSR-safe IDs and initial markup where components render on the server.

Use the pattern-specific keyboard and semantic guidance in the [ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/patterns/), then verify the rendered component in the browser.
