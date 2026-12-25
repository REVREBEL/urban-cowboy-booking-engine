// COW-159/COW-218 Wordsmith panel: catalog groups/cards render from metadata,
// writes carry the selected scope and copyKey identity, and new subgroups or
// slots render without panel changes.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { mapAppCopyCatalog } from "../src/dashboard/app-copy-mapper.ts";
import type { AppCopyAdminResponse, AppCopyDefinitionView, AppCopyGroup } from "../src/types/app-copy.ts";

const GROUPS: AppCopyGroup[] = [
  { id: "feature-section", name: "Feature Section", description: "Customize the feature cards displayed on the booking engine home page.", sortOrder: 10 },
  { id: "policy-language", name: "Policy Language", description: "Customize guest-facing labels for payment schedules, refunds and cancellation policies.", sortOrder: 20 },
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
  maxCharacters: 100,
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
  writeFileSync(`${tmpDir}/entry.ts`, `export { WordsmithPanel } from "../../src/dashboard/WordsmithPanel.tsx";\n`);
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
  const { WordsmithPanel } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);
  shared = { testing, React, WordsmithPanel };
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

test("WordsmithPanel renders catalog groups/cards and writes tenant/property overrides", async () => {
  const panel = await mountPanel({
    groups: GROUPS,
    definitions: [POLICY_HEADLINE, POLICY_SUBTITLE, featureDefinition("icon", 1)],
  });
  const { screen, within, fireEvent, waitFor, act, cleanupDom } = panel;
  try {
    await screen.findByText("Refundable Language", {}, { timeout: 15_000 });
    assert.ok(screen.getByText("Policy Language"));
    assert.ok(screen.getByText("Feature Section"));
    assert.ok(screen.getByText("Single line · 100 character limit"), "group limit comes from catalog metadata");

    // Groups render in catalog sortOrder (feature-section 10 before policy-language 20).
    const groupOrder = [...document.querySelectorAll<HTMLElement>("[data-group-id]")]
      .map((section) => section.dataset.groupId);
    assert.deepEqual(groupOrder, ["feature-section", "policy-language"]);

    // Subgroups render as cards; fields expose label, tooltip, placeholder and effective value separately.
    const policyCard = [...document.querySelectorAll<HTMLElement>("article[data-subgroup]")]
      .find((card) => card.dataset.subgroup === "Refundable");
    assert.ok(policyCard, "Refundable subgroup card exists");
    const headlineField = [...document.querySelectorAll<HTMLElement>("[data-content-field-id]")]
      .find((node) => node.dataset.contentFieldId === POLICY_HEADLINE.copyKey)!;
    const subtitleField = [...document.querySelectorAll<HTMLElement>("[data-content-field-id]")]
      .find((node) => node.dataset.contentFieldId === POLICY_SUBTITLE.copyKey)!;
    assert.equal(within(headlineField).getByText("Refundable Language").getAttribute("title"), "Guest-facing refundable heading.");
    assert.equal(within(headlineField).getByText("Full refund").tagName, "P");
    assert.equal(headlineField.getAttribute("data-content-slot"), "headline");
    assert.equal(subtitleField.getAttribute("data-content-slot"), "subheadline");
    assert.ok(policyCard.contains(headlineField) && policyCard.contains(subtitleField));

    const headlineInput = within(headlineField).getByLabelText("Refundable Language tenant override") as HTMLInputElement;
    assert.equal(headlineInput.maxLength, 100, "input uses maxCharacters from the API response");
    assert.equal(headlineInput.placeholder, "Full refund", "placeholder is defaultText");
    const propertyInput = within(headlineField).getByLabelText("Refundable Language property override") as HTMLInputElement;

    fireEvent.change(headlineInput, { target: { value: "New refund" } });
    assert.ok(await screen.findByText("10/100", {}, { timeout: 15_000 }));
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

    // Icon slots use the icon selector and persist copyKey + iconId.
    const iconField = [...document.querySelectorAll<HTMLElement>("[data-content-field-id]")]
      .find((node) => node.dataset.contentFieldId === "feature_section.icon_1")!;
    assert.equal(iconField.getAttribute("data-content-slot"), "icon");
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
  } finally {
    cleanupDom();
  }
});

test("Feature Section renders exactly three subgroup cards with headline, body and icon slots", async () => {
  const definitions = [1, 2, 3].flatMap((index) => [
    featureDefinition("headline", index),
    featureDefinition("body", index),
    featureDefinition("icon", index),
  ]);
  const panel = await mountPanel({ groups: GROUPS, definitions });
  const { screen, cleanupDom } = panel;
  try {
    await screen.findByText("Feature Section", {}, { timeout: 15_000 });
    const cards = [...document.querySelectorAll<HTMLElement>('[data-group-id="feature-section"] article[data-subgroup]')];
    assert.equal(cards.length, 3, "Feature Section renders exactly three subgroup cards");
    assert.deepEqual(cards.map((card) => card.dataset.subgroup), ["Feature 1", "Feature 2", "Feature 3"]);
    for (const [index, card] of cards.entries()) {
      const slots = [...card.querySelectorAll<HTMLElement>("[data-content-slot]")].map((node) => node.dataset.contentSlot);
      assert.deepEqual(slots, ["headline", "body", "icon"], `Feature ${index + 1} slots come from contentSlot metadata`);
      assert.ok(card.textContent?.includes(`Feature Headline ${index + 1}`));
      assert.ok(card.textContent?.includes(`Feature Body ${index + 1}`));
      assert.ok(card.textContent?.includes(`Feature Icon ${index + 1}`));
      // Empty overrides still render the system defaults.
      const headline = [...card.querySelectorAll<HTMLElement>("[data-content-field-id]")]
        .find((node) => node.dataset.contentFieldId === `feature_section.headline_${index + 1}`)!;
      assert.ok(headline.textContent?.includes(`Feature Headline ${index + 1} default`));
      assert.ok(headline.textContent?.includes("System default"));
    }
  } finally {
    cleanupDom();
  }
});

test("a changed or new subgroup and slot render from API metadata without hardcoding", async () => {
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
    assert.ok(screen.getByText("New Catalog"));
    assert.ok(screen.getByText("Fresh catalog group."));
    const cards = [...document.querySelectorAll<HTMLElement>('[data-group-id="new-catalog"] article[data-subgroup]')];
    assert.deepEqual(cards.map((card) => card.dataset.subgroup), ["Arrival Card", "Moved Card"]);
    assert.deepEqual(
      [...cards[0].querySelectorAll<HTMLElement>("[data-content-slot]")].map((node) => node.dataset.contentSlot),
      ["eyebrow", "headline"],
    );
    assert.deepEqual(
      [...cards[1].querySelectorAll<HTMLElement>("[data-content-slot]")].map((node) => node.dataset.contentSlot),
      ["body"],
    );
    assert.equal(screen.getByText("Arrival Eyebrow").getAttribute("title"), "New eyebrow tooltip.");
    assert.equal(mapAppCopyCatalog({ groups: [], definitions, locations: [], selectedLocationId: null }).groups[0].id, "new-catalog");
  } finally {
    cleanupDom();
  }
});
