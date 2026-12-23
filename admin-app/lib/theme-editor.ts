/**
 * COW-190 (M3) — client-side helpers for the System Configuration theme editor.
 *
 * The payload and CSS contracts are imported from the shared modules so the
 * editor, the Worker write path and the public stylesheet serializer cannot
 * drift. Nothing here writes to D1: persistence always goes through the
 * /api/themes endpoints via the admin API proxy.
 */
import {
  DARK_TOKEN_NAMES,
  DIMENSION_KEYS,
  LIGHT_TOKEN_NAMES,
  validateThemePayload,
  type DimensionKey,
  type ThemePayload,
  type ThemeTokenMap,
} from "../../src/shared/theme-api.ts";
import {
  DIMENSION_CSS_PROPERTIES,
  serializeThemeCss,
} from "../../src/shared/theme-css.ts";
import type { AdminSession } from "./auth.ts";

export type ThemePermission = "manage" | "read" | "none";

/** UI visibility only. The Worker remains the authorization boundary. */
export function themePermission(session: AdminSession | null): ThemePermission {
  if (!session) return "none";
  if (session.systemRole === "system_admin") return "manage";
  if (session.systemRole === "system_support") return "read";
  return "none";
}

export interface TokenGroup {
  readonly label: string;
  readonly tokens: readonly string[];
}

export const LIGHT_TOKEN_GROUPS: readonly TokenGroup[] = [
  {
    label: "Surfaces & text",
    tokens: [
      "--background", "--foreground", "--card", "--card-foreground",
      "--popover", "--popover-foreground", "--muted", "--muted-foreground",
      "--secondary", "--secondary-foreground", "--accent", "--accent-foreground",
    ],
  },
  {
    label: "Actions & status",
    tokens: [
      "--primary", "--primary-foreground", "--destructive", "--destructive-foreground",
      "--border", "--input", "--ring",
    ],
  },
  {
    label: "Charts",
    tokens: ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5"],
  },
  {
    label: "Sidebar",
    tokens: [
      "--sidebar", "--sidebar-foreground", "--sidebar-primary",
      "--sidebar-primary-foreground", "--sidebar-accent", "--sidebar-accent-foreground",
      "--sidebar-border", "--sidebar-ring",
    ],
  },
  {
    label: "Typography & shape",
    tokens: [
      "--font-display", "--font-sans", "--font-serif", "--font-mono",
      "--tracking-normal", "--radius", "--spacing",
    ],
  },
  {
    label: "Shadows",
    tokens: [
      "--shadow-x", "--shadow-y", "--shadow-blur", "--shadow-spread",
      "--shadow-opacity", "--shadow-color", "--shadow-2xs", "--shadow-xs",
      "--shadow-sm", "--shadow", "--shadow-md", "--shadow-lg", "--shadow-xl",
      "--shadow-2xl",
    ],
  },
];

export const DARK_TOKEN_GROUPS: readonly TokenGroup[] = LIGHT_TOKEN_GROUPS.map((group) => ({
  label: group.label,
  tokens: group.tokens.filter((token) => (DARK_TOKEN_NAMES as readonly string[]).includes(token)),
})).filter((group) => group.tokens.length > 0);

/** Font tokens are shared by both modes in the editor. */
export const TYPOGRAPHY_TOKENS: readonly string[] = [
  "--font-display", "--font-sans", "--font-serif", "--font-mono",
];

export interface DimensionField {
  readonly key: DimensionKey;
  readonly label: string;
  readonly hint: string;
}

export const DIMENSION_FIELDS: readonly DimensionField[] = [
  { key: "height", label: "Control height", hint: "Spacing multiple, e.g. 10" },
  { key: "controlPy", label: "Control vertical padding", hint: "Spacing multiple, e.g. 2" },
  { key: "listHover", label: "List hover multiplier", hint: "Number, e.g. 2" },
  { key: "padding", label: "Card padding", hint: "Spacing multiple, e.g. 9" },
  { key: "cardRadius", label: "Card radius", hint: "default, none, full or a radius name" },
  { key: "cardRadiusMultiplier", label: "Card radius multiplier", hint: "Number, e.g. 1" },
  { key: "border", label: "Card border width", hint: "CSS length, e.g. 1px" },
  { key: "buttonPadding", label: "Button padding", hint: "Spacing multiple, e.g. 4" },
  { key: "buttonRadius", label: "Button radius", hint: "default, none, full or a radius name" },
  { key: "buttonBorder", label: "Button border width", hint: "CSS length, e.g. 1px" },
  { key: "inputPadding", label: "Input padding", hint: "Spacing multiple, e.g. 3" },
  { key: "inputRadius", label: "Input radius", hint: "default, none, full or a radius name" },
  { key: "inputBorder", label: "Input border width", hint: "CSS length, e.g. 1px" },
];

