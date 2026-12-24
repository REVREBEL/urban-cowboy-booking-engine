// COW-159 Wordsmith panel: definitions render by group, the policy field is
// single-line with a live catalog-driven character count, and writes carry the
// chosen scope.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";

test("WordsmithPanel renders system groups and writes tenant/property overrides", async () => {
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
  const tmpDir = "./tests/.tmp_test_wordsmith_panel";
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

  const base = {
    groupName: "Policy Language", groupId: "policy-language", subgroup: "Refundable Language",
    subgroupDescription: "Guest-facing refund labels.", maxCharacters: 100, contentSlot: "headline",
    description: "Guest copy", defaultText: "Full refund",
    defaultIconPath: null, isGlobal: false, sortOrder: 10,
    tenantOverride: null, propertyOverride: null,
    effectiveText: "Full refund", effectiveIconId: null, effectiveIconPath: null, source: "system",
  };
  const policy = {
    ...base, copyKey: "policy_language.refundable_language", portalName: "Refundable Language", valueType: "text",
  };
  const icon = {
    ...base, copyKey: "feature_section.icon_1", portalName: "Feature Icon 1", valueType: "icon",
    groupName: "Feature Section", defaultText: "", defaultIconPath: "/assets/icons/icons-simple/hammock.svg",
    effectiveText: null, sortOrder: 130,
  };
  const responses: Array<{ url: string; body: any }> = [];
  const api = {
    get: async (url: string) => {
      if (url === "/api/admin/icons") {
        return { items: [{ id: "icon-1", name: "Hammock", slug: "hammock", category: "general", is_global: 1, locationIds: [] }] };
      }
      return {
        definitions: [policy, icon],
        locations: [{ id: "catskills", name: "Catskills", slug: "catskills" }],
        selectedLocationId: "catskills",
      };
    },
    put: async (url: string, body: any) => {
      responses.push({ url, body });
      return { ok: true };
    },
  };

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act, cleanup, waitFor, within } = await import("@testing-library/react");
    const { pathToFileURL } = await import("node:url");
    const { WordsmithPanel } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);

    render(React.createElement(WordsmithPanel, { api }));
    await screen.findByText("Refundable Language", {}, { timeout: 15_000 });
    assert.ok(screen.getByText("Policy Language"));
    assert.ok(screen.getByText("Feature Section"));
    assert.ok(screen.getByText("Single line · 100 character limit"), "group limit comes from catalog metadata");

    // Reacquire live nodes before every interaction: under parallel-suite load
    // a captured node can be replaced by a re-render before events dispatch.
    const freshCard = (heading: string) => screen.getByText(heading).closest("article") as HTMLElement;
    const setFieldValue = async (heading: string, label: string, value: string) => {
      await waitFor(() => {
        const field = within(freshCard(heading)).getByLabelText(label) as HTMLInputElement | HTMLSelectElement;
        if (field.value !== value) fireEvent.change(field, { target: { value } });
        assert.equal(field.value, value);
      }, { timeout: 15_000 });
    };
    const clickSave = async (heading: string, name: string) => {
      await act(async () => {
        fireEvent.click(within(freshCard(heading)).getByRole("button", { name }));
      });
    };

    const tenantInput = within(freshCard("Refundable Language")).getByLabelText("Refundable Language tenant override") as HTMLInputElement;
    assert.equal(tenantInput.maxLength, 100, "input uses maxCharacters from the API response");
    await setFieldValue("Refundable Language", "Refundable Language tenant override", "New refund");
    assert.ok(await screen.findByText("10/100", {}, { timeout: 15_000 }));
    await clickSave("Refundable Language", "Save tenant");
    await waitFor(() => assert.equal(responses.length, 1), { timeout: 15_000 });
    assert.deepEqual(responses[0], {
      url: "/api/admin/app-copy/policy_language.refundable_language",
      body: { scope: "tenant", text: "New refund" },
    });

    await setFieldValue("Refundable Language", "Refundable Language property override", "Cats refund");
    await clickSave("Refundable Language", "Save property");
    await waitFor(() => assert.equal(responses.length, 2), { timeout: 15_000 });
    assert.deepEqual(responses[1], {
      url: "/api/admin/app-copy/policy_language.refundable_language",
      body: { scope: "property", locationId: "catskills", text: "Cats refund" },
    });

    await setFieldValue("Feature Icon 1", "Feature Icon 1 tenant icon", "icon-1");
    await clickSave("Feature Icon 1", "Save tenant");
    await waitFor(() => assert.equal(responses.length, 3), { timeout: 15_000 });
    assert.deepEqual(responses[2], {
      url: "/api/admin/app-copy/feature_section.icon_1",
      body: { scope: "tenant", iconId: "icon-1" },
    });
    cleanup();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
