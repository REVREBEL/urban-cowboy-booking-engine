// COW-159 Wordsmith panel: definitions render by group, the policy field is
// single-line with a live 75-character count, and writes carry the chosen scope.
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
    groupName: "Policy Language", description: "Guest copy", defaultText: "Full refund",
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
    await screen.findByText("Refundable Language");
    assert.ok(screen.getByText("Policy Language"));
    assert.ok(screen.getByText("Feature Section"));

    const policyCard = screen.getByText("Refundable Language").closest("article") as HTMLElement;
    const tenantInput = within(policyCard).getByLabelText("Refundable Language tenant override") as HTMLInputElement;
    assert.equal(tenantInput.maxLength, 75);
    await act(async () => { fireEvent.change(tenantInput, { target: { value: "New refund" } }); });
    assert.ok(within(policyCard).getByText("10/75"));
    await act(async () => { fireEvent.click(within(policyCard).getByRole("button", { name: "Save tenant" })); });
    await waitFor(() => assert.equal(responses.length, 1));
    assert.deepEqual(responses[0], {
      url: "/api/admin/app-copy/policy_language.refundable_language",
      body: { scope: "tenant", text: "New refund" },
    });

    const propertyInput = within(policyCard).getByLabelText("Refundable Language property override") as HTMLInputElement;
    await act(async () => { fireEvent.change(propertyInput, { target: { value: "Cats refund" } }); });
    await act(async () => { fireEvent.click(within(policyCard).getByRole("button", { name: "Save property" })); });
    await waitFor(() => assert.equal(responses.length, 2));
    assert.deepEqual(responses[1], {
      url: "/api/admin/app-copy/policy_language.refundable_language",
      body: { scope: "property", locationId: "catskills", text: "Cats refund" },
    });

    const iconCard = screen.getByText("Feature Icon 1").closest("article") as HTMLElement;
    const iconSelect = within(iconCard).getByLabelText("Feature Icon 1 tenant icon") as HTMLSelectElement;
    await act(async () => { fireEvent.change(iconSelect, { target: { value: "icon-1" } }); });
    await act(async () => { fireEvent.click(within(iconCard).getByRole("button", { name: "Save tenant" })); });
    await waitFor(() => assert.equal(responses.length, 3));
    assert.deepEqual(responses[2], {
      url: "/api/admin/app-copy/feature_section.icon_1",
      body: { scope: "tenant", iconId: "icon-1" },
    });
    cleanup();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
