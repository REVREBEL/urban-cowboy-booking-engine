import type { AccordionProps } from "../components/presentation/Accordion";
import type { CalloutProps } from "../components/presentation/Callout";
import type { CardGridProps } from "../components/presentation/CardGrid";
import type { StepsProps } from "../components/presentation/Steps";
import type { TabsProps } from "../components/presentation/Tabs";
import type {
  ButtonProps,
  IconButtonProps,
} from "../components/primitives/actions";
import type { DataTableProps } from "../components/primitives/data-table";
import type { NormalFormFieldProps } from "../components/primitives/FormFields";
import type { InputProps } from "../components/primitives/forms";
import type { SurfaceProps } from "../components/primitives/layout";
import type { OverlayProps } from "../components/primitives/overlays";
import type { SegmentedControlProps } from "../components/primitives/segments";
import type { BadgeProps } from "../components/primitives/status";
import type { BookingButtonProps } from "../components/urban-cowboy/button";
import type {
  ComponentCategory,
  ComponentInventory,
  ComponentMetadata,
  SelectOption,
} from "./component-registry.types";

export const BUTTON_VARIANTS = [
  "primary",
  "secondary",
  "outline",
  "ghost",
  "emphasis",
  "destructive",
  "link",
  "ember",
  "amber",
] as const satisfies readonly NonNullable<ButtonProps["variant"]>[];
export const BUTTON_SIZES = [
  "sm",
  "md",
  "lg",
] as const satisfies readonly NonNullable<ButtonProps["size"]>[];
export const BADGE_VARIANTS = [
  "default",
  "success",
  "warn",
  "danger",
  "info",
  "warning",
  "error",
  "pending",
  "active",
  "inactive",
  "draft",
  "published",
  "archived",
  "processing",
  "disabled",
] as const satisfies readonly NonNullable<BadgeProps["variant"]>[];
export const SURFACE_VARIANTS = [
  "light",
  "subtle",
  "dark",
  "grid",
] as const satisfies readonly NonNullable<SurfaceProps["variant"]>[];
export const RADIUS_OPTIONS = [
  "none",
  "xs",
  "sm",
  "md",
  "lg",
  "pill",
  "full",
] as const satisfies readonly NonNullable<SurfaceProps["radius"]>[];
export const STATUS_VARIANTS = [
  "info",
  "success",
  "warning",
  "error",
] as const satisfies readonly NonNullable<CalloutProps["variant"]>[];
export const DENSITY_OPTIONS = [
  "compact",
  "standard",
  "spacious",
] as const satisfies readonly NonNullable<DataTableProps<RoomRow>["density"]>[];
export const BOOKING_VARIANTS = [
  "filled",
  "outline",
  "transparent",
] as const satisfies readonly NonNullable<BookingButtonProps["variant"]>[];
export const BOOKING_TONES = [
  "lake-forest",
  "copper",
  "oxblood",
  "oxidized-teal",
  "paper",
] as const satisfies readonly NonNullable<BookingButtonProps["tone"]>[];
export const BOOKING_SIZES = [
  "small",
  "default",
  "large",
] as const satisfies readonly NonNullable<BookingButtonProps["size"]>[];

export const COMPONENT_INVENTORIES = [
  {
    id: "fumadocs-global",
    label: "Fumadocs Global Components",
    description:
      "Documentation shell, navigation, search and styling-independent presentation primitives.",
    href: "/docs/inventories/fumadocs-global",
  },
  {
    id: "admin-portal",
    label: "Admin Portal Components",
    description:
      "Administrative UI: actions, forms, tables, overlays, status and operational workflows.",
    href: "/docs/inventories/admin-portal",
  },
  {
    id: "urban-cowboy",
    label: "Urban Cowboy Components",
    description: "Guest-facing booking components from the application.",
    href: "/docs/inventories/urban-cowboy",
  },
] as const satisfies readonly {
  id: ComponentInventory;
  label: string;
  description: string;
  href: string;
}[];

export type RoomRow = { room: string; type: string; ready: string };

const labeled = <T extends string | number>(
  values: readonly T[],
  labels?: Record<string, string>,
): readonly SelectOption<T>[] =>
  values.map((value) => ({
    value,
    label: labels?.[String(value)] ?? String(value),
  }));

