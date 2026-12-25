// COW-159/COW-218 Wordsmith panel: catalog groups/cards render from metadata,
// writes carry the selected scope and copyKey identity, and new subgroups or
// slots render without panel changes.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { mapAppCopyCatalog } from "../src/dashboard/app-copy-mapper.ts";
import type { AppCopyAdminResponse, AppCopyDefinitionView, AppCopyGroup } from "../src/types/app-copy.ts";
import type { ContentCatalogGroup } from "../src/types/content-catalog.ts";

const GROUPS: AppCopyGroup[] = [
  { id: "feature-section", name: "Feature Section", description: "Customize the feature cards displayed on the booking engine home page.", sortOrder: 10 },
  { id: "policy-language", name: "Policy Language", description: "Customize guest-facing labels for payment schedules, refunds and cancellation policies.", sortOrder: 20 },
  { id: "general", name: "General", description: "General application copy.", sortOrder: 100 },
];

function featureDefinition(slot: "headline" | "body" | "icon", index: number): AppCopyDefinitionView {
  const base = (index - 1) * 100;
  if (slot === "icon") {
    return {
      copyKey: `feature_section.icon_${index}`,
      groupName: "Feature Section",
      groupId: "feature-section",
      subgroup: `Feature ${index}`,
      subgroupDescription: `Customize the content displayed on feature card ${index}.`,
      maxCharacters: null,
      contentSlot: "icon",
      portalName: `Feature Icon ${index}`,
      description: `Selects the icon displayed on feature card ${index}.`,
      valueType: "icon",
      defaultText: "",
      defaultIconPath: "/assets/icons/icons-simple/hammock.svg",
      isGlobal: false,
      sortOrder: base + 130,
      tenantOverride: null,
      propertyOverride: null,
      effectiveText: null,
      effectiveIconId: null,
      effectiveIconPath: "/assets/icons/icons-simple/hammock.svg",
      source: "system",
    };
  }
  const label = slot === "headline" ? `Feature Headline ${index}` : `Feature Body ${index}`;
  return {
    copyKey: `feature_section.${slot === "headline" ? "headline" : "paragraph"}_${index}`,
    groupName: "Feature Section",
    groupId: "feature-section",
    subgroup: `Feature ${index}`,
    subgroupDescription: `Customize the content displayed on feature card ${index}.`,
    maxCharacters: null,
    contentSlot: slot,
    portalName: label,
    description: `${label} tooltip`,
    valueType: "text",
    defaultText: `${label} default`,
    defaultIconPath: null,
    isGlobal: false,
    sortOrder: base + (slot === "headline" ? 110 : 120),
    tenantOverride: null,
    propertyOverride: null,
    effectiveText: `${label} default`,
    effectiveIconId: null,
    effectiveIconPath: null,
    source: "system",
  };
}

const POLICY_HEADLINE: AppCopyDefinitionView = {
  copyKey: "policy_language.refundable_language",
  groupName: "Policy Language",
  groupId: "policy-language",
  subgroup: "Refundable",
  subgroupDescription: "Labels for fully refundable payments.",
  maxCharacters: 75,
  contentSlot: "headline",
  portalName: "Refundable Language",
  description: "Guest-facing refundable heading.",
  valueType: "text",
  defaultText: "Full refund",
  defaultIconPath: null,
  isGlobal: false,
  sortOrder: 10,
  tenantOverride: null,
  propertyOverride: null,
  effectiveText: "Full refund",
  effectiveIconId: null,
  effectiveIconPath: null,
  source: "system",
};

const POLICY_SUBTITLE: AppCopyDefinitionView = {
  ...POLICY_HEADLINE,
  copyKey: "policy_language.refundable_language_subtitle",
  contentSlot: "subheadline",
  portalName: "Refundable Language Subtitle",
  description: "Guest-facing refundable subtitle.",
  defaultText: "Cancel and get your deposit back",
  effectiveText: "Cancel and get your deposit back",
  sortOrder: 20,
};

let shared: {
  testing: Awaited<ReturnType<typeof import("@testing-library/react")>>;
  React: typeof import("react");
  WordsmithPanel: (props: { api: any }) => any;
  ContentCatalog: (props: any) => any;
} | null = null;

