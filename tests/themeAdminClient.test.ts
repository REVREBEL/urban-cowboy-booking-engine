import assert from "node:assert/strict";
import test from "node:test";
import { DARK_TOKEN_NAMES, LIGHT_TOKEN_NAMES, validateThemePayload, type ThemePayload } from "../src/shared/theme-api.ts";
import {
  ThemeApiError,
  discardThemeDraft,
  listThemeRevisions,
  listThemes,
  publishTheme,
  restoreThemeRevision,
  saveThemeDraft,
} from "../admin-app/lib/theme-api-client.ts";
import { previewDocument } from "../admin-app/lib/theme-editor.ts";

function samplePayload(): ThemePayload {
  const light = Object.fromEntries(LIGHT_TOKEN_NAMES.map((name) =>
    [name, name === "--radius" ? "0rem" : name === "--spacing" ? "0.25rem" : name === "--tracking-normal" ? "0.02em" : "#123456"],
  ));
  const dark = Object.fromEntries(DARK_TOKEN_NAMES.map((name) =>
    [name, name === "--radius" ? "0rem" : "#abcdef"],
  ));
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

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return {
    calls,
    restore: () => { globalThis.fetch = previous; },
  };
}

test("theme editor client persists drafts, publishes and restores through the admin origin", async () => {
  const payload = samplePayload();
  const mock = mockFetch((url) => new Response(JSON.stringify(
    url.endsWith("/revisions?include=tokens")
      ? { revisions: [{ themeId: "theme_default", version: 3, actor: "admin", note: null, createdAt: "2026-01-01T00:00:00Z", tokens: payload }] }
      : url.endsWith("/draft")
        ? { theme: { id: "theme_default", tenantId: null, themeKey: "default", name: "Standard Theme", draftVersion: null, publishedVersion: 2, publishedAt: null } }
        : { theme: { id: "theme_default", tenantId: null, themeKey: "default", name: "Standard Theme", draftVersion: null, publishedVersion: 3, publishedAt: null }, version: 3 },
  ), { status: 200, headers: { "content-type": "application/json" } }));
  try {
    await saveThemeDraft("theme_default", payload, "Editor draft");
    await publishTheme("theme_default");
    await restoreThemeRevision("theme_default", 2, "Restore stable tokens");
    await discardThemeDraft("theme_default");
    const revisions = await listThemeRevisions("theme_default");
    assert.equal(revisions[0].tokens?.light["--primary"], "#123456");
  } finally {
    mock.restore();
  }

  assert.deepEqual(mock.calls.map((call) => `${call.init?.method ?? "GET"} ${call.url}`), [
    "PUT /api/themes/theme_default/draft",
    "POST /api/themes/theme_default/publish",
    "POST /api/themes/theme_default/rollback",
    "DELETE /api/themes/theme_default/draft",
    "GET /api/themes/theme_default/revisions?include=tokens",
  ]);
  const draftBody = JSON.parse(String(mock.calls[0].init?.body));
  assert.equal(draftBody.note, "Editor draft");
  assert.deepEqual(draftBody.light, payload.light);
  const rollbackBody = JSON.parse(String(mock.calls[2].init?.body));
  assert.equal(rollbackBody.version, 2);
  assert.equal(rollbackBody.note, "Restore stable tokens");
});

test("theme list and worker authorization errors surface the Worker's message", async () => {
  const ok = mockFetch(() => new Response(JSON.stringify({ themes: [] }), { status: 200 }));
  try {
    assert.deepEqual(await listThemes(), []);
  } finally {
    ok.restore();
  }

  const denied = mockFetch(() => new Response(JSON.stringify({
    error: { field: "auth", message: "system_admin_required" },
  }), { status: 403 }));
  try {
    await assert.rejects(
      () => publishTheme("theme_default"),
      (error: unknown) => error instanceof ThemeApiError
        && error.status === 403
        && error.field === "auth"
        && error.message === "system_admin_required",
    );
  } finally {
    denied.restore();
  }
});

test("preview markup is isolated and scoped to the edited theme", () => {
  const payload = samplePayload();
  const light = previewDocument(payload, "light", "Standard Theme <draft>");
  const dark = previewDocument(payload, "dark", "Standard Theme");
  assert.match(light, /^<!doctype html>/);
  assert.doesNotMatch(light, /<script/i);
  assert.doesNotMatch(light, /https?:\/\//i);
  assert.doesNotMatch(light, /<html class="dark">/);
  assert.match(dark, /<html class="dark">/);
  assert.match(light, /&lt;draft&gt;/);
  assert.match(light, /--primary: #123456;/);
  assert.match(dark, /--background: #abcdef;/);
});
