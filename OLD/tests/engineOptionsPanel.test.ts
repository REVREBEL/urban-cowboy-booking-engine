import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";

/** Rendered regression: a tenant save must refresh inheriting property controls. */
test("EngineOptionsPanel: tenant save updates an inheriting property state", async () => {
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
  const tmpDir = "./tests/.tmp_test_engine_options_panel";
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(
    `${tmpDir}/entry.ts`,
    `export { EngineOptionsPanel } from "../../src/dashboard/EngineOptionsPanel.tsx";\n`,
  );
  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
    alias: {
      "@/shared/engine-options": path.resolve("src/shared/engine-options.ts"),
      "@/components/ui/Button": path.resolve("src/components/ui/Button.tsx"),
      "@/lib/utils": path.resolve("src/lib/utils.ts"),
    },
  });

  const patches: any[] = [];
  const state = {
    configured: false, value: false, source: "system", enabled: true,
  };
  const payload = {
    definitions: [{
      settingKey: "booking.member_rates", groupName: "Rates", portalName: "Member Rates",
      description: "Enable member rates", valueType: "boolean", defaultValue: false, isGlobal: false,
      tenant: { ...state },
      properties: { catskills: { ...state } },
    }],
    locations: [{ id: "catskills", slug: "catskills", name: "Catskills" }],
    rateCardsEnabled: false,
  };
  const api = {
    get: async () => payload,
    patch: async (_url: string, body: any) => {
      patches.push(body);
      return { settingKey: body.settingKey, value: body.value, source: "tenant" };
    },
  };

  try {
    const React = await import("react");
    const { render, screen, within, fireEvent, act, cleanup } = await import("@testing-library/react");
    const { pathToFileURL } = await import("node:url");
    const { EngineOptionsPanel } = await import(
      pathToFileURL(path.resolve(tmpDir, "bundle.js")).href
    );

    render(React.createElement(EngineOptionsPanel, { api }));
    const scope = (await screen.findByLabelText("Member Rates scope")) as HTMLSelectElement;
    const initialGroup = screen.getByRole("group", { name: "Member Rates on or off" });
    assert.equal(within(initialGroup).queryByRole("button", { name: "On" })?.getAttribute("aria-pressed"), null);

    await act(async () => {
      fireEvent.click(within(initialGroup).getByRole("button", { name: "On" }));
    });
    assert.equal(patches.length, 1);
    assert.equal(patches[0].locationId, undefined, "tenant save must not carry a locationId");

    // Switch to a property that had no explicit override. It must show the
    // newly saved tenant value, not the initial API snapshot.
    await act(async () => {
      fireEvent.change(scope, { target: { value: "catskills" } });
    });
    assert.equal(screen.queryByRole("group", { name: "Member Rates on or off" }), null);
    const checkbox = screen.getByRole("checkbox", { name: "Member Rates" }) as HTMLInputElement;
    assert.equal(checkbox.checked, true, "inheriting property must reflect the new tenant value");
    cleanup();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
