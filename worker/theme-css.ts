/**
 * COW-189 (M2) — public per-hostname theme stylesheet.
 *
 * GET /api/theme.css resolves the *trusted* request hostname (URL.hostname only:
 * never a query parameter or a forwarded header) to a tenant through
 * `tenant_hostnames`, then to the published custom-or-default revision exposed
 * by the `effective_custom_themes` D1 view. Drafts are never read here.
 *
 * Caching is two-tier:
 *   L1 — module memory keyed by hostname (synchronous, isolated per Worker).
 *   L2 — optional Cloudflare Cache API using deterministic synthetic URLs.
 *        A per-hostname "current pointer" carries the live revision stamp and
 *        the stylesheet itself is stored under `<hostname>/<themeId>/<version>`.
 * On a fresh L1 hit no D1 query is issued at all. Every `caches` access is
 * guarded so this module also runs under `node --test`, where `caches` is
 * undefined and the memory tier is the only tier.
 *
 * The serializer, cache envelope and TTL live in `src/shared/theme-css.ts`.
 * This module deliberately imports nothing from `worker/theme-api.ts`, so the
 * publish/rollback invalidation hook cannot create an import cycle.
 */

import { type Env } from "./mews/_lib.ts";
import { getDb } from "./d1.ts";
import { parseTokenMap } from "../src/shared/theme-api.ts";
import {
  THEME_CSS_CACHE_TTL_SECONDS,
  themeCssCacheKey,
  serializeThemeCss,
  type CachedThemeCss,
  type ThemeCssSource,
} from "../src/shared/theme-css.ts";

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

export interface ThemeCssCtx {
  request: Request;
  env: Env;
  waitUntil: (p: Promise<unknown>) => void;
}

/** The only theme identity allowed to own a NULL tenant_id (migration 0033). */
const DEFAULT_THEME_ID = "theme_default";

// A publish cannot invalidate a visitor's browser cache, so the public URL must
// be revalidated on every use instead of being served from a long max-age (or
// stale-while-revalidate) window. Worker L1/L2 caching keeps origin lookups
// cheap; unchanged themes still answer the revalidation with a cheap 304.
const CSS_CACHE_CONTROL = "public, max-age=0, must-revalidate";

// Mirrors the tenant_hostnames CHECK in migrations/0033_add_sys_theme.sql:
// lowercase a-z0-9.-, no leading/trailing dot, no "..", no leading/trailing
// hyphen, and no ".-" / "-." adjacency. Each label must start and end with an
// alphanumeric character; the length bound is checked separately.
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

interface L2Pointer {
  readonly themeId: string;
  readonly version: number;
}

// ---------------------------------------------------------------------------
// L1 — synchronous in-memory cache keyed by hostname
// ---------------------------------------------------------------------------

const memoryCache = new Map<string, CachedThemeCss>();

/** Test-only reset so module state never leaks between acceptance cases. */
export function clearThemeCssCache(): void {
  memoryCache.clear();
}

function isFresh(entry: CachedThemeCss, now: number = Date.now()): boolean {
  return now - entry.cachedAt >= 0 && now - entry.cachedAt < THEME_CSS_CACHE_TTL_SECONDS * 1000;
}

// ---------------------------------------------------------------------------
// L2 — guarded Cloudflare Cache API
// ---------------------------------------------------------------------------

const L2_ORIGIN = "https://theme-css.internal";

function l2Cache(): Cache | null {
  return typeof caches !== "undefined" && typeof caches.default !== "undefined"
    ? caches.default
    : null;
}

function pointerRequest(hostname: string): Request {
  return new Request(`${L2_ORIGIN}/${hostname}/current.json`);
}

function cssRequest(hostname: string, themeId: string, version: number): Request {
  return new Request(
    `${L2_ORIGIN}/${hostname}/${encodeURIComponent(themeId)}/${version}.css`,
  );
}

async function l2Read<T>(cache: Cache, request: Request): Promise<T | null> {
  try {
    const response = await cache.match(request);
    if (!response || !response.ok) return null;
    return JSON.parse(await response.text()) as T;
  } catch {
    return null;
  }
}

