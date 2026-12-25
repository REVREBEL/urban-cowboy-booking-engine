// Domain-agnostic content catalog contract shared by the reusable catalog
// component and the Wordsmith adapter. The component never knows copy keys or
// Wordsmith rules; `id` is an opaque persistence identity supplied by callers.
export type ContentCatalogValueType = "text" | "icon";
export type ContentCatalogSource = "system" | "tenant" | "property";
export type ContentCatalogScope = "tenant" | "property";

export interface ContentCatalogOverrideState {
  /** Editor value for this scope (text or icon id), "" when unset. */
  value: string;
  /** True when an override row/value exists, including a saved blank text override. */
  present: boolean;
  text: string | null;
  iconId: string | null;
}

export interface ContentCatalogField {
  /** Persistence identity; opaque to the reusable component. */
  id: string;
  /** Placement token (contentSlot) used only as a data attribute, never parsed. */
  slot: string | null;
  /** portalName label. */
  label: string;
  /** description tooltip. */
  tooltip: string | null;
  /** defaultText placeholder. */
  placeholder: string;
  defaultIconPath: string | null;
  /** Saved override values, kept separate from the effective value. */
  savedOverride: {
    tenant: ContentCatalogOverrideState;
    property: ContentCatalogOverrideState;
  };
  /** Resolved effective value and winning layer, kept separate from overrides. */
  effective: {
    text: string | null;
    iconId: string | null;
    iconPath: string | null;
    source: ContentCatalogSource;
  };
  maxCharacters: number | null;
  valueType: ContentCatalogValueType;
  singleLine: boolean;
  /** True when this field renders an icon selector. */
  iconSelector: boolean;
  scope: {
    source: ContentCatalogSource;
    isGlobal: boolean;
    tenantEditable: boolean;
    propertyEditable: boolean;
  };
  groupName: string;
  sortOrder: number;
}

export interface ContentCatalogCard {
  id: string;
  title: string;
  description: string | null;
  sortOrder: number;
  fields: ContentCatalogField[];
  /** Fields keyed by their contentSlot token (fallback: field id). */
  slotProps: Record<string, ContentCatalogField>;
}

export interface ContentCatalogGroup {
  id: string;
  title: string;
  description: string | null;
  sortOrder: number;
  cards: ContentCatalogCard[];
}

export interface ContentCatalogWrite {
  field: ContentCatalogField;
  scope: ContentCatalogScope;
  kind: "save" | "inherit";
  value: string;
}
