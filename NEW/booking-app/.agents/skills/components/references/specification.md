# Specification and design

Start from the smallest reusable unit with a clear purpose. Keep page or flow orchestration with its feature unless other consumers need the same behavior.

| Spec item | Record |
| --- | --- |
| Purpose | User action or information, placement, existing component to reuse |
| Anatomy | Required and optional parts, slots, ordering, and text or icon constraints |
| API | Prop or slot, type, default, ownership, and effect on behavior |
| Variants | Differences in meaning, density, or layout and supported combinations |
| State | Trigger, visible result, available actions, and focus or announcement behavior |
| Layout | Intrinsic sizing, wrapping, truncation, overflow, and responsiveness |
| Tokens | Semantic roles for surface, text, borders, interaction, motion, and typography |
| Compatibility | Existing imports, defaults, emitted events, styles, and migration implications |

Specify only applicable states, such as hover, focus-visible, selected, expanded, pending, disabled, empty, or error. Test high-risk intersections like disabled plus selected, long labels at a narrow width, or pending with validation feedback. Use minimum examples that demonstrate their different behaviors.

For a Figma handoff, inspect the specified nodes, variant axes, variables, layout rules, and interactions. Map each material difference to a prop, slot, token, or responsive rule. Read design and code together to identify missing focus, error, or overflow behavior. Record consequential design assumptions. Use the design system's existing font, color, spacing, and motion tokens. Add a token only when the semantic role needs one.