function l2Write(cache: Cache, request: Request, payload: unknown): Promise<void> {
  return cache.put(request, new Response(JSON.stringify(payload), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${THEME_CSS_CACHE_TTL_SECONDS}`,
    },
  }));
}

async function l2Delete(cache: Cache, request: Request): Promise<void> {
  try {
    await cache.delete(request);
  } catch {
    // A failed cache delete must never fail a publish/rollback.
  }
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function themeSource(themeId: string): "custom" | "default" {
  // The unique index on custom_themes(theme_key) WHERE tenant_id IS NULL makes
  // `theme_default` the only theme whose view `theme_tenant_id` is NULL.
  return themeId === DEFAULT_THEME_ID ? "default" : "custom";
}

function cssResponse(
  entry: CachedThemeCss,
  request: Request,
  sourceOverride?: "custom" | "default",
): Response {
  // Revision-stamped validator: a browser revalidation resolves to a 304 only
  // while it still holds the exact published revision served by this Worker.
  const etag = `"${entry.themeId}:${entry.version}"`;
  const headers: Record<string, string> = {
    "Cache-Control": CSS_CACHE_CONTROL,
    ETag: etag,
    "x-theme-id": entry.themeId,
    "x-theme-version": String(entry.version),
    "x-theme-tenant-id": entry.tenantId ?? "",
    "x-theme-source": sourceOverride ?? themeSource(entry.themeId),
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  headers["Content-Type"] = "text/css; charset=utf-8";
  return new Response(entry.css, { status: 200, headers });
}

// ---------------------------------------------------------------------------
// Hostname trust boundary
// ---------------------------------------------------------------------------

function isValidHostname(hostname: string): boolean {
  return hostname.length >= 1
    && hostname.length <= 253
    && hostname === hostname.toLowerCase()
    && HOSTNAME_PATTERN.test(hostname);
}

// ---------------------------------------------------------------------------
// GET /api/theme.css
// ---------------------------------------------------------------------------

export async function getThemeCss(ctx: ThemeCssCtx): Promise<Response> {
  // URL.hostname is already lowercased and port-free. It is the *only* source
  // of tenant identity: query params and x-forwarded-* headers are ignored.
  const hostname = new URL(ctx.request.url).hostname;
  if (!isValidHostname(hostname)) {
    return errorResponse(400, "invalid_hostname", "Invalid request hostname.");
  }

  const key = themeCssCacheKey(hostname);
  const cache = l2Cache();

  // L1 hit — fresh entries are served with zero D1 queries. When L2 is active
  // the current pointer is consulted so a publish in another isolate cannot
  // leave this isolate serving a stale revision before its TTL expires.
  const l1 = memoryCache.get(key);
  if (l1 && isFresh(l1)) {
    if (cache) {
      const pointer = await l2Read<L2Pointer>(cache, pointerRequest(hostname));
      // A missing pointer is a deliberate cross-isolate invalidation: another
      // isolate cannot clear this one's memory, but it can delete the shared L2
      // pointer. Treating `null` as a hit would keep serving the old revision
      // until this entry's TTL expires. Likewise a changed pointer means a new
      // revision was published. Both cases fall through to D1 re-resolution.
      if (!pointer || pointer.themeId !== l1.themeId || pointer.version !== l1.version) {
        memoryCache.delete(key);
      } else {
        return cssResponse(l1, ctx.request);
      }
    } else {
      return cssResponse(l1, ctx.request);
    }
  }

  // L2 hit — populate L1 from the deterministic revision-addressed entry,
  // still without touching D1.
  if (cache) {
    const pointer = await l2Read<L2Pointer>(cache, pointerRequest(hostname));
    if (pointer && pointer.themeId && pointer.version > 0) {
      const stored = await l2Read<CachedThemeCss>(
        cache,
        cssRequest(hostname, pointer.themeId, pointer.version),
      );
      if (stored && stored.themeId === pointer.themeId && stored.version === pointer.version && isFresh(stored)) {
        memoryCache.set(key, stored);
        return cssResponse(stored, ctx.request);
      }
    }
  }

  const db = getDb(ctx.env);
  if (!db) return errorResponse(503, "d1_unavailable", "D1 not configured.");

  let hostRow: { tenant_id?: unknown } | null;
  try {
    hostRow = await db.prepare(
      "SELECT tenant_id FROM tenant_hostnames WHERE hostname = ?1 COLLATE NOCASE",
    ).bind(hostname).first();
  } catch {
    return errorResponse(503, "d1_unavailable", "Hostname lookup failed.");
  }
  if (!hostRow) return errorResponse(404, "hostname_not_found", "Unknown hostname.");

  const tenantId = String(hostRow.tenant_id);

  let effective: {
    tenant_id?: unknown;
    theme_id?: unknown;
    version?: unknown;
    light_tokens_json?: unknown;
    dark_tokens_json?: unknown;
    dimensions_json?: unknown;
    theme_tenant_id?: unknown;
  } | null;
  try {
    // theme_tenant_id is not part of the shared EffectiveTheme type; it is the
    // authoritative source discriminator for x-theme-source.
    effective = await db.prepare(`
      SELECT tenant_id, theme_id, version, light_tokens_json, dark_tokens_json,
             dimensions_json, published_at, theme_tenant_id
      FROM effective_custom_themes
      WHERE tenant_id = ?1
    `).bind(tenantId).first();
  } catch {
    return errorResponse(503, "d1_unavailable", "Theme lookup failed.");
  }
  if (!effective) return errorResponse(404, "theme_not_found", "No published theme for this tenant.");

  const themeId = String(effective.theme_id);
  const version = Number(effective.version);
  const source: ThemeCssSource = {
    themeId,
    tenantId,
    version,
    light: parseTokenMap(String(effective.light_tokens_json ?? "{}")),
    dark: parseTokenMap(String(effective.dark_tokens_json ?? "{}")),
    dimensions: parseTokenMap(String(effective.dimensions_json ?? "{}")),
  };

  let css: string;
  try {
    css = serializeThemeCss(source);
  } catch {
    return errorResponse(500, "theme_css_error", "Failed to serialize the published theme.");
  }

  const entry: CachedThemeCss = {
    hostname,
    tenantId,
    themeId,
    version,
    css,
    cachedAt: Date.now(),
  };
  // L1 is written synchronously; L2 is best-effort and off the critical path.
  memoryCache.set(key, entry);
  if (cache) {
    ctx.waitUntil((async () => {
      try {
        // A publish between the D1 read and this deferred write removes the L1
        // entry; do not resurrect the old revision in L2 in that case.
        if (memoryCache.get(key) !== entry) return;
        await Promise.all([
          l2Write(cache, pointerRequest(hostname), { themeId, version } satisfies L2Pointer),
          l2Write(cache, cssRequest(hostname, themeId, version), entry),
        ]);
      } catch {
        // Cache population is an optimization, never a request failure.
      }
    })());
  }

  // The freshly resolved revision uses the view column as the authoritative
  // discriminator; cache hits derive the same value from the theme identity.
  return cssResponse(entry, ctx.request, effective.theme_tenant_id == null ? "default" : "custom");
}

// ---------------------------------------------------------------------------
// Publish / rollback invalidation
// ---------------------------------------------------------------------------

export async function invalidateThemeCssForTheme(
  env: Env,
  theme: { id: string; tenantId: string | null },
): Promise<void> {
  const themeId = String(theme.id);
  const hostnamesFromDb = new Set<string>();
  let enumerationFailed = false;
  const db = getDb(env);

  if (db) {
    try {
      const rows = theme.tenantId != null
        ? await db.prepare("SELECT hostname FROM tenant_hostnames WHERE tenant_id = ?1")
          .bind(theme.tenantId).all()
        : await db.prepare(`
            SELECT DISTINCT h.hostname
            FROM tenant_hostnames h
            JOIN effective_custom_themes e ON e.tenant_id = h.tenant_id
            WHERE e.theme_id = ?1
          `).bind(themeId).all();
      for (const row of rows.results ?? []) {
        const hostname = row?.hostname;
        if (typeof hostname === "string") hostnamesFromDb.add(hostname.toLowerCase());
      }
    } catch {
      // Defensive: we cannot enumerate affected hostnames, so this isolate must
      // not trust any of its cached entries. Other isolates still rely on TTL.
      enumerationFailed = true;
      console.warn("[theme-css] hostname enumeration failed during invalidation; clearing the local cache");
    }
  }

  const affectedHostnames = new Set<string>(hostnamesFromDb);
  const l2Targets: CachedThemeCss[] = [];
  for (const [key, entry] of memoryCache) {
    const affected = enumerationFailed
      || entry.themeId === themeId
      || (theme.tenantId != null && entry.tenantId === theme.tenantId)
      || hostnamesFromDb.has(entry.hostname);
    if (affected) {
      affectedHostnames.add(entry.hostname);
      l2Targets.push(entry);
      memoryCache.delete(key);
    }
  }

  const cache = l2Cache();
  if (!cache || affectedHostnames.size === 0) return;
  await Promise.all([
    ...[...affectedHostnames].map((hostname) => l2Delete(cache, pointerRequest(hostname))),
    ...l2Targets.map((entry) =>
      l2Delete(cache, cssRequest(entry.hostname, entry.themeId, entry.version))),
  ]);
}
