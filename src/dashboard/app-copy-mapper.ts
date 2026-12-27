// COW-218 Wordsmith frontend adapter: turn the canonical admin API payload
// into reusable, domain-agnostic content catalog props. Grouping uses the
// catalog group id and subgroup metadata; ordering uses sortOrder metadata;
// contentSlot becomes a named prop token. copyKey is carried only as the
// opaque persistence identity and is never parsed.
import {
  POLICY_LANGUAGE_GROUP,
  type AppCopyAdminResponse,
  type AppCopyDefinitionView,
  type AppCopyGroup,
  type AppCopyOverride,
  type AppCopyValueType,
} from "../types/app-copy.ts";
import type {
  ContentCatalogCard,
  ContentCatalogField,
  ContentCatalogGroup,
  ContentCatalogOverrideState,
} from "../types/content-catalog.ts";

export interface AppCopyCatalog {
  groups: ContentCatalogGroup[];
  definitionCount: number;
  cardCount: number;
}

interface WorkingGroup {
  id: string;
  title: string;
  description: string | null;
  sortOrder: number;
  fromCatalog: boolean;
  definitions: AppCopyDefinitionView[];
}

function overrideState(
  override: AppCopyOverride | null | undefined,
  valueType: AppCopyValueType,
): ContentCatalogOverrideState {
  const text = override?.text ?? null;
  const iconId = override?.iconId ?? null;
  return {
    value: valueType === "text" ? text ?? "" : iconId ?? "",
    present: override !== null && override !== undefined,
    text,
    iconId,
  };
}

function fieldFromDefinition(
  definition: AppCopyDefinitionView,
  groupName: string,
): ContentCatalogField {
  const valueType = definition.valueType;
  return {
    id: definition.copyKey,
    slot: definition.contentSlot?.trim() || null,
    label: definition.portalName,
    tooltip: definition.description,
    placeholder: definition.defaultText,
    defaultIconPath: definition.defaultIconPath,
    savedOverride: {
      tenant: overrideState(definition.tenantOverride, valueType),
      property: overrideState(definition.propertyOverride, valueType),
    },
    effective: {
      text: definition.effectiveText,
      iconId: definition.effectiveIconId,
      iconPath: definition.effectiveIconPath,
      source: definition.source,
    },
    maxCharacters: definition.maxCharacters,
    valueType,
    singleLine: valueType === "text" && groupName === POLICY_LANGUAGE_GROUP,
    iconSelector: valueType === "icon",
    scope: {
      source: definition.source,
      isGlobal: definition.isGlobal,
      tenantEditable: true,
      propertyEditable: !definition.isGlobal,
    },
    groupName,
    sortOrder: definition.sortOrder,
  };
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, "en", { sensitivity: "base" });
}

function sortFields(fields: ContentCatalogField[]): ContentCatalogField[] {
  return [...fields].sort(
    (a, b) => a.sortOrder - b.sortOrder || compareText(a.label, b.label) || a.id.localeCompare(b.id),
  );
}

function buildCard(
  groupId: string,
  title: string,
  description: string | null,
  definitions: AppCopyDefinitionView[],
  groupName: string,
): ContentCatalogCard {
  const fields = sortFields(definitions.map((definition) => fieldFromDefinition(definition, groupName)));
  const slotProps: Record<string, ContentCatalogField> = {};
  for (const field of fields) {
    const key = field.slot && !(field.slot in slotProps) ? field.slot : field.id;
    slotProps[key] = field;
  }
  return {
    id: `${groupId}::${title}`,
    title,
    description,
    sortOrder: fields.reduce((min, field) => Math.min(min, field.sortOrder), Number.MAX_SAFE_INTEGER),
    fields,
    slotProps,
  };
}

/**
 * Map the admin app-copy response into reusable catalog groups -> cards ->
 * fields. Definitions with no matching catalog group fall back to their legacy
 * groupName; definitions without a subgroup render in a card named after the
 * group. No dependency on copyKey naming conventions.
 */
export function mapAppCopyCatalog(response: AppCopyAdminResponse | null | undefined): AppCopyCatalog {
  if (!response) return { groups: [], definitionCount: 0, cardCount: 0 };

  const catalogGroups: AppCopyGroup[] = response.groups ?? [];
  const disabledIds = new Set(catalogGroups.filter(group => group.isEnabled === false).map(group => group.id));
  const byId = new Map<string, WorkingGroup>();
  const byName = new Map<string, WorkingGroup>();
  for (const group of catalogGroups) {
    if (disabledIds.has(group.id)) continue;
    const working: WorkingGroup = {
      id: group.id,
      title: group.name,
      description: group.description?.trim() || null,
      sortOrder: group.sortOrder,
      fromCatalog: true,
      definitions: [],
    };
    byId.set(group.id, working);
    byName.set(group.name, working);
  }

  const definitions = (response.definitions ?? []).filter(definition => !definition.groupId || !disabledIds.has(definition.groupId));
  for (const definition of definitions) {
    const catalogGroup =
      (definition.groupId ? byId.get(definition.groupId) : undefined)
      ?? (definition.groupName ? byName.get(definition.groupName) : undefined);
    if (catalogGroup) {
      catalogGroup.definitions.push(definition);
      continue;
    }
    const id = definition.groupId ?? `legacy:${definition.groupName ?? "general"}`;
    let working = byId.get(id);
    if (!working) {
      working = {
        id,
        title: definition.groupName ?? "General",
        description: null,
        sortOrder: Number.MAX_SAFE_INTEGER,
        fromCatalog: false,
        definitions: [],
      };
      byId.set(id, working);
      if (definition.groupName) byName.set(definition.groupName, working);
    }
    working.definitions.push(definition);
  }

  const groups: ContentCatalogGroup[] = [...byId.values()]
    .sort(
      (a, b) =>
        Number(b.fromCatalog) - Number(a.fromCatalog)
        || a.sortOrder - b.sortOrder
        || compareText(a.title, b.title)
        || a.id.localeCompare(b.id),
    )
    .map((group) => {
      const subgroupMap = new Map<string, { title: string; description: string | null; definitions: AppCopyDefinitionView[] }>();
      for (const definition of group.definitions) {
        const title = definition.subgroup?.trim() || group.title;
        const entry = subgroupMap.get(title) ?? { title, description: null, definitions: [] };
        if (!entry.description && definition.subgroupDescription?.trim()) {
          entry.description = definition.subgroupDescription.trim();
        }
        entry.definitions.push(definition);
        subgroupMap.set(title, entry);
      }
      const cards = [...subgroupMap.values()]
        .map((entry) => buildCard(group.id, entry.title, entry.description, entry.definitions, group.title))
        .sort((a, b) => a.sortOrder - b.sortOrder || compareText(a.title, b.title) || a.id.localeCompare(b.id));
      return {
        id: group.id,
        title: group.title,
        description: group.description,
        sortOrder: group.sortOrder,
        cards,
      };
    });

  return {
    groups,
    definitionCount: definitions.length,
    cardCount: groups.reduce((total, group) => total + group.cards.length, 0),
  };
}
