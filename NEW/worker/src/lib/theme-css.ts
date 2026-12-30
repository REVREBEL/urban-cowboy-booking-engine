import type { Env } from "../types/env.ts";

const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
const TOKEN_NAME_PATTERN = /^--[a-z0-9][a-z0-9-]*$/;
const CSS_CACHE_CONTROL = "public, max-age=0, must-revalidate";

function errorResponse(status: number, error: string, message: string): Response {
  return new Response(JSON.stringify({ error, message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function isValidHostname(hostname: string): boolean {
  return Boolean(hostname) && hostname.length <= 253 && HOSTNAME_PATTERN.test(hostname);
}

function parseTokenMap(raw: string): Record<string, string> {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (TOKEN_NAME_PATTERN.test(key) && typeof value === "string" && value.trim()) {
        const cleaned = value.trim();
        if (!/[;{}\n\r<>]/.test(cleaned)) out[key] = cleaned;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function serializeBlock(selector: string, tokens: Record<string, string>): string {
  const entries = Object.entries(tokens).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) return "";
  return `${selector} {\n${entries.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`;
}

function serializeThemeCss(input: {
  themeId: string;
  version: number;
  light: Record<string, string>;
  dark: Record<string, string>;
  dimensions: Record<string, string>;
}): string {
  const header = `/* Urban Cowboy published theme ${input.themeId} v${input.version} */`;
  const rootTokens = { ...input.light, ...input.dimensions };
  const blocks = [
    header,
    serializeBlock(":root", rootTokens),
    serializeBlock(".dark", input.dark),
  ].filter(Boolean);
  return `${blocks.join("\n\n")}\n`;
}

async function computeEtag(themeId: string, version: number, css: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(css));
  const hex = Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  return `"${themeId}-v${version}-${hex}"`;
}

/**
 * Resolves the trusted request `URL.hostname` (never query params or forwarded headers)
 * through `tenant_hostnames` -> `effective_custom_themes` and emits theme CSS.
 */
export async function serveThemeCss(request: Request, env: Env): Promise<Response> {
  const hostname = new URL(request.url).hostname.toLowerCase();
  if (!isValidHostname(hostname)) {
    return errorResponse(400, "invalid_hostname", "Invalid request hostname.");
  }
  if (!env.DB) {
    return errorResponse(503, "d1_not_configured", "D1 not configured.");
  }

  let hostRow: { tenant_id?: unknown } | null;
  try {
    hostRow = await env.DB.prepare(
      "SELECT tenant_id FROM tenant_hostnames WHERE hostname = ?1 COLLATE NOCASE",
    )
      .bind(hostname)
      .first();
  } catch {
    return errorResponse(503, "d1_unavailable", "Hostname lookup failed.");
  }
  if (!hostRow) return errorResponse(404, "hostname_not_found", "Unknown hostname.");

  const tenantId = String(hostRow.tenant_id);
  let effective: {
    theme_id?: unknown;
    theme_tenant_id?: unknown;
    version?: unknown;
    light_tokens_json?: unknown;
    dark_tokens_json?: unknown;
    dimensions_json?: unknown;
  } | null;

  try {
    effective = await env.DB.prepare(
      `SELECT theme_id, theme_tenant_id, version, light_tokens_json, dark_tokens_json, dimensions_json
         FROM effective_custom_themes
        WHERE tenant_id = ?1`,
    )
      .bind(tenantId)
      .first();
  } catch {
    return errorResponse(503, "d1_unavailable", "Theme lookup failed.");
  }
  if (!effective) {
    return errorResponse(404, "theme_not_found", "No published theme for this tenant.");
  }

  const themeId = String(effective.theme_id);
  const version = Number(effective.version);
  const source = effective.theme_tenant_id == null ? "default" : "custom";
  const css = serializeThemeCss({
    themeId,
    version,
    light: parseTokenMap(String(effective.light_tokens_json ?? "{}")),
    dark: parseTokenMap(String(effective.dark_tokens_json ?? "{}")),
    dimensions: parseTokenMap(String(effective.dimensions_json ?? "{}")),
  });
  const etag = await computeEtag(themeId, version, css);
  const headers = {
    "Content-Type": "text/css; charset=utf-8",
    "Cache-Control": CSS_CACHE_CONTROL,
    ETag: etag,
    "X-Theme-Source": source,
    "X-Theme-Version": String(version),
  };
  if (request.headers.get("If-None-Match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(css, { status: 200, headers });
}
