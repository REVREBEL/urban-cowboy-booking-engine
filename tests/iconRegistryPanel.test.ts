import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";

/** Shared picker: filter controls must reach the API and status changes use the status endpoint. */
test("IconRegistryPanel filters the registry and retires an icon through the status endpoint", async () => {
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { url: "http://localhost" });
  globalThis.window = dom.window as any;
  globalThis.document = dom.window.document as any;
  globalThis.Node = dom.window.Node as any;
  globalThis.Element = dom.window.Element as any;
  globalThis.HTMLElement = dom.window.HTMLElement as any;
  globalThis.EventTarget = dom.window.EventTarget as any;
  globalThis.Event = dom.window.Event as any;
  globalThis.CustomEvent = dom.window.CustomEvent as any;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent as any;
  globalThis.NodeFilter = dom.window.NodeFilter as any;
  globalThis.DocumentFragment = dom.window.DocumentFragment as any;
  globalThis.HTMLFormElement = dom.window.HTMLFormElement as any;
  globalThis.HTMLSelectElement = dom.window.HTMLSelectElement as any;
  globalThis.HTMLElement.prototype.scrollIntoView = () => {};
  globalThis.MouseEvent = dom.window.MouseEvent as any;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;

  const path = (await import("node:path")).default;
  const esbuild = (await import("esbuild")).default;
  const tmpDir = "./tests/.tmp_test_icon_registry_panel";
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(
    `${tmpDir}/entry.ts`,
    `export { IconRegistryPanel } from "../../src/dashboard/IconRegistryPanel.tsx";\n`,
  );
  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });

  const icon = {
    id: "icon-1", name: "Copper Tub", slug: "copper-tub", category: "rooms", status: "active",
    is_global: 1, locationIds: [], linked_ids: {},
  };
  const gets: Array<{ path: string; params: Record<string, unknown> }> = [];
  const patches: Array<{ url: string; body: any }> = [];
  const posts: Array<{ url: string; body: any }> = [];
  let snapshotRefreshed = false;
  const api = {
    get: async (url: string, params: Record<string, unknown> = {}) => {
      gets.push({ path: url, params });
      if (url === "/api/admin/app-settings") return { items: [], locations: [] };
      return { items: [icon], categories: [{ id: "rooms", code: "rooms", name: "Rooms" }] };
    },
    post: async (url: string, body: any) => {
      posts.push({ url, body });
      return { ok: true };
    },
    patch: async (url: string, body: any) => {
      patches.push({ url, body });
      return { id: icon.id, status: body.status, snapshotRefreshed };
    },
  };

  try {
    const React = await import("react");
    const { render, screen, fireEvent, act, cleanup } = await import("@testing-library/react");
    const { pathToFileURL } = await import("node:url");
    const { IconRegistryPanel } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);

    render(React.createElement(IconRegistryPanel, { api }));
    const category = await screen.findByRole("combobox", { name: "Filter by category" });
    await act(async () => { fireEvent.keyDown(category, { key: "ArrowDown" }); });
    await act(async () => { fireEvent.click(await screen.findByRole("option", { name: "Rooms" })); });
    assert.ok(gets.some(call => call.path === "/api/admin/icons" && call.params.category === "rooms"));

    const status = screen.getByRole("combobox", { name: "Filter by status" });
    await act(async () => { fireEvent.keyDown(status, { key: "ArrowDown" }); });
    await act(async () => { fireEvent.click(await screen.findByRole("option", { name: "Inactive" })); });
    assert.ok(gets.some(call => call.path === "/api/admin/icons" && call.params.status === "inactive" && call.params.category === "rooms"));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retire" }));
    });
    assert.equal(patches.length, 1);
    assert.equal(patches[0].url, "/api/admin/icons/icon-1/status");
    assert.deepEqual(patches[0].body, { status: "inactive" });
    assert.ok(screen.getByText("Saved, but guest snapshot refresh failed. Guest values may be stale."), "stale snapshot warning should show");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry guest snapshot refresh" }));
    });
    assert.deepEqual(posts, [{ url: "/api/content/snapshots", body: { collection: "amenities" } }]);
    assert.equal(screen.queryByText("Saved, but guest snapshot refresh failed. Guest values may be stale."), null);
    cleanup();
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