export const buttonMetadata: ComponentMetadata<ButtonProps> = {
  id: "button",
  inventory: "admin-portal",
  name: "Button",
  category: "Actions",
  description:
    "Primary, secondary, emphasis and text actions with loading and disabled states.",
  sourcePath: "components/primitives/actions.tsx",
  exportName: "Button",
  propsType: "ButtonProps",
  propSchema: [
    {
      name: "variant",
      type: '"primary" | "secondary" | "outline" | "ghost" | "emphasis" | "destructive" | "link" | "ember" | "amber"',
      control: { kind: "select", options: labeled(BUTTON_VARIANTS) },
      default: "primary",
      description: "Visual treatment of the action.",
    },
    {
      name: "size",
      type: '"sm" | "md" | "lg"',
      control: { kind: "select", options: labeled(BUTTON_SIZES) },
      default: "md",
    },
    {
      name: "loading",
      type: "boolean",
      control: { kind: "toggle" },
      default: false,
    },
    {
      name: "disabled",
      type: "boolean",
      control: { kind: "toggle" },
      default: false,
    },
    {
      name: "children",
      type: "ReactNode",
      control: { kind: "text", placeholder: "Action label" },
      description: "Visible action label.",
    },
  ],
  facets: {
    variants: BUTTON_VARIANTS,
    sizes: BUTTON_SIZES,
    modes: ["loading"],
    states: ["disabled", "focus", "hover"],
  },
  defaults: {
    variant: "primary",
    size: "md",
    loading: false,
    children: "Save changes",
  },
  demo: {
    componentId: "button",
    initialProps: {
      variant: "primary",
      size: "md",
      loading: false,
      disabled: false,
      children: "Save changes",
    },
    examples: [
      {
        id: "primary",
        label: "Primary action",
        props: { variant: "primary", children: "Save changes" },
      },
      {
        id: "emphasis",
        label: "Emphasis action",
        props: { variant: "emphasis", children: "Publish changes" },
      },
      {
        id: "loading",
        label: "Loading state",
        props: { loading: true, children: "Saving…" },
      },
    ],
    preview: { scope: "ap", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/button",
    a11yNotes:
      "Use a visible text label or an accessible name on icon-only actions; loading sets aria-busy.",
    related: ["icon-button"],
  },
  tokens: [
    "--ap-action-primary",
    "--ap-action-primary-text",
    "--ap-action-emphasis",
    "--ap-action-emphasis-text",
    "--ap-radius-md",
  ],
  styleScope: "ap",
  status: "ready for visual review",
};

export const iconButtonMetadata: ComponentMetadata<IconButtonProps> = {
  id: "icon-button",
  inventory: "admin-portal",
  name: "Icon Button",
  category: "Actions",
  description: "Square or circular icon-only action with an accessible name.",
  sourcePath: "components/primitives/actions.tsx",
  exportName: "IconButton",
  propsType: "IconButtonProps",
  propSchema: [
    {
      name: "aria-label",
      type: "string",
      required: true,
      control: { kind: "text" },
      description: "Accessible name for the icon-only action.",
    },
    {
      name: "shape",
      type: '"square" | "circle"',
      control: {
        kind: "select",
        options: labeled(["square", "circle"] as const),
      },
      default: "square",
    },
    {
      name: "size",
      type: '"sm" | "md" | "lg"',
      control: { kind: "select", options: labeled(BUTTON_SIZES) },
      default: "md",
    },
    { name: "children", type: "ReactNode", control: { kind: "text" } },
  ],
  facets: {
    variants: ["square", "circle"],
    sizes: BUTTON_SIZES,
    modes: [],
    states: ["focus", "hover", "disabled"],
  },
  defaults: { "aria-label": "Add", shape: "square", size: "md", children: "+" },
  demo: {
    componentId: "icon-button",
    initialProps: {
      "aria-label": "Add",
      shape: "square",
      size: "md",
      children: "+",
    },
    examples: [
      {
        id: "square",
        label: "Square",
        props: { shape: "square", children: "+" },
      },
      {
        id: "circle",
        label: "Circle",
        props: { shape: "circle", children: "+" },
      },
    ],
    preview: { scope: "ap", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/button",
    a11yNotes: "aria-label is required; the icon itself is decorative.",
    related: ["button"],
  },
  tokens: ["--ap-action-primary", "--ap-radius-md", "--ap-radius-full"],
  styleScope: "ap",
  status: "ready for visual review",
};

export const inputMetadata: ComponentMetadata<InputProps> = {
  id: "input",
  inventory: "admin-portal",
  name: "Input Controls",
  category: "Forms",
  description:
    "Text input, textarea, select, checkbox, radio and switch built on one visual foundation.",
  sourcePath: "components/primitives/forms.tsx",
  exportName: "Input",
  propsType: "InputProps",
  propSchema: [
    {
      name: "placeholder",
      type: "string",
      control: { kind: "text", placeholder: "Placeholder" },
    },
    {
      name: "aria-label",
      type: "string",
      required: true,
      control: { kind: "text" },
      default: "Playground input",
      description: "Accessible name for the control.",
    },
    {
      name: "prefix",
      type: "ReactNode",
      control: { kind: "text", placeholder: "Optional prefix" },
      default: "",
    },
    {
      name: "suffix",
      type: "ReactNode",
      control: { kind: "text", placeholder: "Optional suffix" },
      default: "",
    },
    {
      name: "disabled",
      type: "boolean",
      control: { kind: "toggle" },
      default: false,
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: ["text", "prefix", "suffix"],
    states: ["focus", "disabled", "readonly", "validation"],
  },
  defaults: {
    placeholder: "Search records",
    "aria-label": "Playground input",
    prefix: "",
    suffix: "",
    disabled: false,
  },
  demo: {
    componentId: "input",
    initialProps: {
      placeholder: "Search records",
      "aria-label": "Playground input",
      prefix: "",
      suffix: "",
      disabled: false,
    },
    examples: [
      {
        id: "default",
        label: "Default input",
        props: { placeholder: "Search records", disabled: false },
      },
      {
        id: "disabled",
        label: "Disabled input",
        props: { placeholder: "Unavailable", disabled: true },
      },
    ],
    preview: { scope: "ap", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/inputs",
    a11yNotes:
      "Associate a label or aria-label; helper and validation text must be linked with aria-describedby.",
    related: ["form-field"],
  },
  tokens: [
    "--ap-bg-surface",
    "--ap-border-subtle",
    "--ap-text-primary",
    "--ap-text-muted",
    "--ap-focus",
  ],
  styleScope: "ap",
  status: "ready for visual review",
};

export const formFieldMetadata: ComponentMetadata<NormalFormFieldProps> = {
  id: "form-field",
  inventory: "admin-portal",
  name: "Form Field",
  category: "Forms",
  description:
    "Label, control, helper text and validation message composed with explicit association.",
  sourcePath: "components/primitives/FormFields.tsx",
  exportName: "NormalFormField",
  propsType: "NormalFormFieldProps",
  propSchema: [
    {
      name: "id",
      type: "string",
      required: true,
      control: { kind: "text" },
    },
    {
      name: "label",
      type: "ReactNode",
      required: true,
      control: { kind: "text" },
    },
    { name: "placeholder", type: "string", control: { kind: "text" } },
    { name: "helperText", type: "ReactNode", control: { kind: "text" } },
    { name: "error", type: "ReactNode", control: { kind: "text" } },
    {
      name: "required",
      type: "boolean",
      control: { kind: "toggle" },
      default: false,
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: ["normal", "dropdown", "terms"],
    states: ["helper", "error", "required"],
  },
  defaults: {
    id: "registry-form-field",
    label: "Email address",
    placeholder: "you@example.com",
  },
  demo: {
    componentId: "form-field",
    initialProps: {
      id: "registry-form-field",
      label: "Email address",
      placeholder: "you@example.com",
    },
    examples: [
      {
        id: "helper",
        label: "Field with helper text",
        props: { helperText: "Used only for booking updates." },
      },
      {
        id: "error",
        label: "Field with validation error",
        props: { error: "Enter a valid email address." },
      },
    ],
    preview: { scope: "ap", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/primitives/inputs",
    a11yNotes:
      "Label, helper and error are associated by id; error text uses role=alert and aria-invalid.",
    related: ["input"],
  },
  tokens: ["--ap-text-primary", "--ap-text-muted", "--ap-status-danger-text"],
  styleScope: "ap",
  status: "ready for visual review",
};

export const segmentedControlMetadata: ComponentMetadata<
  SegmentedControlProps<"grid" | "list">
> = {
  id: "segmented-control",
  inventory: "admin-portal",
  name: "Segmented Control",
  category: "Forms",
  description: "Mutually exclusive option selector with a radiogroup semantic.",
  sourcePath: "components/primitives/segments.tsx",
  exportName: "SegmentedControl",
  propsType: "SegmentedControlProps",
  propSchema: [
    {
      name: "size",
      type: '"sm" | "md" | "lg"',
      control: { kind: "select", options: labeled(BUTTON_SIZES) },
      default: "md",
    },
    {
      name: "value",
      type: '"grid" | "list"',
      control: {
        kind: "select",
        options: labeled(["grid", "list"] as const),
      },
      default: "list",
    },
    {
      name: "ariaLabel",
      type: "string",
      required: true,
      control: { kind: "text" },
    },
    {
      name: "options",
      type: "readonly SegmentOption[]",
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "onChange",
      type: "(value: T) => void",
      required: true,
      description: "Injected by the registry at runtime.",
      control: { kind: "slot", source: "runtime" },
    },
  ],
  facets: {
    variants: ["default"],
    sizes: BUTTON_SIZES,
    modes: [],
    states: ["selected", "focus", "disabled"],
  },
  defaults: { size: "md", value: "list", ariaLabel: "View mode" },
  demo: {
    componentId: "segmented-control",
    initialProps: {
      size: "md",
      value: "list",
      ariaLabel: "View mode",
      options: [
        { value: "grid", label: "Grid" },
        { value: "list", label: "List" },
      ],
    },
    examples: [
      {
        id: "grid",
        label: "Grid selected",
        props: {
          value: "grid",
          options: [
            { value: "grid", label: "Grid" },
            { value: "list", label: "List" },
          ],
        },
      },
      {
        id: "list",
        label: "List selected",
        props: {
          value: "list",
          options: [
            { value: "grid", label: "Grid" },
            { value: "list", label: "List" },
          ],
        },
      },
    ],
    preview: { scope: "ap", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/segmented-control",
    a11yNotes:
      "Uses a fieldset/legend and native radios; ariaLabel names the group.",
    related: [],
  },
  tokens: ["--ap-bg-surface", "--ap-border-subtle", "--ap-text-primary"],
  styleScope: "ap",
  status: "ready for visual review",
};

export const cardMetadata: ComponentMetadata<SurfaceProps> = {
  id: "card",
  inventory: "admin-portal",
  name: "Card",
  category: "Layout",
  description:
    "Structured surface with composable regions and an interactive variant.",
  sourcePath: "components/primitives/layout.tsx",
  exportName: "Card",
  propsType: "SurfaceProps",
  propSchema: [
    {
      name: "variant",
      type: '"light" | "subtle" | "dark" | "grid"',
      control: { kind: "select", options: labeled(SURFACE_VARIANTS) },
      default: "light",
    },
    {
      name: "radius",
      type: '"none" | "xs" | "sm" | "md" | "lg" | "pill" | "full"',
      control: { kind: "select", options: labeled(RADIUS_OPTIONS) },
      default: "lg",
    },
    {
      name: "bordered",
      type: "boolean",
      control: { kind: "toggle" },
      default: true,
    },
    { name: "children", type: "ReactNode", control: { kind: "text" } },
  ],
  facets: {
    variants: SURFACE_VARIANTS,
    sizes: ["md"],
    modes: ["static", "interactive"],
    states: ["bordered", "focus"],
  },
  defaults: {
    variant: "light",
    radius: "lg",
    bordered: true,
    children: "Manage photography, ordering and visibility for this room type.",
  },
  demo: {
    componentId: "card",
    initialProps: {
      variant: "light",
      radius: "lg",
      bordered: true,
      children:
        "Manage photography, ordering and visibility for this room type.",
    },
    examples: [
      {
        id: "light",
        label: "Light surface",
        props: { variant: "light", children: "Light surface" },
      },
      {
        id: "grid",
        label: "Grid surface",
        props: { variant: "grid", children: "Grid surface" },
      },
    ],
    preview: { scope: "ap", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/card",
    a11yNotes:
      "A card is a grouping container; give interactive cards an accessible name and keyboard behavior.",
    related: ["data-table"],
  },
  tokens: [
    "--ap-bg-surface",
    "--ap-bg-surface-subtle",
    "--ap-border-subtle",
    "--ap-radius-lg",
  ],
  styleScope: "ap",
  status: "ready for visual review",
};

export const dataTableMetadata: ComponentMetadata<DataTableProps<RoomRow>> = {
  id: "data-table",
  inventory: "admin-portal",
  name: "Data Table",
  category: "Data Display",
  description:
    "Readable tabular data with aligned columns, captions and density modes.",
  sourcePath: "components/primitives/data-table.tsx",
  exportName: "DataTable",
  propsType: "DataTableProps",
  propSchema: [
    {
      name: "density",
      type: '"compact" | "standard" | "spacious"',
      control: { kind: "select", options: labeled(DENSITY_OPTIONS) },
      default: "standard",
    },
    { name: "caption", type: "string", control: { kind: "text" } },
    {
      name: "emptyMessage",
      type: "string",
      control: { kind: "text" },
      default: "No records to display.",
    },
    {
      name: "columns",
      type: "readonly DataTableColumn[]",
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "rows",
      type: "readonly T[]",
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "getKey",
      type: "(row: T, index: number) => string",
      required: true,
      description: "Injected by the registry at runtime.",
      control: { kind: "slot", source: "runtime" },
    },
  ],
  facets: {
    variants: ["default"],
    sizes: DENSITY_OPTIONS,
    modes: [],
    states: ["empty"],
  },
  defaults: { density: "standard", caption: "Room readiness" },
  demo: {
    componentId: "data-table",
    initialProps: {
      density: "standard",
      caption: "Room readiness",
      columns: [
        { key: "room", label: "Room" },
        { key: "type", label: "Type" },
        { key: "ready", label: "Ready", align: "end" },
      ],
      rows: [
        { room: "Cedar", type: "Suite", ready: "Yes" },
        { room: "Aspen", type: "King", ready: "No" },
      ],
    },
    examples: [
      {
        id: "populated",
        label: "Room readiness",
        props: {
          columns: [
            { key: "room", label: "Room" },
            { key: "type", label: "Type" },
            { key: "ready", label: "Ready", align: "end" },
          ],
          rows: [
            { room: "Cedar", type: "Suite", ready: "Yes" },
            { room: "Aspen", type: "King", ready: "No" },
          ],
        },
      },
      {
        id: "empty",
        label: "Empty state",
        props: {
          columns: [{ key: "room", label: "Room" }],
          rows: [],
          emptyMessage: "No rooms match this filter.",
        },
      },
    ],
    preview: { scope: "ap", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/primitives/data-table",
    a11yNotes:
      "A visually hidden caption names the table; header cells use scope=col.",
    related: ["badge", "card"],
  },
  tokens: ["--ap-border-subtle", "--ap-text-primary", "--ap-bg-surface-subtle"],
  styleScope: "ap",
  status: "ready for visual review",
};

export const badgeMetadata: ComponentMetadata<BadgeProps> = {
  id: "badge",
  inventory: "admin-portal",
  name: "Badge",
  category: "Feedback",
  description:
    "Status and classification label using the semantic status palette.",
  sourcePath: "components/primitives/status.tsx",
  exportName: "Badge",
  propsType: "BadgeProps",
  propSchema: [
    {
      name: "variant",
      type: "BadgeVariant",
      control: { kind: "select", options: labeled(BADGE_VARIANTS) },
      default: "default",
      description: "warn and danger are aliases of warning and error.",
    },
    { name: "children", type: "ReactNode", control: { kind: "text" } },
  ],
  facets: {
    variants: BADGE_VARIANTS,
    sizes: ["md"],
    modes: ["status", "classification"],
    states: ["aliased"],
  },
  defaults: { variant: "success", children: "Published" },
  demo: {
    componentId: "badge",
    initialProps: { variant: "success", children: "Published" },
    examples: [
      {
        id: "success",
        label: "Published",
        props: { variant: "success", children: "Published" },
      },
      {
        id: "warning",
        label: "Pending",
        props: { variant: "warning", children: "Pending" },
      },
      {
        id: "error",
        label: "Failed",
        props: { variant: "error", children: "Failed" },
      },
    ],
    preview: { scope: "ap", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/status",
    a11yNotes: "Pair status color with text; never rely on color alone.",
    related: ["data-table"],
  },
  tokens: [
    "--ap-status-success-bg",
    "--ap-status-success-text",
    "--ap-status-warning-bg",
    "--ap-status-error-text",
  ],
  styleScope: "ap",
  status: "ready for visual review",
};

export const modalMetadata: ComponentMetadata<OverlayProps> = {
  id: "modal",
  inventory: "admin-portal",
  name: "Modal",
  category: "Feedback",
  description:
    "Focused dialog with title, description, body and optional footer actions.",
  sourcePath: "components/primitives/overlays.tsx",
  exportName: "Modal",
  propsType: "OverlayProps",
  propSchema: [
    {
      name: "open",
      type: "boolean",
      required: true,
      control: { kind: "toggle" },
      default: false,
    },
    {
      name: "title",
      type: "string",
      required: true,
      control: { kind: "text" },
    },
    { name: "description", type: "string", control: { kind: "text" } },
    {
      name: "children",
      type: "ReactNode",
      required: true,
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "footer",
      type: "ReactNode",
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "onClose",
      type: "() => void",
      required: true,
      description: "Injected by the registry at runtime.",
      control: { kind: "slot", source: "runtime" },
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: [],
    states: ["open", "closed"],
  },
  defaults: {
    open: false,
    title: "Publish changes",
    description: "Review the change before publishing.",
    children: "This preview uses the canonical Modal implementation.",
  },
  demo: {
    componentId: "modal",
    initialProps: {
      open: false,
      title: "Publish changes",
      description: "Review the change before publishing.",
      children: "This preview uses the canonical Modal implementation.",
    },
    examples: [
      {
        id: "publish",
        label: "Open dialog",
        props: { open: true, title: "Publish changes" },
        preview: { render: false },
      },
      {
        id: "closed",
        label: "Closed dialog",
        props: { open: false, title: "Publish changes" },
        preview: { render: false },
      },
    ],
    preview: { scope: "ap", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/primitives/overlays",
    a11yNotes:
      "Dialog uses role=dialog and aria-modal; title labels it and description is linked with aria-describedby.",
    related: ["drawer"],
  },
  tokens: ["--ap-bg-surface", "--ap-border-subtle", "--ap-overlay-backdrop"],
  styleScope: "ap",
  status: "ready for visual review",
};

export const calloutMetadata: ComponentMetadata<CalloutProps> = {
  id: "callout",
  inventory: "fumadocs-global",
  name: "Callout",
  category: "Presentation",
  description:
    "Labelled informational callout with four semantic variants and an icon.",
  sourcePath: "components/presentation/Callout.tsx",
  exportName: "Callout",
  propsType: "CalloutProps",
  propSchema: [
    {
      name: "variant",
      type: "CalloutVariant",
      control: { kind: "select", options: labeled(STATUS_VARIANTS) },
      default: "info",
    },
    {
      name: "title",
      type: "string",
      required: true,
      control: { kind: "text" },
    },
    { name: "icon", type: "string", control: { kind: "text" } },
    { name: "children", type: "ReactNode", control: { kind: "text" } },
  ],
  facets: {
    variants: STATUS_VARIANTS,
    sizes: ["md"],
    modes: [],
    states: [],
  },
  defaults: {
    variant: "info",
    title: "Release checklist",
    children: "Confirm availability before publishing the change.",
  },
  demo: {
    componentId: "callout",
    initialProps: {
      variant: "info",
      title: "Release checklist",
      children: "Confirm availability before publishing the change.",
    },
    examples: STATUS_VARIANTS.map((variant) => ({
      id: variant,
      label: `${variant} callout`,
      props: { variant, title: variant, children: `${variant} message.` },
    })),
    preview: { scope: "independent", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/presentation/callout",
    a11yNotes: "The labelled aside uses aria-label; icons are aria-hidden.",
    related: ["tabs", "card-grid"],
  },
  tokens: [
    "--fd-shell-border",
    "--fd-shell-surface-subtle",
    "--fd-shell-text",
    "--fd-p-status",
  ],
  styleScope: "independent",
  status: "ready for visual review",
};

export const tabsMetadata: ComponentMetadata<TabsProps> = {
  id: "tabs",
  inventory: "fumadocs-global",
  name: "Tabs",
  category: "Presentation",
  description:
    "Keyboard-operable tab set with roving focus and independent panels.",
  sourcePath: "components/presentation/Tabs.tsx",
  exportName: "Tabs",
  propsType: "TabsProps",
  propSchema: [
    {
      name: "label",
      type: "string",
      control: { kind: "text", placeholder: "Content tabs" },
      default: "Content tabs",
    },
    {
      name: "items",
      type: "readonly TabItem[]",
      required: true,
      control: { kind: "slot", source: "runtime" },
    },
    { name: "defaultValue", type: "string", control: { kind: "text" } },
    {
      name: "value",
      type: "string",
      description: "Controlled selection; supplied by the host when used.",
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "onValueChange",
      type: "(value: string) => void",
      description:
        "Controlled change callback; supplied by the host when used.",
      control: { kind: "slot", source: "runtime" },
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: ["controlled", "uncontrolled"],
    states: ["selected", "focus"],
  },
  defaults: { label: "Documentation sections" },
  demo: {
    componentId: "tabs",
    initialProps: {
      label: "Documentation sections",
      items: [
        {
          value: "overview",
          label: "Overview",
          content: "Overview content for this section.",
        },
        {
          value: "details",
          label: "Details",
          icon: "doc",
          content: "Detailed reference content.",
        },
      ],
    },
    examples: [
      {
        id: "two-tabs",
        label: "Two tabs",
        props: {
          items: [
            { value: "one", label: "One", content: "First panel." },
            { value: "two", label: "Two", content: "Second panel." },
          ],
        },
      },
    ],
    preview: { scope: "independent", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/presentation/tabs",
    a11yNotes:
      "Roving tabindex with Arrow/Home/End support; panels use role=tabpanel and aria-labelledby.",
    related: ["accordion"],
  },
  tokens: ["--fd-shell-border", "--fd-shell-text", "--fd-shell-muted"],
  styleScope: "independent",
  status: "ready for visual review",
};

export const stepsMetadata: ComponentMetadata<StepsProps> = {
  id: "steps",
  inventory: "fumadocs-global",
  name: "Steps",
  category: "Presentation",
  description: "Ordered procedure with numbered markers and a connecting rule.",
  sourcePath: "components/presentation/Steps.tsx",
  exportName: "Steps",
  propsType: "StepsProps",
  propSchema: [
    {
      name: "steps",
      type: "readonly StepData[]",
      required: true,
      control: {
        kind: "collection",
        itemLabel: "Step",
        min: 1,
        max: 6,
        fields: [
          {
            name: "title",
            label: "Title",
            control: { kind: "text" },
            default: "Step title",
          },
          {
            name: "content",
            label: "Content",
            control: { kind: "text" },
            default: "Step detail.",
          },
        ],
        children: {
          element: "Step",
          attributes: ["title"],
          content: "content",
        },
      },
      default: [
        { title: "Select dates", content: "Choose dates." },
        { title: "Review the total", content: "Confirm the rate." },
        { title: "Confirm", content: "Complete the booking." },
      ],
      description: "Each entry is rendered as an ordered Step child.",
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: [],
    states: [],
  },
  defaults: {},
  demo: {
    componentId: "steps",
    initialProps: {
      steps: [
        { title: "Select dates", content: "Choose dates." },
        { title: "Review the total", content: "Confirm the rate." },
        { title: "Confirm", content: "Complete the booking." },
      ],
    },
    examples: [
      {
        id: "three-steps",
        label: "Three steps",
        props: {
          steps: [
            { title: "Select", content: "Pick an option." },
            { title: "Review", content: "Check the details." },
            { title: "Confirm", content: "Finish the task." },
          ],
        },
      },
    ],
    preview: { scope: "independent", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/presentation/steps",
    a11yNotes:
      "Rendered as an ordered list so step count and order are announced.",
    related: ["callout"],
  },
  tokens: ["--fd-shell-border", "--fd-shell-text", "--fd-shell-muted"],
  styleScope: "independent",
  status: "ready for visual review",
};

export const accordionMetadata: ComponentMetadata<AccordionProps> = {
  id: "accordion",
  inventory: "fumadocs-global",
  name: "Accordion",
  category: "Presentation",
  description:
    "Disclosure list with single or multiple expansion and accessible panels.",
  sourcePath: "components/presentation/Accordion.tsx",
  exportName: "Accordion",
  propsType: "AccordionProps",
  propSchema: [
    {
      name: "multiple",
      type: "boolean",
      control: { kind: "toggle" },
      default: false,
      description: "Allow more than one panel open at a time.",
    },
    {
      name: "label",
      type: "string",
      control: { kind: "text" },
      default: "Accordion",
    },
    {
      name: "items",
      type: "readonly AccordionItem[]",
      required: true,
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "defaultOpen",
      type: "readonly string[]",
      control: { kind: "slot", source: "runtime" },
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: ["single", "multiple"],
    states: ["expanded", "collapsed", "disabled"],
  },
  defaults: { multiple: false, label: "Accordion" },
  demo: {
    componentId: "accordion",
    initialProps: {
      multiple: false,
      label: "Accordion",
      items: [
        {
          value: "availability",
          title: "Availability",
          content: "Rates update when dates change.",
        },
        {
          value: "included",
          title: "Included items",
          content: "Breakfast and parking are listed before payment.",
        },
      ],
    },
    examples: [
      {
        id: "single",
        label: "Single expansion",
        props: {
          multiple: false,
          items: [
            {
              value: "start",
              title: "Getting started",
              content: "Open the component docs to begin.",
            },
            {
              value: "advanced",
              title: "Advanced usage",
              content: "Override tokens in your deployment adapter.",
              disabled: true,
            },
          ],
        },
      },
      {
        id: "multiple",
        label: "Multiple expansion",
        props: {
          multiple: true,
          items: [
            {
              value: "start",
              title: "Getting started",
              content: "Open the component docs to begin.",
            },
            {
              value: "advanced",
              title: "Advanced usage",
              content: "Override tokens in your deployment adapter.",
            },
          ],
          defaultOpen: ["start"],
        },
      },
    ],
    preview: { scope: "independent", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/presentation/accordion",
    a11yNotes:
      "Triggers expose aria-expanded and aria-controls; panels are labelled by their trigger.",
    related: ["tabs"],
  },
  tokens: ["--fd-shell-border", "--fd-shell-text", "--fd-shell-muted"],
  styleScope: "independent",
  status: "ready for visual review",
};

export const cardGridMetadata: ComponentMetadata<CardGridProps> = {
  id: "card-grid",
  inventory: "fumadocs-global",
  name: "Card Grid",
  category: "Presentation",
  description:
    "Responsive grid of linked or static cards with optional icon and copy.",
  sourcePath: "components/presentation/CardGrid.tsx",
  exportName: "CardGrid",
  propsType: "CardGridProps",
  propSchema: [
    {
      name: "columns",
      type: "2 | 3",
      control: {
        kind: "select",
        options: labeled([2, 3] as const, {
          "2": "2 columns",
          "3": "3 columns",
        }),
      },
      default: 2,
    },
    {
      name: "cards",
      type: "readonly GridCardData[]",
      required: true,
      control: {
        kind: "collection",
        itemLabel: "Card",
        min: 1,
        max: 6,
        fields: [
          {
            name: "title",
            label: "Title",
            control: { kind: "text" },
            default: "Card title",
          },
          {
            name: "description",
            label: "Description",
            control: { kind: "text" },
            default: "Short description.",
          },
          {
            name: "icon",
            label: "Icon",
            control: { kind: "text" },
            default: "doc",
          },
          {
            name: "href",
            label: "Destination",
            control: { kind: "text", placeholder: "Optional path" },
            default: "",
          },
        ],
        children: {
          element: "GridCard",
          attributes: ["title", "description", "icon", "href"],
        },
      },
      default: [
        {
          title: "Foundations",
          description: "Colors, type and spacing.",
          icon: "palette",
          href: "/docs/design-system/foundations",
        },
        {
          title: "Primitives",
          description: "Reusable interface building blocks.",
          icon: "grid",
          href: "/docs/design-system/primitives/button",
        },
        {
          title: "Shell",
          description: "The global documentation shell.",
          icon: "layers",
          href: "/docs/design-system/fumadocs-shell",
        },
      ],
      description:
        "Each entry is rendered as a GridCard child; an empty destination makes the card static.",
    },
  ],
  facets: {
    variants: ["static", "linked"],
    sizes: ["2", "3"],
    modes: [],
    states: [],
  },
  defaults: { columns: 2 },
  demo: {
    componentId: "card-grid",
    initialProps: {
      columns: 2,
      cards: [
        {
          title: "Foundations",
          description: "Colors, type and spacing.",
          icon: "palette",
          href: "/docs/design-system/foundations",
        },
        {
          title: "Primitives",
          description: "Reusable interface building blocks.",
          icon: "grid",
          href: "/docs/design-system/primitives/button",
        },
        {
          title: "Shell",
          description: "The global documentation shell.",
          icon: "layers",
          href: "/docs/design-system/fumadocs-shell",
        },
      ],
    },
    examples: [
      {
        id: "static-and-linked",
        label: "Static and linked cards",
        props: {
          columns: 2,
          cards: [
            {
              title: "Static card",
              description: "No destination configured.",
              icon: "doc",
            },
            {
              title: "Linked card",
              description: "Opens a documentation page.",
              icon: "grid",
              href: "/docs",
            },
          ],
        },
      },
    ],
    preview: { scope: "independent", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/presentation/card-grid",
    a11yNotes:
      "Linked cards are real anchors; decorative icons are aria-hidden and titles carry the accessible name.",
    related: ["callout"],
  },
  tokens: ["--fd-shell-border", "--fd-shell-surface-subtle", "--fd-shell-text"],
  styleScope: "independent",
  status: "ready for visual review",
};

export const drawerMetadata: ComponentMetadata<OverlayProps> = {
  id: "drawer",
  inventory: "admin-portal",
  name: "Drawer",
  category: "Feedback",
  description: "Contextual panel that preserves the underlying workspace.",
  sourcePath: "components/primitives/overlays.tsx",
  exportName: "Drawer",
  propsType: "OverlayProps",
  propSchema: [
    {
      name: "open",
      type: "boolean",
      required: true,
      control: { kind: "toggle" },
      default: false,
    },
    {
      name: "title",
      type: "string",
      required: true,
      control: { kind: "text" },
    },
    { name: "description", type: "string", control: { kind: "text" } },
    {
      name: "children",
      type: "ReactNode",
      required: true,
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "footer",
      type: "ReactNode",
      control: { kind: "slot", source: "runtime" },
    },
    {
      name: "onClose",
      type: "() => void",
      required: true,
      description: "Injected by the registry at runtime.",
      control: { kind: "slot", source: "runtime" },
    },
  ],
  facets: {
    variants: ["default"],
    sizes: ["md"],
    modes: [],
    states: ["open", "closed"],
  },
  defaults: {
    open: false,
    title: "Resource details",
    description: "Contextual editing without leaving the workspace.",
    children: "This preview uses the canonical Drawer implementation.",
  },
  demo: {
    componentId: "drawer",
    initialProps: {
      open: false,
      title: "Resource details",
      description: "Contextual editing without leaving the workspace.",
      children: "This preview uses the canonical Drawer implementation.",
    },
    examples: [
      {
        id: "open",
        label: "Open panel",
        props: { open: true, title: "Resource details" },
        preview: { render: false },
      },
      {
        id: "closed",
        label: "Closed panel",
        props: { open: false, title: "Resource details" },
        preview: { render: false },
      },
    ],
    preview: { scope: "ap", layout: "single" },
  },
  docs: {
    route: "/docs/design-system/primitives/overlays",
    a11yNotes:
      "Panel uses role=dialog with aria-modal; the close button has an explicit accessible name.",
    related: ["modal"],
  },
  tokens: ["--ap-bg-surface", "--ap-border-subtle", "--ap-overlay-backdrop"],
  styleScope: "ap",
  status: "ready for visual review",
};

export const bookingButtonMetadata: ComponentMetadata<BookingButtonProps> = {
  id: "booking-button",
  inventory: "urban-cowboy",
  name: "Booking Button",
  category: "Actions",
  description:
    "Guest-facing booking action from the Urban Cowboy application, with filled, outline and transparent treatments.",
  sourcePath: "components/urban-cowboy/button.tsx",
  exportName: "BookingButton",
  propsType: "BookingButtonProps",
  propSchema: [
    {
      name: "variant",
      type: '"filled" | "outline" | "transparent"',
      control: { kind: "select", options: labeled(BOOKING_VARIANTS) },
      default: "filled",
    },
    {
      name: "tone",
      type: '"lake-forest" | "copper" | "oxblood" | "oxidized-teal" | "paper"',
      control: { kind: "select", options: labeled(BOOKING_TONES) },
      default: "lake-forest",
    },
    {
      name: "size",
      type: '"small" | "default" | "large"',
      control: { kind: "select", options: labeled(BOOKING_SIZES) },
      default: "default",
    },
    { name: "children", type: "ReactNode", control: { kind: "text" } },
  ],
  facets: {
    variants: BOOKING_VARIANTS,
    sizes: BOOKING_SIZES,
    modes: [],
    states: ["hover", "focus", "disabled"],
  },
  defaults: {
    variant: "filled",
    tone: "lake-forest",
    size: "default",
    children: "Book your stay",
  },
  demo: {
    componentId: "booking-button",
    initialProps: {
      variant: "filled",
      tone: "lake-forest",
      size: "default",
      children: "Book your stay",
    },
    examples: [
      {
        id: "filled",
        label: "Filled",
        props: { variant: "filled", tone: "lake-forest" },
      },
      {
        id: "outline",
        label: "Outline",
        props: { variant: "outline", tone: "copper" },
      },
      {
        id: "transparent",
        label: "Transparent",
        props: { variant: "transparent", tone: "oxblood" },
      },
    ],
    preview: { scope: "guest", layout: "row" },
  },
  docs: {
    route: "/docs/design-system/primitives/booking-button",
    a11yNotes:
      "The booking action keeps its visible label in every treatment; disabled state blocks submission.",
    related: [],
  },
  tokens: ["--uc-color-lake-forest", "--uc-color-copper", "--uc-color-oxblood"],
  styleScope: "guest",
  status: "approved",
};

export const componentMetadata: readonly ComponentMetadata<unknown>[] = [
  buttonMetadata,
  iconButtonMetadata,
  inputMetadata,
  formFieldMetadata,
  segmentedControlMetadata,
  cardMetadata,
  dataTableMetadata,
  badgeMetadata,
  modalMetadata,
  calloutMetadata,
  tabsMetadata,
  stepsMetadata,
  accordionMetadata,
  cardGridMetadata,
  drawerMetadata,
  bookingButtonMetadata,
];

export function listMetadata(): readonly ComponentMetadata<unknown>[] {
  return componentMetadata;
}

export function findMetadata(
  id: string,
): ComponentMetadata<unknown> | undefined {
  return componentMetadata.find((entry) => entry.id === id);
}

export function listCategories(): readonly ComponentCategory[] {
  return [...new Set(componentMetadata.map((entry) => entry.category))];
}

export function listInventoryMetadata(
  inventory: ComponentInventory,
): readonly ComponentMetadata<unknown>[] {
  return componentMetadata.filter((entry) => entry.inventory === inventory);
}