async function sharedPanelEnvironment() {
  if (shared) return shared;
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  globalThis.Node = dom.window.Node as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;

  const path = (await import("node:path")).default;
  const esbuild = (await import("esbuild")).default;
  const tmpDir = `./tests/.tmp_test_wordsmith_panel_${process.pid}`;
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(
    `${tmpDir}/entry.ts`,
    `export { WordsmithPanel } from "../../src/dashboard/WordsmithPanel.tsx";\nexport { ContentCatalog } from "../../src/components/content/ContentCatalog.tsx";\n`,
  );
  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });
  process.once("exit", () => rmSync(tmpDir, { recursive: true, force: true }));

  const React = await import("react");
  const testing = await import("@testing-library/react");
  const { pathToFileURL } = await import("node:url");
  const { WordsmithPanel, ContentCatalog } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);
  shared = { testing, React, WordsmithPanel, ContentCatalog };
  return shared;
}

async function mountPanel(responseBody: Omit<AppCopyAdminResponse, "locations" | "selectedLocationId"> & Partial<Pick<AppCopyAdminResponse, "locations" | "selectedLocationId">>) {
  const env = await sharedPanelEnvironment();
  const responses: Array<{ url: string; body: any }> = [];
  const panelResponse: AppCopyAdminResponse = {
    locations: [{ id: "catskills", name: "Catskills", slug: "catskills" }],
    selectedLocationId: "catskills",
    ...responseBody,
  };
  const api = {
    get: async (url: string) => {
      if (url === "/api/admin/icons") {
        return { items: [{ id: "icon-1", name: "Hammock", slug: "hammock", category: "general", is_global: 1, locationIds: [] }] };
      }
      return panelResponse;
    },
    put: async (url: string, body: any) => {
      responses.push({ url, body });
      return { ok: true };
    },
  };

  const rendered = env.testing.render(env.React.createElement(env.WordsmithPanel, { api }));
  return {
    ...env.testing,
    rendered,
    responses,
    cleanupDom: () => env.testing.cleanup(),
  };
}

function fieldByKey(copyKey: string): HTMLElement {
  const node = [...document.querySelectorAll<HTMLElement>("[data-content-field-id]")]
    .find((candidate) => candidate.dataset.contentFieldId === copyKey);
  assert.ok(node, `field ${copyKey} rendered`);
  return node;
}

function groupCard(groupId: string): HTMLButtonElement {
  const node = [...document.querySelectorAll<HTMLButtonElement>("[data-group-card]")]
    .find((candidate) => candidate.dataset.groupCard === groupId);
  assert.ok(node, `group card ${groupId} rendered`);
  return node;
}

