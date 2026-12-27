// COW-218 adapter: group by catalog groupId then subgroup, order by metadata,
// map contentSlot to reusable props, keep copyKey opaque and overrides
// separate from the effective value.
import assert from "node:assert/strict";
import test from "node:test";
import { mapAppCopyCatalog } from "../src/dashboard/app-copy-mapper.ts";
import { mapAppCopyCatalog as adminMapAppCopyCatalog } from "../admin-app/lib/app-copy-mapper.ts";
import type {
  AppCopyAdminResponse,
  AppCopyDefinitionView,
  AppCopyGroup,
  AppCopyOverride,
} from "../src/types/app-copy.ts";

const groups: AppCopyGroup[] = [
  { id: "policy-language", name: "Policy Language", description: "Policy labels.", sortOrder: 20 },
  { id: "feature-section", name: "Feature Section", description: "Home page feature cards.", sortOrder: 10 },
  { id: "general", name: "General", description: "Unused group.", sortOrder: 100 },
];

function override(text: string | null = null, iconId: string | null = null): AppCopyOverride {
  return { text, iconId };
}

function definition(input: Partial<AppCopyDefinitionView> & {
  copyKey: string;
  groupId: string | null;
  groupName: string;
  subgroup: string | null;
  contentSlot: string | null;
  portalName: string;
  valueType: "text" | "icon";
}): AppCopyDefinitionView {
  const icon = input.valueType === "icon";
  return {
    copyKey: input.copyKey,
    groupName: input.groupName,
    groupId: input.groupId,
    subgroup: input.subgroup,
    subgroupDescription: input.subgroupDescription ?? null,
    maxCharacters: input.maxCharacters ?? (icon ? null : 75),
    contentSlot: input.contentSlot,
    portalName: input.portalName,
    description: input.description ?? `${input.portalName} tooltip`,
    valueType: input.valueType,
    defaultText: input.defaultText ?? (icon ? "" : `${input.portalName} default`),
    defaultIconPath: input.defaultIconPath ?? (icon ? "/assets/icons/default.svg" : null),
    isGlobal: input.isGlobal ?? false,
    sortOrder: input.sortOrder ?? 0,
    tenantOverride: input.tenantOverride ?? null,
    propertyOverride: input.propertyOverride ?? null,
    effectiveText: input.effectiveText ?? (icon ? null : `${input.portalName} default`),
    effectiveIconId: input.effectiveIconId ?? null,
    effectiveIconPath: input.effectiveIconPath ?? (icon ? input.defaultIconPath ?? "/assets/icons/default.svg" : null),
    source: input.source ?? "system",
  };
}

function featureDefinition(slot: "headline" | "body" | "icon", index: number, extra: Partial<AppCopyDefinitionView> = {}) {
  const sortBase = index * 100;
  if (slot === "icon") {
    return definition({
      copyKey: `feature_section.icon_${index}`,
      groupId: "feature-section",
      groupName: "Feature Section",
      subgroup: `Feature ${index}`,
      subgroupDescription: `Feature card ${index}.`,
      contentSlot: "icon",
      portalName: `Feature Icon ${index}`,
      valueType: "icon",
      defaultIconPath: `/assets/icons/feature-${index}.svg`,
      sortOrder: sortBase + 30,
      ...extra,
    });
  }
  return definition({
    copyKey: `feature_section.${slot === "headline" ? "headline" : "paragraph"}_${index}`,
    groupId: "feature-section",
    groupName: "Feature Section",
    subgroup: `Feature ${index}`,
    subgroupDescription: `Feature card ${index}.`,
    contentSlot: slot,
    portalName: `Feature ${slot === "headline" ? "Headline" : "Body"} ${index}`,
    valueType: "text",
    maxCharacters: null,
    sortOrder: sortBase + (slot === "headline" ? 10 : 20),
    ...extra,
  });
}