export function clonePayload(payload: ThemePayload): ThemePayload {
  return {
    light: { ...payload.light },
    dark: { ...payload.dark },
    dimensions: { ...payload.dimensions },
  };
}

export function tokenLabel(name: string): string {
  return name.replace(/^--/, "").replace(/-/g, " ");
}

/** Deterministic CSS through the exact same serializer the public endpoint uses. */
export function exportThemeCss(payload: ThemePayload, themeId = "preview", version = 0): string {
  return serializeThemeCss({
    themeId,
    tenantId: "preview",
    version,
    light: payload.light,
    dark: payload.dark,
    dimensions: payload.dimensions,
  });
}

export function exportThemeJson(payload: ThemePayload): string {
  const validated = validateThemePayload(payload);
  const sorted = (map: ThemeTokenMap): ThemeTokenMap => {
    const out: ThemeTokenMap = {};
    for (const key of Object.keys(map).sort()) out[key] = map[key];
    return out;
  };
  return `${JSON.stringify({
    light: sorted(validated.light),
    dark: sorted(validated.dark),
    dimensions: sorted(validated.dimensions),
  }, null, 2)}\n`;
}

function findBlock(css: string, selector: string): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(^|[\\s,}])${escaped}\\s*\\{`).exec(clean);
  if (!match) return "";
  const open = clean.indexOf("{", match.index + match[0].length - 1);
  if (open < 0) return "";
  let depth = 0;
  for (let i = open; i < clean.length; i += 1) {
    if (clean[i] === "{") depth += 1;
    else if (clean[i] === "}") {
      depth -= 1;
      if (depth === 0) return clean.slice(open + 1, i);
    }
  }
  return "";
}

function declarations(block: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const statement of block.split(";")) {
    const separator = statement.indexOf(":");
    if (separator < 0) continue;
    const name = statement.slice(0, separator).trim();
    const value = statement.slice(separator + 1).trim();
    if (name && value) result.set(name, value);
  }
  return result;
}

const CSS_PROPERTY_TO_DIMENSION: Readonly<Record<string, DimensionKey>> = Object.freeze(
  Object.fromEntries(
    Object.entries(DIMENSION_CSS_PROPERTIES)
      .map(([key, property]) => [property, key as DimensionKey])
      .filter((entry): entry is [string, DimensionKey] => typeof entry[0] === "string"),
  ),
);

function parseRadius(value: string): { radius: string; multiplier?: string } {
  const scaled = /^calc\(\s*var\(--radius(?:-([^)]+))?\)\s*\*\s*([\d.]+)\s*\)$/.exec(value);
  if (scaled) return { radius: scaled[1] ?? "default", multiplier: scaled[2] };
  if (value === "var(--radius)") return { radius: "default" };
  const named = /^var\(--radius-([^)]+)\)$/.exec(value);
  if (named) return { radius: named[1] };
  if (value === "9999px") return { radius: "full" };
  if (value === "0px") return { radius: "none" };
  return { radius: value };
}

function parseSpacingMultiple(value: string): string {
  const calc = /^calc\(\s*var\(--spacing\)\s*\*\s*([\d.]+)\s*\)$/.exec(value);
  if (calc) return calc[1];
  const pixels = /^([\d.]+)px$/.exec(value);
  if (pixels) return String(Number(pixels[1]) / 4);
  return value;
}

/**
 * Import a stylesheet into a full payload. Keys absent from the CSS keep their
 * value from `base`; the result is validated with the write-path rules before
 * it reaches the editor, so an import can never create an invalid payload.
 */
export function parseThemeCss(css: string, base: ThemePayload): ThemePayload {
  const root = declarations(findBlock(css, ":root"));
  const dark = declarations(findBlock(css, ".dark"));

  const light: ThemeTokenMap = { ...base.light };
  for (const name of LIGHT_TOKEN_NAMES) {
    const value = root.get(name);
    if (value !== undefined) light[name] = value;
  }
  const darkMap: ThemeTokenMap = { ...base.dark };
  for (const name of DARK_TOKEN_NAMES) {
    const value = dark.get(name);
    if (value !== undefined) darkMap[name] = value;
  }

  const dimensions: ThemeTokenMap = { ...base.dimensions };
  for (const [property, key] of Object.entries(CSS_PROPERTY_TO_DIMENSION)) {
    const value = root.get(property);
    if (value === undefined) continue;
    if (key === "cardRadius") {
      const parsed = parseRadius(value);
      dimensions.cardRadius = parsed.radius;
      if (parsed.multiplier !== undefined) dimensions.cardRadiusMultiplier = parsed.multiplier;
      continue;
    }
    if (key === "buttonRadius" || key === "inputRadius") {
      dimensions[key] = parseRadius(value).radius;
      continue;
    }
    if (key === "height" || key === "controlPy" || key === "padding" ||
        key === "buttonPadding" || key === "inputPadding") {
      dimensions[key] = parseSpacingMultiple(value);
      continue;
    }
    dimensions[key] = value;
  }

  return validateThemePayload({ light, dark: darkMap, dimensions });
}

export function parseThemeJson(text: string, base: ThemePayload): ThemePayload {
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Theme JSON must be an object with light, dark and dimensions maps.");
  }
  const value = parsed as Record<string, unknown>;
  return validateThemePayload({
    light: value.light ?? base.light,
    dark: value.dark ?? base.dark,
    dimensions: value.dimensions ?? base.dimensions,
  });
}

export function downloadTextFile(filename: string, contents: string, mimeType: string): void {
  const blob = new Blob([contents], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** A sandboxed preview renders only static markup and the generated stylesheet. */
export function previewDocument(payload: ThemePayload, mode: "light" | "dark", name: string): string {
  const css = exportThemeCss(payload, "preview", 0);
  const title = name.replace(/[<>&"]/g, (character) => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;",
  })[character] ?? character);
  const rootClass = mode === "dark" ? ' class="dark"' : "";
  return `<!doctype html>
<html${rootClass}>
<head><meta charset="utf-8"><style>
${css}
html,body{margin:0;padding:0;background:var(--background);color:var(--foreground);font-family:var(--font-sans);}
body{padding:20px;}
.preview-grid{display:grid;gap:14px;}
.preview-card{background:var(--card);color:var(--card-foreground);border:var(--ap-card-border-width) solid var(--border);border-radius:var(--ap-card-radius);padding:var(--ap-card-padding);}
.preview-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
.preview-button{border-radius:var(--ap-button-radius);border:var(--ap-button-border-width) solid transparent;padding:var(--ap-button-padding);font-family:var(--font-serif);cursor:default;}
.preview-input{border-radius:var(--ap-input-radius);border:var(--ap-input-border-width) solid var(--input);background:var(--background);color:var(--foreground);padding:var(--ap-input-padding);min-width:160px;}
.preview-chip{border-radius:var(--radius);padding:4px 8px;background:var(--muted);color:var(--muted-foreground);}
.preview-heading{font-family:var(--font-display);font-size:22px;margin:0 0 4px;}
.preview-caption{font-family:var(--font-mono);color:var(--muted-foreground);font-size:12px;}
.preview-chart{display:flex;height:36px;gap:4px;align-items:end;}
.preview-chart span{flex:1;border-radius:var(--radius);}
</style></head>
<body><div class="preview-grid">
  <div class="preview-card">
    <h1 class="preview-heading">${title}</h1>
    <p class="preview-caption">${mode} mode · isolated theme preview</p>
    <div class="preview-row">
      <span class="preview-button" style="background:var(--primary);color:var(--primary-foreground)">Primary</span>
      <span class="preview-button" style="background:var(--secondary);color:var(--secondary-foreground)">Secondary</span>
      <span class="preview-button" style="background:var(--accent);color:var(--accent-foreground)">Accent</span>
      <span class="preview-button" style="background:var(--destructive);color:var(--destructive-foreground)">Destructive</span>
      <span class="preview-button" style="background:var(--background);color:var(--foreground);border-color:var(--input)">Outline</span>
    </div>
  </div>
  <div class="preview-card">
    <div class="preview-row"><input class="preview-input" value="Guest notes" aria-label="Preview input" readonly><span class="preview-chip">Published token</span></div>
    <div class="preview-chart" aria-hidden="true">
      <span style="height:60%;background:var(--chart-1)"></span>
      <span style="height:90%;background:var(--chart-2)"></span>
      <span style="height:45%;background:var(--chart-3)"></span>
      <span style="height:75%;background:var(--chart-4)"></span>
      <span style="height:55%;background:var(--chart-5)"></span>
    </div>
  </div>
</div></body></html>`;
}

export { DIMENSION_KEYS, LIGHT_TOKEN_NAMES, DARK_TOKEN_NAMES };