test("WordsmithPanel renders a group index and writes scoped overrides for the selected group", async () => {
  const panel = await mountPanel({
    groups: GROUPS,
    definitions: [POLICY_HEADLINE, POLICY_SUBTITLE, featureDefinition("icon", 1)],
  });
  const { screen, within, fireEvent, waitFor, act, cleanupDom } = panel;
  try {
    await screen.findByText("Feature Icon 1", {}, { timeout: 15_000 });

    // Group index renders every catalog group in sortOrder, including empty groups.
    assert.deepEqual(
      [...document.querySelectorAll<HTMLElement>("[data-group-card]")].map((card) => card.dataset.groupCard),
      ["feature-section", "policy-language", "general"],
    );
    assert.equal((document.querySelector("[data-group-id]:not([hidden])") as HTMLElement).dataset.groupId, "feature-section");
    assert.ok(groupCard("feature-section").getAttribute("aria-pressed") === "true");

    // Selecting a group item swaps the selected group's subgroup cards into the detail area.
    fireEvent.click(groupCard("policy-language"));
    await screen.findByText("Refundable Language", {}, { timeout: 15_000 });
    assert.equal((document.querySelector("[data-group-id]:not([hidden])") as HTMLElement).dataset.groupId, "policy-language");
    assert.ok(screen.getByText("Single line · 75 character limit"), "group limit comes from catalog metadata");

    const policyCard = [...document.querySelectorAll<HTMLElement>("article[data-subgroup]")]
      .find((card) => card.dataset.subgroup === "Refundable");
    assert.ok(policyCard, "Refundable subgroup card exists");
    const headlineField = fieldByKey(POLICY_HEADLINE.copyKey);
    const subtitleField = fieldByKey(POLICY_SUBTITLE.copyKey);
    assert.equal(within(headlineField).getByText("Refundable Language").getAttribute("title"), "Guest-facing refundable heading.");
    assert.equal(within(headlineField).getByText("Full refund").tagName, "P");
    assert.equal(headlineField.getAttribute("data-content-slot"), "headline");
    assert.equal(subtitleField.getAttribute("data-content-slot"), "subheadline");
    assert.ok(policyCard.contains(headlineField) && policyCard.contains(subtitleField));
    assert.equal(headlineField.closest("[data-slot-placement]")?.getAttribute("data-slot-placement"), "headline");
    assert.equal(subtitleField.closest("[data-slot-placement]")?.getAttribute("data-slot-placement"), "subheadline");

    const headlineInput = within(headlineField).getByLabelText("Refundable Language tenant override") as HTMLInputElement;
    assert.equal(headlineInput.maxLength, 75, "input uses maxCharacters from the API response");
    assert.equal(headlineInput.placeholder, "Full refund", "placeholder is defaultText");
    const propertyInput = within(headlineField).getByLabelText("Refundable Language property override") as HTMLInputElement;

    // Unsaved drafts survive group navigation (visited groups stay mounted but hidden).
    fireEvent.change(headlineInput, { target: { value: "Draft across groups" } });
    fireEvent.click(groupCard("feature-section"));
    await waitFor(() => {
      assert.equal((document.querySelector("[data-group-id]:not([hidden])") as HTMLElement).dataset.groupId, "feature-section");
    });
    fireEvent.click(groupCard("policy-language"));
    await waitFor(() => {
      assert.equal((document.querySelector("[data-group-id]:not([hidden])") as HTMLElement).dataset.groupId, "policy-language");
    });
    assert.equal(
      (within(fieldByKey(POLICY_HEADLINE.copyKey)).getByLabelText("Refundable Language tenant override") as HTMLInputElement).value,
      "Draft across groups",
    );

    fireEvent.change(headlineInput, { target: { value: "New refund" } });
    assert.ok(await screen.findByText("10/75", {}, { timeout: 15_000 }));
    await act(async () => {
      fireEvent.click(within(headlineField).getByRole("button", { name: "Save tenant" }));
    });
    await waitFor(() => assert.equal(panel.responses.length, 1), { timeout: 15_000 });
    assert.deepEqual(panel.responses[0], {
      url: `/api/admin/app-copy/${POLICY_HEADLINE.copyKey}`,
      body: { scope: "tenant", text: "New refund" },
    });

    fireEvent.change(within(headlineField).getByLabelText("Refundable Language property override"), { target: { value: "Cats refund" } });
    await act(async () => {
      fireEvent.click(within(headlineField).getByRole("button", { name: "Save property" }));
    });
    await waitFor(() => assert.equal(panel.responses.length, 2), { timeout: 15_000 });
    assert.deepEqual(panel.responses[1], {
      url: `/api/admin/app-copy/${POLICY_HEADLINE.copyKey}`,
      body: { scope: "property", locationId: "catskills", text: "Cats refund" },
    });
    assert.equal((propertyInput as HTMLInputElement).placeholder, "Full refund");

    // Icon slots use the named icon placement and the icon selector.
    fireEvent.click(groupCard("feature-section"));
    await screen.findByText("Feature Icon 1", {}, { timeout: 15_000 });
    const iconField = fieldByKey("feature_section.icon_1");
    assert.equal(iconField.getAttribute("data-content-slot"), "icon");
    assert.equal(iconField.closest("[data-slot-placement]")?.getAttribute("data-slot-placement"), "icon");
    const iconSelect = within(iconField).getByLabelText("Feature Icon 1 tenant icon") as HTMLSelectElement;
    fireEvent.change(iconSelect, { target: { value: "icon-1" } });
    await act(async () => {
      fireEvent.click(within(iconField).getByRole("button", { name: "Save tenant" }));
    });
    await waitFor(() => assert.equal(panel.responses.length, 3), { timeout: 15_000 });
    assert.deepEqual(panel.responses[2], {
      url: "/api/admin/app-copy/feature_section.icon_1",
      body: { scope: "tenant", iconId: "icon-1" },
    });

    // Empty catalog groups remain selectable through the group-card index.
    fireEvent.click(groupCard("general"));
    await screen.findByText("No content cards are registered in this group.");
    assert.equal((document.querySelector("[data-group-id]:not([hidden])") as HTMLElement).dataset.groupId, "general");
  } finally {
    cleanupDom();
  }
});

