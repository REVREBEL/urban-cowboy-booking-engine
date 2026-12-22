/**
 * COW-188 (M1) — Custom Theme API implementation.
 *
 * Endpoints: GET/POST /api/themes, GET/PUT/DELETE /api/themes/:id/draft,
 * GET/POST /api/themes/:id/publish, GET/POST /api/themes/:id/revisions,
 * POST /api/themes/:id/rollback, PATCH /api/themes/:id.
 *
 * Exports: ThemeApiCtx, ThemeApiAuthorize, listCustomThemes, createCustomTheme,
 *   getCustomTheme, patchCustomTheme, putCustomThemeDraft,
 *   deleteCustomThemeDraft, publishCustomTheme, listCustomThemeRevisions,
 *   rollbackCustomTheme.
 *
 * Authoritative token/dimension allowlists, ThemePayload, ThemeSummary,
 * ThemeDetail, ThemeRevisionSummary, EffectiveTheme, ThemeValidationError,
 * validateThemePayload, serializeTokenMap, parseTokenMap are imported from
 * ../src/shared/theme-api.ts.
 *
 * D1 schema is authoritative in migrations/0033_add_sys_theme.sql:
 * custom_themes, custom_theme_revisions, tenant_hostnames and the
 * effective_custom_themes view. All mutations are owned by the Worker write
 * layer (no new triggers).
 */

import { type Env } from "./mews/_lib.ts";
import { authorizeScopedRequest } from "./auth.ts";
import { getDb } from "./d1.ts";
import type { Principal } from "./auth.ts";
import {
  validateThemePayload,
  serializeTokenMap,
  parseTokenMap,
  ThemeValidationError as TE,
  type ThemeSummary,
  type ThemeDetail,
  type ThemeRevisionSummary,
  type EffectiveTheme,
  type ThemePayload,
  LIGHT_TOKEN_NAMES,
  DARK_TOKEN_NAMES,
  DIMENSION_KEYS,
} from "../src/shared/theme-api.ts";
import { invalidateThemeCssForTheme } from "./theme-css.ts";

// ---------------------------------------------------------------------------
// Exported types/contract (matching the contract spec)
// ---------------------------------------------------------------------------

export interface ThemeApiCtx {
  request: Request;
  env: Env;
  waitUntil: (p: Promise<unknown>) => void;
}

export type ThemeApiAuthorize = (request: Request, env: Env, role: "viewer" | "admin") => Promise<Principal | Response>;

// Default authorize function (used when no authorize callback provided)
export const defaultAuthorize: ThemeApiAuthorize = authorizeScopedRequest;

// ---------------------------------------------------------------------------
// Helper: resolve the authorize callback (or use default)
// ---------------------------------------------------------------------------

