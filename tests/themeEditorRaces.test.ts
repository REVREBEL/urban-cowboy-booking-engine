// COW-190 review follow-up: deterministic coverage for theme editor races.
// - P1: a post-mutation refresh must never restore a previously selected theme.
// - P2: editor inputs and theme switching are locked while a mutation/refresh runs.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import {
  LIGHT_TOKEN_NAMES,
  DARK_TOKEN_NAMES,
  validateThemePayload,
  type ThemeDetail,
  type ThemePayload,
  type ThemeSummary,
} from "../src/shared/theme-api.ts";
import { PendingLoadTracker, ThemeSelectionCoordinator } from "../admin-app/lib/theme-editor-coordinator.ts";

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function samplePayload(background: string): ThemePayload {
  const light = Object.fromEntries(LIGHT_TOKEN_NAMES.map((name) => [
    name,
    name === "--background" ? background
      : name === "--radius" ? "0rem"
        : name === "--spacing" ? "0.25rem"
          : name === "--tracking-normal" ? "0.02em"
            : "#123456",
  ]));
  const dark = Object.fromEntries(DARK_TOKEN_NAMES.map((name) => [
    name,
    name === "--radius" ? "0rem" : "#abcdef",
  ]));
  return validateThemePayload({
    light,
    dark,
    dimensions: {
      height: "10", controlPy: "2", listHover: "2", padding: "9",
      cardRadius: "default", cardRadiusMultiplier: "1", border: "1px",
      buttonPadding: "4", buttonRadius: "default", buttonBorder: "1px",
      inputPadding: "3", inputRadius: "default", inputBorder: "1px",
    },
  });
}

function themeSummary(id: string, name: string): ThemeSummary {
  return {
    id, name, themeKey: id, tenantId: null,
    draftVersion: null, publishedVersion: 1, publishedAt: null,
  };
}