test("Feature Section renders exactly three subgroup cards with named headline, body and icon placements", async () => {
  const definitions = [1, 2, 3].flatMap((index) => [
    featureDefinition("headline", index),
    featureDefinition("body", index),
    featureDefinition("icon", index),
  ]);
  const panel = await mountPanel({ groups: GROUPS, definitions });
  const { screen, cleanupDom } = panel;
  try {
    await screen.findByText("Feature Headline 1", {}, { timeout: 15_000 });
    const cards = [...document.querySelectorAll<HTMLElement>('[data-group-id="feature-section"] article[data-subgroup]')];
    assert.equal(cards.length, 3, "Feature Section renders exactly three subgroup cards");
    assert.deepEqual(cards.map((card) => card.dataset.subgroup), ["Feature 1", "Feature 2", "Feature 3"]);
    for (const [index, card] of cards.entries()) {
      const placements = [...card.querySelectorAll<HTMLElement>("[data-slot-placement]")]
        .map((node) => node.dataset.slotPlacement);
      assert.deepEqual(placements, ["headline", "body", "icon"]);
      const headlineId = `feature_section.headline_${index + 1}`;
      const bodyId = `feature_section.paragraph_${index + 1}`;
      const iconId = `feature_section.icon_${index + 1}`;
      assert.ok(card.querySelector(`[data-slot-placement="headline"] [data-content-field-id="${headlineId}"]`));
      assert.ok(card.querySelector(`[data-slot-placement="body"] [data-content-field-id="${bodyId}"]`));
      assert.ok(card.querySelector(`[data-slot-placement="icon"] [data-content-field-id="${iconId}"]`));
      // Empty overrides still render the system defaults.
      const headline = fieldByKey(headlineId);
      assert.ok(headline.textContent?.includes(`Feature Headline ${index + 1} default`));
      assert.ok(headline.textContent?.includes("System default"));
    }
  } finally {
    cleanupDom();
  }
});

test("a changed or new subgroup and slot render in named placements without hardcoding", async () => {
  const definitions: AppCopyDefinitionView[] = [
    {
      ...POLICY_HEADLINE,
      copyKey: "opaque.card.one",
      groupName: "New Catalog",
      groupId: "new-catalog",
      subgroup: "Arrival Card",
      subgroupDescription: "Arrival card with a new slot.",
      contentSlot: "eyebrow",
      portalName: "Arrival Eyebrow",
      description: "New eyebrow tooltip.",
      defaultText: "Welcome",
      effectiveText: "Welcome",
      sortOrder: 5,
    },
    {
      ...POLICY_HEADLINE,
      copyKey: "opaque.card.two",
      groupName: "New Catalog",
      groupId: "new-catalog",
      subgroup: "Arrival Card",
      subgroupDescription: "Arrival card with a new slot.",
      contentSlot: "headline",
      portalName: "Arrival Headline",
      description: "New headline tooltip.",
      defaultText: "Stay a while",
      effectiveText: "Stay a while",
      sortOrder: 10,
    },
    {
      ...POLICY_HEADLINE,
      copyKey: "opaque.card.three",
      groupName: "New Catalog",
      groupId: "new-catalog",
      subgroup: "Moved Card",
      subgroupDescription: "Second subgroup.",
      contentSlot: "body",
      portalName: "Moved Body",
      description: "Moved body tooltip.",
      defaultText: "Moved body",
      effectiveText: "Moved body",
      sortOrder: 20,
    },
  ];
  const panel = await mountPanel({
    groups: [{ id: "new-catalog", name: "New Catalog", description: "Fresh catalog group.", sortOrder: 1 }],
    definitions,
  });
  const { screen, cleanupDom } = panel;
  try {
    await screen.findByText("Arrival Eyebrow", {}, { timeout: 15_000 });
    const selected = document.querySelector<HTMLElement>('[data-group-id="new-catalog"]')!;
    assert.ok(selected.textContent?.includes("New Catalog"));
    assert.ok(selected.textContent?.includes("Fresh catalog group."));
    const cards = [...document.querySelectorAll<HTMLElement>('[data-group-id="new-catalog"] article[data-subgroup]')];
    assert.deepEqual(cards.map((card) => card.dataset.subgroup), ["Arrival Card", "Moved Card"]);
    assert.deepEqual(
      [...cards[0].querySelectorAll<HTMLElement>("[data-slot-placement]")].map((node) => node.dataset.slotPlacement),
      ["eyebrow", "headline"],
    );
    assert.deepEqual(
      [...cards[1].querySelectorAll<HTMLElement>("[data-slot-placement]")].map((node) => node.dataset.slotPlacement),
      ["body"],
    );
    assert.ok(cards[0].querySelector('[data-slot-placement="eyebrow"] [data-content-field-id="opaque.card.one"]'));
    assert.equal(screen.getByText("Arrival Eyebrow").getAttribute("title"), "New eyebrow tooltip.");
    assert.equal(mapAppCopyCatalog({ groups: [], definitions, locations: [], selectedLocationId: null }).groups[0].id, "new-catalog");
  } finally {
    cleanupDom();
  }
});