test("empty overrides map to ordered feature subgroup cards with headline/body/icon props", () => {
  // Deliberately shuffled input order: the adapter must order by metadata.
  const definitions: AppCopyDefinitionView[] = [
    featureDefinition("icon", 2),
    featureDefinition("headline", 1),
    featureDefinition("body", 3),
    featureDefinition("headline", 3),
    featureDefinition("icon", 1),
    featureDefinition("body", 1),
    featureDefinition("headline", 2),
    featureDefinition("icon", 3),
    featureDefinition("body", 2),
    definition({
      copyKey: "policy_language.refundable_language",
      groupId: "policy-language",
      groupName: "Policy Language",
      subgroup: "Refundable",
      subgroupDescription: "Refundable labels.",
      contentSlot: "headline",
      portalName: "Refundable Language",
      valueType: "text",
      sortOrder: 10,
    }),
    definition({
      copyKey: "policy_language.refundable_language_subtitle",
      groupId: "policy-language",
      groupName: "Policy Language",
      subgroup: "Refundable",
      subgroupDescription: "Refundable labels.",
      contentSlot: "subheadline",
      portalName: "Refundable Language Subtitle",
      valueType: "text",
      sortOrder: 20,
    }),
  ];
  const response: AppCopyAdminResponse = { definitions, groups, locations: [], selectedLocationId: null };
  const hidden = mapAppCopyCatalog({ ...response, groups: groups.map(g => g.id === "feature-section" ? { ...g, isEnabled: false } : g) });
  assert.ok(!hidden.groups.some(g => g.id === "feature-section"));
  const catalog = mapAppCopyCatalog(response);

  assert.equal(catalog.definitionCount, definitions.length);
  assert.equal(catalog.cardCount, 4);
  assert.deepEqual(catalog.groups.map((group) => group.title), ["Feature Section", "Policy Language", "General"]);
  assert.equal(catalog.groups[2].cards.length, 0, "empty catalog groups are retained");
  assert.equal(catalog.groups[0].description, "Home page feature cards.");

  const featureCards = catalog.groups[0].cards;
  assert.equal(featureCards.length, 3, "Feature Section renders exactly three subgroup cards");
  assert.deepEqual(featureCards.map((card) => card.title), ["Feature 1", "Feature 2", "Feature 3"]);
  assert.deepEqual(featureCards.map((card) => card.description), [
    "Feature card 1.",
    "Feature card 2.",
    "Feature card 3.",
  ]);

  for (const [index, card] of featureCards.entries()) {
    assert.deepEqual(card.fields.map((field) => field.slot), ["headline", "body", "icon"]);
    assert.deepEqual(Object.keys(card.slotProps), ["headline", "body", "icon"]);
    const headline = card.slotProps.headline;
    const body = card.slotProps.body;
    const icon = card.slotProps.icon;
    assert.equal(headline.id, `feature_section.headline_${index + 1}`);
    assert.equal(headline.label, `Feature Headline ${index + 1}`);
    assert.equal(headline.placeholder, `Feature Headline ${index + 1} default`);
    assert.equal(headline.tooltip, `Feature Headline ${index + 1} tooltip`);
    assert.equal(headline.valueType, "text");
    assert.equal(headline.iconSelector, false);
    assert.equal(body.slot, "body");
    assert.equal(body.id, `feature_section.paragraph_${index + 1}`);
    assert.equal(icon.valueType, "icon");
    assert.equal(icon.iconSelector, true);
    assert.equal(icon.defaultIconPath, `/assets/icons/feature-${index + 1}.svg`);
    // Empty overrides stay empty; effective values come from the system defaults.
    for (const field of card.fields) {
      assert.equal(field.savedOverride.tenant.present, false);
      assert.equal(field.savedOverride.tenant.value, "");
      assert.equal(field.savedOverride.property.present, false);
      assert.equal(field.scope.source, "system");
      assert.equal(field.scope.propertyEditable, true);
    }
    assert.equal(headline.effective.text, `Feature Headline ${index + 1} default`);
    assert.equal(icon.effective.iconPath, `/assets/icons/feature-${index + 1}.svg`);
  }

  const policyCard = catalog.groups[1].cards[0];
  assert.deepEqual(policyCard.fields.map((field) => field.slot), ["headline", "subheadline"]);
  assert.equal(policyCard.fields[0].singleLine, true);
  assert.equal(policyCard.fields[0].maxCharacters, 75);
  assert.equal(policyCard.slotProps.headline.id, "policy_language.refundable_language");
  assert.equal(mapAppCopyCatalog(null).groups.length, 0);
  assert.equal(adminMapAppCopyCatalog(response).groups.length, catalog.groups.length);
});