function themeDetail(id: string, name: string, payload: ThemePayload): ThemeDetail {
  return {
    ...themeSummary(id, name),
    light: payload.light, dark: payload.dark, dimensions: payload.dimensions,
    draftLight: null, draftDark: null, draftDimensions: null,
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

test("coordinator: a late detail load cannot commit after a newer selection", () => {
  const coordinator = new ThemeSelectionCoordinator();
  coordinator.select("A");
  const a = coordinator.beginDetail("A");
  coordinator.select("B");
  const b = coordinator.beginDetail("B");
  assert.equal(a(), false, "superseded load for A must not commit");
  assert.equal(b(), true, "current load for B may commit");
});

test("coordinator P1: refresh skips when the selection changed before it starts", async () => {
  const coordinator = new ThemeSelectionCoordinator();
  coordinator.select("A");
  coordinator.beginDetail("A");
  coordinator.select("B"); // user switches to B while A's mutation is pending
  coordinator.beginDetail("B");
  let loads = 0;
  const started = await coordinator.refresh("A", async () => {}, async () => { loads += 1; });
  assert.equal(started, false);
  assert.equal(loads, 0, "A's refresh must not load A after B was selected");
  assert.equal(coordinator.currentId, "B");
});

test("coordinator P1: refresh skips when the selection changes during its list request", async () => {
  const coordinator = new ThemeSelectionCoordinator();
  coordinator.select("A");
  coordinator.beginDetail("A");
  const list = deferred<void>();
  let loads = 0;
  const refresh = coordinator.refresh("A", () => list.promise, async () => { loads += 1; });

  coordinator.select("B");
  const bGuard = coordinator.beginDetail("B"); // B's detail load resolves first
  assert.equal(bGuard(), true);
  list.resolve(undefined); // A's refresh resolves afterwards
  assert.equal(await refresh, false);
  assert.equal(loads, 0, "stale refresh must not start a detail load");
  assert.equal(coordinator.currentId, "B");
});

test("coordinator: refresh still loads the action theme when selection is unchanged", async () => {
  const coordinator = new ThemeSelectionCoordinator();
  coordinator.select("A");
  coordinator.beginDetail("A");
  let loads = 0;
  let committed = false;
  const started = await coordinator.refresh(
    "A",
    async () => {},
    async (isCurrent) => { loads += 1; committed = isCurrent(); },
  );
  assert.equal(started, true);
  assert.equal(loads, 1);
  assert.equal(committed, true);
});

test("tracker: overlapping loads stay locked until the last one settles", () => {
  const changes: boolean[] = [];
  const tracker = new PendingLoadTracker((active) => { changes.push(active); });
  tracker.begin();
  tracker.begin();
  assert.equal(tracker.active, true);
  tracker.end(); // a superseded load settles first
  assert.equal(tracker.active, true, "a stale load must not unlock a pending load");
  tracker.end();
  assert.equal(tracker.active, false, "the last load releases the lock");
  assert.deepEqual(changes, [true, true, false]);
});

test("tracker: a superseded load with no replacement cannot deadlock the editor", () => {
  let active: boolean | null = null;
  const tracker = new PendingLoadTracker((value) => { active = value; });
  tracker.begin();
  tracker.end();
  assert.equal(active, false);
});

test("CustomThemesPanel P2: inputs and theme switching are locked during save and refresh", async () => {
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
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0) as unknown as number) as any;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as any;
  globalThis.MutationObserver = dom.window.MutationObserver as any;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;

  const path = (await import("node:path")).default;
  const esbuild = (await import("esbuild")).default;
  const tmpDir = "./tests/.tmp_test_theme_editor_races";
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(
    `${tmpDir}/entry.ts`,
    `export { CustomThemesPanel } from "../../admin-app/components/themes/custom/CustomThemesPanel.tsx";\n`,
  );
  esbuild.buildSync({
    entryPoints: [`${tmpDir}/entry.ts`],
    outfile: `${tmpDir}/bundle.js`,
    bundle: true,
    format: "esm",
    packages: "external",
    jsx: "automatic",
  });

  const previousFetch = globalThis.fetch;
  try {
    const React = await import("react");
    const { render, screen, fireEvent, act, cleanup } = await import("@testing-library/react");
    const { pathToFileURL } = await import("node:url");
    const { CustomThemesPanel } = await import(pathToFileURL(path.resolve(tmpDir, "bundle.js")).href);

    const summary = themeSummary("theme_a", "Theme A");
    let saved = samplePayload("#111111");
    const save = deferred<Response>();
    let draftBody: unknown = null;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/themes" && method === "GET") {
        return jsonResponse({ themes: [summary] });
      }
      if (url === "/api/themes/theme_a" && method === "GET") {
        return jsonResponse({ theme: themeDetail("theme_a", "Theme A", saved) });
      }
      if (url === "/api/themes/theme_a/revisions?include=tokens") {
        return jsonResponse({ revisions: [] });
      }
      if (url === "/api/themes/theme_a/draft" && method === "PUT") {
        draftBody = JSON.parse(String(init?.body));
        return save.promise;
      }
      throw new Error(`Unexpected ${method} ${url}`);
    }) as typeof fetch;

    render(React.createElement(CustomThemesPanel, { permission: "manage" }));
    const background = (await screen.findByLabelText("--background")) as HTMLInputElement;
    assert.equal(background.value, "#111111");
    assert.equal(background.disabled, false);

    await act(async () => {
      fireEvent.change(background, { target: { value: "#999999" } });
    });
    const saveDraft = screen.getByRole("button", { name: "Save Draft" }) as HTMLButtonElement;
    assert.equal(saveDraft.disabled, false, "a dirty payload enables Save Draft");

    await act(async () => { fireEvent.click(saveDraft); });
    assert.deepEqual(
      (draftBody as { light: Record<string, string> }).light["--background"],
      "#999999",
      "save must carry the edit made before the request",
    );
    const themeA = screen.getByRole("button", { name: /Theme A/ }) as HTMLButtonElement;
    assert.equal(themeA.disabled, true, "theme switching is locked while the save is pending");
    assert.equal((screen.getByLabelText("--background") as HTMLInputElement).closest("fieldset")?.disabled, true, "token fields are locked during save");
    assert.equal((screen.getByLabelText("Revision note") as HTMLInputElement).disabled, true);

    saved = samplePayload("#999999"); // simulate the Worker persisting the draft
    await act(async () => { save.resolve(jsonResponse({ theme: summary, version: 2 })); });
    await screen.findByText(/Draft revision 2 saved/);

    assert.equal((screen.getByLabelText("--background") as HTMLInputElement).closest("fieldset")?.disabled, false, "editor unlocks after refresh");
    assert.equal((screen.getByLabelText("--background") as HTMLInputElement).value, "#999999");
    assert.equal((screen.getByRole("button", { name: /Theme A/ }) as HTMLButtonElement).disabled, false);

    cleanup();
  } finally {
    globalThis.fetch = previousFetch;
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