test("ContentCatalog resets property drafts on location changes and disables writes while loading", async () => {
  const env = await sharedPanelEnvironment();
  const { render, screen, within, fireEvent, cleanup } = env.testing;
  const field = {
    id: "copy.one",
    slot: "body",
    label: "Body copy",
    tooltip: "Body tooltip",
    placeholder: "Default body",
    defaultIconPath: null,
    savedOverride: {
      tenant: { value: "", present: false, text: null, iconId: null },
      property: { value: "saved", present: true, text: "saved", iconId: null },
    },
    effective: { text: "saved", iconId: null, iconPath: null, source: "property" as const },
    maxCharacters: null,
    valueType: "text" as const,
    singleLine: false,
    iconSelector: false,
    scope: { source: "property" as const, isGlobal: false, tenantEditable: true, propertyEditable: true },
    groupName: "Group",
    sortOrder: 1,
  };
  const groups: ContentCatalogGroup[] = [{
    id: "group",
    title: "Group",
    description: null,
    sortOrder: 1,
    cards: [{
      id: "group::Card",
      title: "Card",
      description: null,
      sortOrder: 1,
      fields: [field],
      slotProps: { body: field },
    }],
  }];
  const writes: unknown[] = [];
  const onWrite = async (input: unknown) => {
    writes.push(input);
    return "Saved.";
  };
  try {
    const view = render(env.React.createElement(env.ContentCatalog, {
      groups,
      locationId: "catskills",
      locationName: "Catskills",
      onWrite,
    }));
    const propertyInput = within(document.body)
      .getByLabelText("Body copy property override") as HTMLTextAreaElement;
    assert.equal(propertyInput.value, "saved");
    fireEvent.change(propertyInput, { target: { value: "catskills draft" } });
    assert.equal(propertyInput.value, "catskills draft");

    // Identical saved/effective values on another property must still reset the draft.
    view.rerender(env.React.createElement(env.ContentCatalog, {
      groups,
      locationId: "denver",
      locationName: "Denver",
      onWrite,
    }));
    const resetInput = screen.getByLabelText("Body copy property override") as HTMLTextAreaElement;
    assert.equal(resetInput.value, "saved", "draft from the previous property must be discarded");
    const saveProperty = screen.getByRole("button", { name: "Save property" }) as HTMLButtonElement;
    assert.equal(saveProperty.disabled, false);

    // While data for the selected property is loading, writes are disabled.
    view.rerender(env.React.createElement(env.ContentCatalog, {
      groups,
      locationId: "denver",
      locationName: "Denver",
      onWrite,
      disabled: true,
    }));
    assert.equal((screen.getByRole("button", { name: "Save property" }) as HTMLButtonElement).disabled, true);
    assert.equal((screen.getByLabelText("Body copy property override") as HTMLTextAreaElement).disabled, true);
    assert.equal(writes.length, 0);
  } finally {
    cleanup();
  }
});