test("saved overrides, effective values, icon selector and scope are supplied separately", () => {
  const text = definition({
    copyKey: "x-text",
    groupId: "policy-language",
    groupName: "Policy Language",
    subgroup: "Refundable",
    contentSlot: "headline",
    portalName: "Refundable Language",
    valueType: "text",
    maxCharacters: 75,
    tenantOverride: override("Tenant copy"),
    propertyOverride: override("Property copy"),
    effectiveText: "Property copy",
    source: "property",
  });
  const icon = definition({
    copyKey: "x-icon",
    groupId: "feature-section",
    groupName: "Feature Section",
    subgroup: "Feature 1",
    contentSlot: "icon",
    portalName: "Feature Icon 1",
    valueType: "icon",
    tenantOverride: override(null, "icon-tenant"),
    propertyOverride: null,
    effectiveIconId: "icon-tenant",
    effectiveIconPath: "/api/icons/icon-tenant.svg?location=catskills",
    source: "tenant",
  });
  const blankOverride = definition({
    copyKey: "x-blank",
    groupId: "policy-language",
    groupName: "Policy Language",
    subgroup: "Refundable",
    contentSlot: "subheadline",
    portalName: "Refundable Language Subtitle",
    valueType: "text",
    tenantOverride: override("Tenant fallback"),
    propertyOverride: override(""),
    effectiveText: "Tenant fallback",
    source: "tenant",
  });
  const globalIcon = definition({
    copyKey: "x-global",
    groupId: "feature-section",
    groupName: "Feature Section",
    subgroup: "Feature 2",
    contentSlot: "icon",
    portalName: "Global Icon",
    valueType: "icon",
    isGlobal: true,
  });

  const catalog = mapAppCopyCatalog({
    groups,
    definitions: [text, icon, blankOverride, globalIcon],
    locations: [],
    selectedLocationId: "catskills",
  });
  const policy = catalog.groups.find((group) => group.id === "policy-language")!;
  const refundable = policy.cards.find((card) => card.title === "Refundable")!;
  const textField = refundable.slotProps.headline;
  assert.equal(textField.label, "Refundable Language");
  assert.equal(textField.tooltip, "Refundable Language tooltip");
  assert.equal(textField.placeholder, "Refundable Language default");
  assert.equal(textField.maxCharacters, 75);
  assert.deepEqual(textField.savedOverride.tenant, {
    value: "Tenant copy", present: true, text: "Tenant copy", iconId: null,
  });
  assert.deepEqual(textField.savedOverride.property, {
    value: "Property copy", present: true, text: "Property copy", iconId: null,
  });
  assert.equal(textField.effective.text, "Property copy");
  assert.equal(textField.effective.source, "property");
  assert.deepEqual(textField.scope, {
    source: "property", isGlobal: false, tenantEditable: true, propertyEditable: true,
  });
  assert.equal(refundable.slotProps.subheadline.savedOverride.property.present, true);
  assert.equal(refundable.slotProps.subheadline.savedOverride.property.value, "");
  assert.equal(refundable.slotProps.subheadline.effective.text, "Tenant fallback");
  assert.equal(refundable.slotProps.subheadline.effective.source, "tenant");

  const feature = catalog.groups.find((group) => group.id === "feature-section")!;
  const featureOne = feature.cards.find((card) => card.title === "Feature 1")!;
  const iconField = featureOne.slotProps.icon;
  assert.equal(iconField.iconSelector, true);
  assert.equal(iconField.valueType, "icon");
  assert.deepEqual(iconField.savedOverride.tenant, {
    value: "icon-tenant", present: true, text: null, iconId: "icon-tenant",
  });
  assert.equal(iconField.savedOverride.property.present, false);
  assert.equal(iconField.effective.iconId, "icon-tenant");
  assert.equal(iconField.effective.iconPath, "/api/icons/icon-tenant.svg?location=catskills");
  assert.equal(iconField.scope.source, "tenant");
  const globalField = feature.cards.find((card) => card.title === "Feature 2")!.slotProps.icon;
  assert.equal(globalField.scope.isGlobal, true);
  assert.equal(globalField.scope.propertyEditable, false);
});

