import assert from "node:assert/strict";
import test from "node:test";
import {
  DARK_TOKEN_NAMES,
  DIMENSION_KEYS,
  LIGHT_TOKEN_NAMES,
  validateThemePayload,
  type ThemePayload,
} from "../src/shared/theme-api.ts";
import type { AdminSession } from "../admin-app/lib/auth.ts";
import {
  DARK_TOKEN_GROUPS,
  LIGHT_TOKEN_GROUPS,
  exportThemeCss,
  exportThemeJson,
  parseThemeCss,
  parseThemeJson,
  themePermission,
} from "../admin-app/lib/theme-editor.ts";

function samplePayload(): ThemePayload {
  const light: Record<string, string> = {};
  for (const name of LIGHT_TOKEN_NAMES) {
    light[name] = name.startsWith("--font")
      ? "Uchen, serif"
      : name === "--tracking-normal"
        ? "0.02em"
        : name === "--radius"
          ? "0rem"
          : name === "--spacing"
            ? "0.25rem"
            : "#123456";
  }
  const dark: Record<string, string> = {};
  for (const name of DARK_TOKEN_NAMES) {
    dark[name] = name.startsWith("--font") ? "Uchen, serif" : "#abcdef";
  }
  const dimensions: Record<string, string> = {};
  for (const key of DIMENSION_KEYS) {
    if (key.startsWith("cardRadius") || key === "buttonRadius" || key === "inputRadius") {
      dimensions[key] = key === "cardRadiusMultiplier" ? "1" : "default";
    } else if (key === "border" || key === "buttonBorder" || key === "inputBorder") {
      dimensions[key] = "1px";
    } else {
      dimensions[key] = "2";
    }
  }
  return validateThemePayload({ light, dark, dimensions });
}

test("CSS export and import round-trip a complete theme payload", () => {
  const payload = samplePayload();
  const css = exportThemeCss(payload, "theme_test", 7);
  assert.match(css, /:root \{/);
  assert.match(css, /\.dark \{/);
  assert.deepEqual(parseThemeCss(css, payload), payload);
});

test("CSS import preserves keys that the stylesheet omits", () => {
  const payload = samplePayload();
  const partial = ":root { --background: #ffffff; }\n.dark { --background: #000000; }";
  const imported = parseThemeCss(partial, payload);
  assert.equal(imported.light["--background"], "#ffffff");
  assert.equal(imported.dark["--background"], "#000000");
  assert.equal(imported.light["--primary"], payload.light["--primary"]);
  assert.deepEqual(imported.dimensions, payload.dimensions);
});

test("CSS import decodes scaled radius and spacing dimensions", () => {
  const payload = samplePayload();
  payload.dimensions.cardRadiusMultiplier = "2";
  payload.dimensions.cardRadius = "none";
  payload.dimensions.padding = "9";
  const imported = parseThemeCss(exportThemeCss(payload), payload);
  assert.equal(imported.dimensions.cardRadius, "none");
  assert.equal(imported.dimensions.cardRadiusMultiplier, "2");
  assert.equal(imported.dimensions.padding, "9");
});

test("JSON import and export keep deterministic sorted maps", () => {
  const payload = samplePayload();
  const json = exportThemeJson(payload);
  assert.deepEqual(parseThemeJson(json, payload), payload);
  const firstKey = Object.keys(JSON.parse(json).light)[0];
  assert.equal(firstKey, [...LIGHT_TOKEN_NAMES].sort()[0]);
});

test("unknown CSS declarations are ignored and invalid JSON imports are rejected", () => {
  const payload = samplePayload();
  const imported = parseThemeCss(":root { --unknown: red; --background: #ffffff; }", payload);
  assert.equal(imported.light["--background"], "#ffffff");
  assert.equal((imported.light as Record<string, string>)["--unknown"], undefined);
  assert.throws(
    () => parseThemeJson('{"light":{"--background":"a;b"},"dark":{},"dimensions":{}}', payload),
    /CSS-breaking|missing required/i,
  );
});

test("editor token groups cover every canonical light and dark token exactly once", () => {
  for (const [names, groups] of [
    [LIGHT_TOKEN_NAMES, LIGHT_TOKEN_GROUPS],
    [DARK_TOKEN_NAMES, DARK_TOKEN_GROUPS],
  ] as const) {
    const grouped = groups.flatMap((group) => group.tokens);
    assert.equal(grouped.length, names.length);
    assert.deepEqual([...grouped].sort(), [...names].sort());
  }
});

test("system configuration permission is role-scoped", () => {
  const session = (systemRole?: string | null, tenantId: string | null = "urban-cowboy") =>
    ({ systemRole: systemRole ?? null, tenantId }) as unknown as AdminSession;
  assert.equal(themePermission(null), "none");
  assert.equal(themePermission(session()), "none");
  assert.equal(themePermission(session("system_support")), "read");
  assert.equal(themePermission(session("system_admin")), "manage");
});