function resolveAuthorize(authorize?: ThemeApiAuthorize): ThemeApiAuthorize {
  return authorize ?? defaultAuthorize;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function errorResponse(field: string, message: string, status: number = 400): Response {
  return new Response(JSON.stringify({ error: { field, message } }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function respond(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

// ---------------------------------------------------------------------------
// Authz helpers
// ---------------------------------------------------------------------------

function isTenantAdmin(principal: Principal): boolean {
  return !principal.systemRole && principal.tenantId !== null && principal.tenantId !== undefined;
}

function isSystemAdmin(principal: Principal): boolean {
  return principal.systemRole === "system_admin";
}

/** Only explicit system roles may read across tenants; an identity with no
 * tenant scope and no system role is denied rather than treated as system-level. */
function isSystemLevel(principal: Principal): boolean {
  return principal.systemRole === "system_admin" || principal.systemRole === "system_support";
}

// ---------------------------------------------------------------------------
// 1. listCustomThemes
// ---------------------------------------------------------------------------

export async function listCustomThemes(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
): Promise<Response> {
  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Tenant admin: only effective published theme for their tenantId
  if (isTenantAdmin(principal)) {
    const effective = await db.prepare(`
      SELECT theme_id, tenant_id, name, theme_key, version, light_tokens_json,
             dark_tokens_json, dimensions_json, published_at
      FROM effective_custom_themes
      WHERE tenant_id = ?1
    `).bind(principal.tenantId).first();

    if (!effective) return respond({ themes: [] }, 200);

    const theme: ThemeSummary = {
      id: effective.theme_id as string,
      tenantId: effective.tenant_id as string | null,
      themeKey: effective.theme_key as string,
      name: effective.name as string,
      draftVersion: null,
      publishedVersion: effective.version as number,
      publishedAt: effective.published_at as string,
    };
    return respond({ themes: [theme] }, 200);
  }

  // Sys admin & sys support: all themes
  if (!isSystemLevel(principal)) return errorResponse("auth", "tenant_scope_not_configured", 503);
  const rows = await db.prepare(`
    SELECT c.id, c.tenant_id, c.theme_key, c.name,
           c.draft_version, c.published_version, c.published_at
    FROM custom_themes c
    ORDER BY c.name ASC
  `).all();

  const themes = (rows.results ?? []).map((r: any) => ({
    id: r.id,
    tenantId: r.tenant_id,
    themeKey: r.theme_key,
    name: r.name,
    draftVersion: r.draft_version,
    publishedVersion: r.published_version,
    publishedAt: r.published_at,
  }));

  return respond({ themes }, 200);
}

// ---------------------------------------------------------------------------
// 2. createCustomTheme
// ---------------------------------------------------------------------------

export async function createCustomTheme(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
): Promise<Response> {
  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  // Only sys_admin can create custom themes
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("body", "Invalid JSON body", 400);
  }

  const tenantId = body.tenantId ? String(body.tenantId).trim() : "";
  const name = body.name ? String(body.name).trim() : "";
  const themeKey = body.themeKey ? String(body.themeKey).trim() : "custom";

  if (!tenantId) return errorResponse("body", "tenantId is required", 400);
  if (!name) return errorResponse("body", "name is required", 400);
  if (themeKey === "default") return errorResponse("body", "themeKey must not be 'default'", 400);

  // Reject caller-supplied tenant that differs from principal.tenantId
  if (principal.tenantId && principal.tenantId !== tenantId) {
    return errorResponse("body", "Caller-supplied tenantId does not match principal.tenantId", 403);
  }

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Validate tenant exists
  const tenantRow = await db.prepare("SELECT id FROM tenants WHERE id = ?1").bind(tenantId).first();
  if (!tenantRow) return errorResponse("body", "Tenant does not exist", 400);

  // Check for duplicate custom theme per tenant (unique index on tenant_id)
  const existing = await db.prepare(
    "SELECT id FROM custom_themes WHERE tenant_id = ?1 AND tenant_id IS NOT NULL"
  ).bind(tenantId).first();
  if (existing) return errorResponse("body", "A custom theme already exists for this tenant", 409);

  // Seed the initial revision from the platform default's published snapshot.
  const defaultRev = await db.prepare(
    "SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = 'theme_default' AND version = 1"
  ).first();
  const defLight = defaultRev?.light_tokens_json ?? "{}";
  const defDark = defaultRev?.dark_tokens_json ?? "{}";
  const defDim = defaultRev?.dimensions_json ?? "{}";

  // One atomic batch: theme identity, immutable initial revision, published
  // pointer, and audit row. A failure in any statement rolls back all of them.
  const themeId = crypto.randomUUID();
  const actor = principal.email || principal.sub || "system";
  try {
    const results = await db.batch([
      db.prepare(`
        INSERT INTO custom_themes (id, tenant_id, theme_key, name, created_by, updated_by)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      `).bind(themeId, tenantId, themeKey, name, actor, actor),
      db.prepare(`
        INSERT INTO custom_theme_revisions (theme_id, version, light_tokens_json, dark_tokens_json, dimensions_json, actor, note)
        VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6)
      `).bind(themeId, defLight, defDark, defDim, actor, "Initial theme creation"),
      db.prepare(`
        UPDATE custom_themes SET published_version=1, published_at=datetime('now'), draft_version=NULL
        WHERE id=?1
      `).bind(themeId),
      db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
        SELECT ?1, ?2, ?3, 'theme_created', 'custom_theme', ?4, ?5 WHERE changes() = 1
      `).bind(crypto.randomUUID(), tenantId, actor, themeId, JSON.stringify({
        publishedVersion: 1,
        initialVersion: 1,
      })),
    ]);
    if (((results[2] as { meta?: { changes?: number } })?.meta?.changes ?? 0) !== 1) {
      return errorResponse("theme", "Failed to create theme", 500);
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
      return errorResponse("theme", "A custom theme already exists for this tenant", 409);
    }
    return errorResponse("theme", "Failed to create theme", 500);
  }

  const created = await db.prepare(
    "SELECT published_version, published_at FROM custom_themes WHERE id = ?1"
  ).bind(themeId).first();

  const theme: ThemeSummary = {
    id: themeId,
    tenantId,
    themeKey,
    name,
    draftVersion: null,
    publishedVersion: (created?.published_version as number | null) ?? 1,
    publishedAt: (created?.published_at as string | null) ?? null,
  };

  return respond({ theme }, 201);
}

// ---------------------------------------------------------------------------
// 3. getCustomTheme
// ---------------------------------------------------------------------------

export async function getCustomTheme(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check if theme exists
  const themeRow = await db.prepare("SELECT id, tenant_id, theme_key, name, draft_version, published_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  if (!isSystemLevel(principal) && !isTenantAdmin(principal)) {
    return errorResponse("auth", "tenant_scope_not_configured", 503);
  }

  // Tenant admin: only if id is its effective theme, published tokens only, NO draft/revisions
  if (isTenantAdmin(principal)) {
    // Check if this theme is the effective published theme for the tenant
    const effective = await db.prepare(`
      SELECT theme_id, tenant_id, name, theme_key, version, light_tokens_json,
             dark_tokens_json, dimensions_json, published_at
      FROM effective_custom_themes
      WHERE tenant_id = ?1 AND theme_id = ?2
    `).bind(principal.tenantId, id).first();

    if (!effective) return errorResponse("id", "Not your effective published theme", 403);

    // Return published tokens only, NO draft/revisions
    const theme: ThemeDetail = {
      id: effective.theme_id as string,
      tenantId: effective.tenant_id as string | null,
      themeKey: effective.theme_key as string,
      name: effective.name as string,
      draftVersion: null,
      publishedVersion: effective.version as number,
      publishedAt: effective.published_at as string,
      light: effective.light_tokens_json ? parseTokenMap(effective.light_tokens_json as string) : null,
      dark: effective.dark_tokens_json ? parseTokenMap(effective.dark_tokens_json as string) : null,
      dimensions: effective.dimensions_json ? parseTokenMap(effective.dimensions_json as string) : null,
      // Explicitly redact draft snapshots for tenant admins.
      draftLight: null,
      draftDark: null,
      draftDimensions: null,
    };
    return respond({ theme }, 200);
  }

  // Sys admin/support: ThemeDetail incl published tokens and draft tokens (if any)
  const publishedVersion = themeRow.published_version as number;
  const draftVersion = themeRow.draft_version as number | null;

  // Read the published revision
  const publishedRev = publishedVersion > 0
    ? await db.prepare("SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = ?1 AND version = ?2").bind(id, publishedVersion).first()
    : null;

  // Read the draft revision (if any)
  const draftRev = draftVersion !== null && draftVersion > 0
    ? await db.prepare("SELECT light_tokens_json, dark_tokens_json, dimensions_json FROM custom_theme_revisions WHERE theme_id = ?1 AND version = ?2").bind(id, draftVersion).first()
    : null;

  const theme: ThemeDetail = {
    id: themeRow.id as string,
    tenantId: themeRow.tenant_id as string | null,
    themeKey: themeRow.theme_key as string,
    name: themeRow.name as string,
    draftVersion: draftVersion as number | null,
    publishedVersion: publishedVersion as number,
    publishedAt: themeRow.published_at as string,
    // Published tokens (always safe to expose)
    light: publishedRev ? parseTokenMap(publishedRev.light_tokens_json as string) : null,
    dark: publishedRev ? parseTokenMap(publishedRev.dark_tokens_json as string) : null,
    dimensions: publishedRev ? parseTokenMap(publishedRev.dimensions_json as string) : null,
    // Draft tokens (optional, only exposed to system admin/support)
    draftLight: draftVersion ? (draftRev ? parseTokenMap(draftRev.light_tokens_json as string) : null) : undefined,
    draftDark: draftVersion ? (draftRev ? parseTokenMap(draftRev.dark_tokens_json as string) : null) : undefined,
    draftDimensions: draftVersion ? (draftRev ? parseTokenMap(draftRev.dimensions_json as string) : null) : undefined,
  };

  return respond({ theme }, 200);
}

// ---------------------------------------------------------------------------
// 4. patchCustomTheme
// ---------------------------------------------------------------------------

export async function patchCustomTheme(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  // Only sys_admin can patch custom themes
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("body", "Invalid JSON body", 400);
  }

  const name = body.name ? String(body.name).trim() : undefined;

  if (name === undefined || name === "") return errorResponse("body", "name is required", 400);

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check theme exists
  const existing = await db.prepare("SELECT id, tenant_id, name, published_version, draft_version FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!existing) return errorResponse("id", "Theme not found", 404);

  try {
    await db.batch([
      db.prepare(`UPDATE custom_themes SET name = ?1, updated_at = datetime('now') WHERE id = ?2`).bind(name, id),
      db.prepare(`INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json) SELECT ?1, ?2, ?3, 'theme_updated', 'custom_theme', ?4, ?5 WHERE changes() = 1`)
        .bind(crypto.randomUUID(), existing.tenant_id, principal.email || principal.sub || "system", id, JSON.stringify({ updatedAt: new Date().toISOString() })),
    ]);
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
      return errorResponse("patch", "Concurrent modification detected", 409);
    }
    return errorResponse("patch", "Failed to update theme", 500);
  }

  const updated = await db.prepare("SELECT id, tenant_id, theme_key, name, draft_version, published_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();

  if (!updated) return errorResponse("id", "Theme not found after write", 404);

  const theme: ThemeSummary = {
    id: updated.id as string,
    tenantId: updated.tenant_id as string | null,
    themeKey: updated.theme_key as string,
    name: updated.name as string,
    draftVersion: updated.draft_version as number | null,
    publishedVersion: updated.published_version as number | null,
    publishedAt: updated.published_at as string | null,
  };

  return respond({ theme }, 200);
}

// ---------------------------------------------------------------------------
// 5. putCustomThemeDraft
// ---------------------------------------------------------------------------

export async function putCustomThemeDraft(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  // Only sys_admin can save drafts
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  let body: Record<string, unknown>;
  let note: string | undefined;
  try {
    body = (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("body", "Invalid JSON body", 400);
  }

  // Extract optional note from raw body (ThemePayload interface does not include note)
  note = body.note as string | undefined;

  // Validate ThemePayload using shared validator
  let validated: ThemePayload;
  try {
    validated = validateThemePayload(body);
  } catch (err: unknown) {
    if (err instanceof TE) {
      return errorResponse(err.field, err.message, 400);
    }
    return errorResponse("body", String(err), 400);
  }

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check theme exists
  const themeRow = await db.prepare("SELECT id, tenant_id, published_version, draft_version FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  // Compute next revision version from existing revisions (collision-safe)
  const maxRow = await db.prepare("SELECT COALESCE(MAX(version),0) AS mx FROM custom_theme_revisions WHERE theme_id = ?1").bind(id).first();
  const nextMax = maxRow?.mx as number;
  const newVersion = nextMax + 1;

  // Serialize the token maps
  const lightJson = serializeTokenMap(validated.light);
  const darkJson = serializeTokenMap(validated.dark);
  const dimensionsJson = serializeTokenMap(validated.dimensions);

  const observedPublished = themeRow.published_version as number | null;
  const observedDraft = themeRow.draft_version as number | null;

  try {
    const results = await db.batch([
      db.prepare(`
        INSERT INTO custom_theme_revisions (theme_id, version, light_tokens_json, dark_tokens_json, dimensions_json, actor, note)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE EXISTS (SELECT 1 FROM custom_themes
          WHERE id = ?8 AND published_version IS ?9 AND draft_version IS ?10)
      `).bind(id, newVersion, lightJson, darkJson, dimensionsJson, principal.email || principal.sub || "system", note ?? "",
        id, observedPublished, observedDraft),
      db.prepare(`
        UPDATE custom_themes SET draft_version = ?1, updated_at = datetime('now')
        WHERE id = ?2 AND published_version IS ?3 AND draft_version IS ?4
      `).bind(newVersion, id, observedPublished, observedDraft),
      db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
        SELECT ?1, ?2, ?3, 'theme_draft_saved', 'custom_theme', ?4, ?5 WHERE changes() = 1
      `).bind(crypto.randomUUID(), themeRow.tenant_id, principal.email || principal.sub || "system", id, JSON.stringify({
        newVersion,
        draftVersionBefore: observedDraft,
        note: note ?? "",
      })),
    ]);
    if (((results[1] as { meta?: { changes?: number } })?.meta?.changes ?? 0) !== 1) {
      return errorResponse("version", "Concurrent modification detected", 409);
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
      return errorResponse("version", "Concurrent modification detected", 409);
    }
    return errorResponse("version", "Failed to save draft", 500);
  }

  // Fetch the updated theme state
  const updated = await db.prepare("SELECT id, tenant_id, theme_key, name, draft_version, published_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();

  if (!updated) return errorResponse("id", "Theme not found after write", 404);

  const theme: ThemeSummary = {
    id: updated.id as string,
    tenantId: updated.tenant_id as string | null,
    themeKey: updated.theme_key as string,
    name: updated.name as string,
    draftVersion: updated.draft_version as number | null,
    publishedVersion: updated.published_version as number | null,
    publishedAt: updated.published_at as string | null,
  };

  return respond({ theme, version: newVersion }, 200);
}

// ---------------------------------------------------------------------------
// 6. deleteCustomThemeDraft
// ---------------------------------------------------------------------------

export async function deleteCustomThemeDraft(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  // Only sys_admin can delete drafts
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check theme exists and get current state
  const themeRow = await db.prepare("SELECT id, tenant_id, name, published_version, draft_version FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  // Guarded clear of draft_version + audit in one batch. If no draft was
  // present, neither the pointer nor the audit log changes.
  try {
    const results = await db.batch([
      db.prepare("UPDATE custom_themes SET draft_version = NULL, updated_at = datetime('now') WHERE id = ?1 AND draft_version IS NOT NULL").bind(id),
      db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
        SELECT ?1, ?2, ?3, 'theme_draft_discarded', 'custom_theme', ?4, ?5 WHERE changes() = 1
      `).bind(crypto.randomUUID(), themeRow.tenant_id, principal.email || principal.sub || "system", id,
        JSON.stringify({ draftVersionBefore: themeRow.draft_version })),
    ]);
    if (((results[0] as { meta?: { changes?: number } })?.meta?.changes ?? 0) !== 1) {
      return errorResponse("draft", "No active draft to discard", 409);
    }
  } catch (err: unknown) {
    return errorResponse("draft", "Failed to discard draft", 500);
  }

  // Fetch updated theme
  const updated = await db.prepare("SELECT id, tenant_id, theme_key, name, draft_version, published_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();

  if (!updated) return errorResponse("id", "Theme not found after write", 404);

  const theme: ThemeSummary = {
    id: updated.id as string,
    tenantId: updated.tenant_id as string | null,
    themeKey: updated.theme_key as string,
    name: updated.name as string,
    draftVersion: updated.draft_version as number | null,
    publishedVersion: updated.published_version as number | null,
    publishedAt: updated.published_at as string | null,
  };

  return respond({ theme }, 200);
}

// ---------------------------------------------------------------------------
// 7. publishCustomTheme
// ---------------------------------------------------------------------------

export async function publishCustomTheme(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  // Only sys_admin can publish
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check theme exists
  const themeRow = await db.prepare("SELECT id, tenant_id, name, published_version, draft_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  // Observe current state
  const observedPublishedVersion = themeRow.published_version as number | null;
  const observedDraftVersion = themeRow.draft_version as number | null;
  if (observedDraftVersion === null || observedDraftVersion <= 0) {
    return errorResponse("draft", "No draft to publish", 409);
  }

  try {
    // Guarded batch: set published_version=draft_version, published_at=now, draft_version=NULL.
    // The audit row is gated on the guarded UPDATE's change count.
    const results = await db.batch([
      db.prepare(`
        UPDATE custom_themes SET
          published_version = ?1,
          published_at = datetime('now'),
          draft_version = NULL,
          updated_at = datetime('now')
        WHERE id = ?2 AND published_version IS ?3 AND draft_version IS ?4
      `).bind(observedDraftVersion, id, observedPublishedVersion, observedDraftVersion),
      db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
        SELECT ?1, ?2, ?3, 'theme_published', 'custom_theme', ?4, ?5 WHERE changes() = 1
      `).bind(crypto.randomUUID(), themeRow.tenant_id, principal.email || principal.sub || "system", id,
        JSON.stringify({
          publishedVersion: observedDraftVersion,
          previousPublishedVersion: observedPublishedVersion,
          draftVersionBefore: observedDraftVersion,
        })),
    ]);
    if (((results[0] as { meta?: { changes?: number } })?.meta?.changes ?? 0) !== 1) {
      return errorResponse("publish", "Concurrent modification detected", 409);
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
      return errorResponse("publish", "Concurrent modification detected", 409);
    }
    return errorResponse("publish", "Failed to publish theme", 500);
  }

  // Check guard: if the UPDATE didn't affect 1 row, a concurrent write moved a pointer
  const guardCheck = await db.prepare("SELECT published_version, draft_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!guardCheck || guardCheck.published_version as number !== observedDraftVersion || guardCheck.draft_version as number !== null) {
    return errorResponse("publish", "Concurrent modification detected - theme was modified during publish", 409);
  }

  const theme: ThemeSummary = {
    id: id,
    tenantId: themeRow.tenant_id as string | null,
    themeKey: themeRow.theme_key as string,
    name: themeRow.name as string,
    draftVersion: null as number | null,
    publishedVersion: observedDraftVersion as number,
    publishedAt: (guardCheck.published_at as string | null) ?? null,
  };

  // COW-189 (M2): a new published revision changes the public stylesheet for
  // the theme's hostnames (and, for the default theme, every inheritor).
  // A failed invalidation is reported rather than silently claiming success.
  try {
    await invalidateThemeCssForTheme(ctx.env, {
      id,
      tenantId: themeRow.tenant_id as string | null,
    });
  } catch {
    return errorResponse(
      "cache",
      `Theme published but the public CSS cache could not be invalidated; call POST /api/themes/${id}/revalidate after cache recovery.`,
      503,
    );
  }

  return respond({ theme }, 200);
}

// ---------------------------------------------------------------------------
// 8. listCustomThemeRevisions
// ---------------------------------------------------------------------------

export async function listCustomThemeRevisions(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;

  // Check role: tenant admin and unscoped principals get 403; sys admin/support allowed
  if (!isSystemLevel(principal)) return errorResponse("auth", "tenant_admin_forbidden", 403);

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check theme exists
  const themeRow = await db.prepare("SELECT id, theme_key, name FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  // Token snapshots are only exposed to system admins; support stays metadata-only.
  const includeTokens = isSystemAdmin(principal)
    && new URL(ctx.request.url).searchParams.get("include") === "tokens";

  const rows = await db.prepare(`
    SELECT version, actor, note, created_at, light_tokens_json, dark_tokens_json, dimensions_json
    FROM custom_theme_revisions
    WHERE theme_id = ?1
    ORDER BY version DESC
  `).bind(id).all();

  const revisions: Array<ThemeRevisionSummary & { tokens?: ThemePayload }> = (rows.results ?? []).map((r: any) => ({
    themeId: id,
    version: r.version,
    actor: r.actor,
    note: r.note,
    createdAt: r.created_at,
    ...(includeTokens ? {
      tokens: {
        light: parseTokenMap(r.light_tokens_json),
        dark: parseTokenMap(r.dark_tokens_json),
        dimensions: parseTokenMap(r.dimensions_json),
      },
    } : {}),
  }));

  return respond({ revisions }, 200);
}

// ---------------------------------------------------------------------------
// 9. rollbackCustomTheme
// ---------------------------------------------------------------------------

export async function rollbackCustomTheme(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;

  // Only sys_admin can rollback
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  let body: { version: number; note?: string };
  try {
    body = (await ctx.request.json()) as { version: number; note?: string };
  } catch {
    return errorResponse("body", "Invalid JSON body", 400);
  }

  const version = body.version;
  const note = body.note ?? "";

  if (!version || version < 1) return errorResponse("body", "version is required and must be >= 1", 400);

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);

  // Check theme exists
  const themeRow = await db.prepare("SELECT id, tenant_id, name, published_version, draft_version FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  // Check that the referenced revision exists
  const revisionRow = await db.prepare("SELECT version, light_tokens_json, dark_tokens_json, dimensions_json, actor, note FROM custom_theme_revisions WHERE theme_id = ?1 AND version = ?2").bind(id, version).first();
  if (!revisionRow) return errorResponse("body", "Revision version not found for this theme", 404);

  // Next version is derived from the whole immutable revision history, not the
  // draft pointer (which may be NULL after a publish or discard).
  const next = await db.prepare(
    "SELECT COALESCE(MAX(version), 0) + 1 AS next FROM custom_theme_revisions WHERE theme_id = ?1"
  ).bind(id).first();
  const newVersion = Number(next?.next ?? 1);
  const observedPublished = themeRow.published_version as number | null;
  const observedDraft = themeRow.draft_version as number | null;

  // One atomic guarded batch: append the snapshot copy, advance the published
  // pointer, and append the audit row. A lost race commits nothing.
  try {
    const results = await db.batch([
      db.prepare(`
        INSERT INTO custom_theme_revisions (theme_id, version, light_tokens_json, dark_tokens_json, dimensions_json, actor, note)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE EXISTS (SELECT 1 FROM custom_themes
          WHERE id = ?8 AND published_version IS ?9 AND draft_version IS ?10)
      `).bind(id, newVersion, revisionRow.light_tokens_json, revisionRow.dark_tokens_json, revisionRow.dimensions_json, principal.email || principal.sub || "system", note || `Rollback to version ${version}`,
        id, observedPublished, observedDraft),
      db.prepare(`
        UPDATE custom_themes SET
          published_version = ?1,
          published_at = datetime('now'),
          draft_version = NULL,
          updated_at = datetime('now')
        WHERE id = ?2 AND published_version IS ?3 AND draft_version IS ?4
      `).bind(newVersion, id, observedPublished, observedDraft),
      db.prepare(`
        INSERT INTO audit_logs (id, tenant_id, actor, action, target_type, target_id, metadata_json)
        SELECT ?1, ?2, ?3, 'theme_rolled_back', 'custom_theme', ?4, ?5
        WHERE changes() = 1
      `).bind(crypto.randomUUID(), themeRow.tenant_id, principal.email || principal.sub || "system", id,
        JSON.stringify({ newVersion, rolledBackVersion: version, note })),
    ]);
    const commit = results[1] as { meta?: { changes?: number } };
    if ((commit?.meta?.changes ?? 0) !== 1) {
      return errorResponse("rollback", "Concurrent modification detected", 409);
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes("UNIQUE constraint failed")) {
      return errorResponse("rollback", "Concurrent modification detected", 409);
    }
    return errorResponse("rollback", "Failed to rollback theme", 500);
  }

  // Fetch the final theme state
  const updated = await db.prepare("SELECT id, tenant_id, theme_key, name, draft_version, published_version, published_at FROM custom_themes WHERE id = ?1").bind(id).first();

  if (!updated) return errorResponse("id", "Theme not found after write", 404);

  const theme: ThemeSummary & { version: number } = {
    id: updated.id as string,
    tenantId: updated.tenant_id as string | null,
    themeKey: updated.theme_key as string,
    name: updated.name as string,
    draftVersion: updated.draft_version as number | null,
    publishedVersion: updated.published_version as number | null,
    publishedAt: updated.published_at as string | null,
    version: newVersion,
  };

  // COW-189 (M2): a rollback advances the published pointer, so every hostname
  // resolving to this theme must stop serving the previous revision.
  try {
    await invalidateThemeCssForTheme(ctx.env, {
      id: updated.id as string,
      tenantId: themeRow.tenant_id as string | null,
    });
  } catch {
    return errorResponse(
      "cache",
      `Theme rolled back but the public CSS cache could not be invalidated; call POST /api/themes/${id}/revalidate after cache recovery.`,
      503,
    );
  }

  return respond({ theme }, 200);
}

// ---------------------------------------------------------------------------
// 10. revalidateThemeCss — idempotent retry for a failed invalidation
// ---------------------------------------------------------------------------

/** Re-run public CSS invalidation for an already published theme. A publish or
 * rollback that could not confirm the shared generation reports 503 and points
 * system admins here; this operation is safe to repeat any number of times. */
export async function revalidateThemeCss(
  ctx: ThemeApiCtx,
  authorize?: ThemeApiAuthorize,
  id?: string,
): Promise<Response> {
  if (!id) return errorResponse("id", "Theme ID is required", 400);

  const authFn = resolveAuthorize(authorize);
  const principal = await authFn(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;
  if (!isSystemAdmin(principal)) {
    return errorResponse("auth", "system_admin_required", 403);
  }

  const db = getDb(ctx.env);
  if (!db) return errorResponse("D1", "D1 not configured", 503);
  const themeRow = await db.prepare("SELECT id, tenant_id FROM custom_themes WHERE id = ?1").bind(id).first();
  if (!themeRow) return errorResponse("id", "Theme not found", 404);

  try {
    await invalidateThemeCssForTheme(ctx.env, {
      id,
      tenantId: themeRow.tenant_id as string | null,
    });
  } catch {
    return errorResponse("cache", "CSS cache invalidation is still unavailable; retry after recovery.", 503);
  }

  return respond({ id, revalidated: true }, 200);
}