test("new or changed subgroups and slots flow from metadata without parsing copyKey", () => {
  const definitions = [
    // Opaque persistence ids: grouping and ordering never inspect them.
    definition({
      copyKey: "z-1",
      groupId: "custom-group",
      groupName: "Ignored legacy name",
      subgroup: "Zeta",
      subgroupDescription: "Zeta card.",
      contentSlot: "footer",
      portalName: "Zeta Footer",
      valueType: "text",
      sortOrder: 50,
    }),
    definition({
      copyKey: "a-2",
      groupId: "custom-group",
      groupName: "Ignored legacy name",
      subgroup: "Alpha",
      subgroupDescription: "Alpha card.",
      contentSlot: "badge",
      portalName: "Alpha Badge",
      valueType: "text",
      sortOrder: 100,
    }),
    definition({
      copyKey: "a-1",
      groupId: "custom-group",
      groupName: "Ignored legacy name",
      subgroup: "Alpha",
      subgroupDescription: "Alpha card.",
      contentSlot: null,
      portalName: "Unbound Alpha Field",
      valueType: "text",
      sortOrder: 90,
    }),
    definition({
      copyKey: "legacy-only",
      groupId: null,
      groupName: "Legacy Group",
      subgroup: null,
      contentSlot: "headline",
      portalName: "Legacy Field",
      valueType: "text",
      sortOrder: 1,
    }),
  ];
  const customGroups: AppCopyGroup[] = [
    { id: "custom-group", name: "Custom Group", description: "Catalog description.", sortOrder: 5 },
  ];
  const catalog = mapAppCopyCatalog({
    groups: customGroups,
    definitions,
    locations: [],
    selectedLocationId: null,
  });
  assert.deepEqual(catalog.groups.map((group) => group.title), ["Custom Group", "Legacy Group"]);
  const [custom, legacy] = catalog.groups;
  // Subgroups are ordered by the metadata sortOrder of their first field (Zeta 50 < Alpha 90).
  assert.deepEqual(custom.cards.map((card) => card.title), ["Zeta", "Alpha"]);
  const zeta = custom.cards[0];
  assert.equal(zeta.id, "custom-group::Zeta");
  assert.equal(zeta.description, "Zeta card.");
  assert.equal(zeta.slotProps.footer.id, "z-1");
  assert.equal(zeta.slotProps.footer.slot, "footer");
  const alpha = custom.cards[1];
  assert.deepEqual(alpha.fields.map((field) => field.id), ["a-1", "a-2"]);
  assert.deepEqual(alpha.fields.map((field) => field.slot), [null, "badge"]);
  assert.equal(alpha.slotProps.badge.id, "a-2");
  assert.equal(alpha.slotProps["a-1"].id, "a-1", "unbound slots key by opaque id");
  assert.equal(legacy.cards[0].title, "Legacy Group");

  // Changing only metadata changes grouping and slot assignment; copyKeys stay identical.
  const changed = mapAppCopyCatalog({
    groups: customGroups,
    definitions: definitions.map((entry) =>
      entry.copyKey === "z-1" ? { ...entry, subgroup: "Moved", contentSlot: "body" } : entry),
    locations: [],
    selectedLocationId: null,
  });
  assert.deepEqual(changed.groups[0].cards.map((card) => card.title), ["Moved", "Alpha"]);
  assert.equal(changed.groups[0].cards[0].slotProps.body.id, "z-1");
});
