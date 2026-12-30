# Architecture and source examples

## Choose a composition model

| Need | Pattern |
| --- | --- |
| A few named visual or semantic options | Typed variants with stable defaults. Reuse CVA when the library already uses it |
| Coordinated parts such as tabs or a dialog | Compound components with narrowly scoped shared state and explicit part contracts |
| Reusable interaction with different markup | Existing accessible headless primitive or a focused hook with documented ownership |
| A specific region callers need to customize | Named slot or typed render prop when the customization depends on internal state |
| The same behavior on an alternate semantic element | Existing polymorphic or as-child API with verified refs, event composition, and valid attributes |
| Layout that changes with available space | CSS media or container queries using the project's layout tokens |

Keep shared style variants separate from semantic state. Use documented state or slot attributes when CSS needs them and preserve their contract. For an as-child trigger, verify the child accepts forwarded props and a ref, and verify that prevented events and disabled behavior survive composition.

## Adapt to the actual design system

- Reuse core layout and typography primitives such as Box, Stack, Text, and Card when the host library already exposes them. Use its spacing, color, and typography scale for screen, form, and list compositions. Confirm event and input prop names in the local library before using APIs such as `onPress` or `onChangeText`.
- In a StyleSeed project, inspect its conventions, theme CSS, and current primitive before modeling the new component. Preserve its named exports, `data-slot` identifiers, supported class merge helper, and semantic token classes. Reuse its variant and typography conventions only where the project defines them. The archive's StyleSeed guidance and bundled TSX examples use different helper paths.
- Record each candidate primitive's package, peer dependencies, local helpers, global CSS or tokens, provider requirements, and rendering environment. Confirm a copied API works with the host's pinned versions, then verify actual consumers before replacing an established primitive.

## Bundled source examples

The original TSX references are in [examples/ui](../examples/ui). Use them for targeted inspection after reviewing the host component and dependencies.

| Category | Start with |
| --- | --- |
| Variants and slots | [Button](../examples/ui/button.tsx), [Badge](../examples/ui/badge.tsx), [Toggle group](../examples/ui/toggle-group.tsx) |
| Forms and inputs | [Form](../examples/ui/form.tsx), [Select](../examples/ui/select.tsx), [Calendar](../examples/ui/calendar.tsx) |
| Overlays and feedback | [Dialog](../examples/ui/dialog.tsx), [Drawer](../examples/ui/drawer.tsx), [Toaster](../examples/ui/toaster.tsx), [Sonner](../examples/ui/sonner.tsx) |
| Layout and navigation | [Card](../examples/ui/card.tsx), [Tabs](../examples/ui/tabs.tsx), [Carousel](../examples/ui/carousel.tsx), [Resizable](../examples/ui/resizable.tsx) |

The archive supplies example source files. It assumes local dependencies such as `@/lib/utils` and `@/hooks/use-toast`, theme classes, and packages including Radix UI, CVA, Lucide, React Hook Form, and specialized controls. Match those dependencies to the project before adapting examples. Check keyboard paths, naming, focus, refs, form semantics, and responsive behavior after adaptation.
