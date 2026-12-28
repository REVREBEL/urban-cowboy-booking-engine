// COW-159 Wordsmith: system copy catalog with sparse tenant and property
// overrides. Definitions are system-owned and read-only; administrators write
// app_copy (tenant) and app_copy_locations (property) rows beneath them.
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { app_copy, app_copy_locations } from "./db/schema.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  requestedProperty,
  verifyLocationAuthorized,
} from "./auth.ts";
import { propertiesForEnv, propertyByKey, type Env } from "./mews/_lib.ts";
import type { PolicyLanguage } from "../src/types/policy-language.ts";
import {
  POLICY_LANGUAGE_COPY_FIELDS,
  POLICY_LANGUAGE_GROUP,
  APP_COPY_TEXT_MAX_LENGTH,
  validateAppCopyText,
  type AppCopyAdminResponse,
  type AppCopyDefinitionView,
  type AppCopyGroup,
  type AppCopyOverride,
  type AppCopyScope,
  type AppCopyValueType,
  type GuestAppCopyItem,
} from "../src/types/app-copy.ts";

export type AppCopyCtx = { request: Request; env: Env };
export type AppCopyAuthorize = typeof authorizeScopedRequest;

const jsonHeaders = { "Content-Type": "application/json", "Cache-Control": "no-store, private" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });
const guestHeaders = { "Content-Type": "application/json", "Cache-Control": "public, max-age=60, s-maxage=300" };

export const appCopyOverrideInput = z.object({
  scope: z.enum(["tenant", "property"]),
  locationId: z.string().trim().min(1).max(200).nullable().optional(),
  text: z.string().max(APP_COPY_TEXT_MAX_LENGTH).nullable().optional(),
  iconId: z.string().trim().min(1).max(200).nullable().optional(),
  inherit: z.boolean().optional().default(false),
}).strict();

interface DefinitionRow {
  copy_key: string;
  /** Canonical column in 0021/0039; null/absent only on drifted schemas. */
  group_name?: string | null;
  /** Legacy drifted column name; read as a fallback only. */
  subgroup_name?: string | null;
  /** Catalog name joined from sys_app_copy_groups, authoritative when present. */
  catalog_group_name?: string | null;
  group_id: string | null;
  subgroup: string | null;
  subgroup_description: string | null;
  max_characters: number | null;
  content_slot: string | null;
  portal_name: string;
  description: string | null;
  default_text: string;
  value_type: AppCopyValueType;
  default_icon_path: string | null;
  is_global: number;
  sort_order: number;
}

function groupNameOf(definition: DefinitionRow): string {
  return definition.catalog_group_name?.trim()
    || definition.group_name?.trim()
    || definition.subgroup_name?.trim()
    || "General";
}

interface OverrideRow {
  copy_key: string;
  custom_text: string | null;
  icon_id: string | null;
}

interface GroupRow {
  setting_key: string | null;
  is_enabled: number;
  id: string;
  name: string;
  description: string;
  sort_order: number;
}

interface IconAvailability {
  isGlobal: boolean;
  locationIds: Set<string>;
}

function overrideFrom(row: OverrideRow | undefined, valueType: AppCopyValueType): AppCopyOverride | null {
  if (!row) return null;
  if (valueType === "text") return row.custom_text === null ? null : { text: row.custom_text, iconId: null };
  return row.icon_id === null ? null : { text: null, iconId: row.icon_id };
}

async function loadIconAvailability(db: D1Database, tenantId: string): Promise<Map<string, IconAvailability>> {
  const [icons, locations] = await Promise.all([
    db.prepare("SELECT id, is_global FROM icons WHERE tenant_id = ?1 AND status = 'active'").bind(tenantId).all(),
    db.prepare("SELECT icon_id, location_id FROM icon_locations WHERE tenant_id = ?1").bind(tenantId).all(),
  ]);
  const map = new Map<string, IconAvailability>();
  for (const row of icons.results ?? []) {
    map.set(String(row.id), { isGlobal: Number(row.is_global) === 1, locationIds: new Set() });
  }
  for (const row of locations.results ?? []) {
    const entry = map.get(String(row.icon_id));
    if (entry) entry.locationIds.add(String(row.location_id));
  }
  return map;
}

function iconAvailable(icons: Map<string, IconAvailability>, iconId: string | null, locationId: string | null): boolean {
  if (!iconId) return false;
  const entry = icons.get(iconId);
  if (!entry) return false;
  if (!locationId) return true;
  return entry.isGlobal || entry.locationIds.has(locationId);
}

function iconServePath(iconId: string | null, locationId: string | null): string | null {
  if (!iconId) return null;
  const suffix = locationId ? `?location=${encodeURIComponent(locationId)}` : "";
  return `/api/icons/${encodeURIComponent(iconId)}.svg${suffix}`;
}

function mapDefinition(
  definition: DefinitionRow,
  tenant: OverrideRow | undefined,
  property: OverrideRow | undefined,
  icons: Map<string, IconAvailability>,
  locationId: string | null,
): AppCopyDefinitionView {
  const valueType = definition.value_type;
  const tenantOverride = overrideFrom(tenant, valueType);
  const propertyOverride = overrideFrom(property, valueType);

  let source: AppCopyScope = "system";
  let effectiveText: string | null = null;
  let effectiveIconId: string | null = null;

  if (valueType === "text") {
    // Blank text resolves to inheritance before precedence is applied, so an
    // empty property value cannot mask a nonblank tenant value (or vice versa).
    // The stored blank override remains visible to administrators as an
    // explicit override; it simply does not win guest resolution.
    const hasText = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";
    const propertyText = propertyOverride?.text ?? null;
    const tenantText = tenantOverride?.text ?? null;
    if (hasText(propertyText)) {
      effectiveText = propertyText;
      source = "property";
    } else if (hasText(tenantText)) {
      effectiveText = tenantText;
      source = "tenant";
    } else {
      effectiveText = definition.default_text;
    }
  } else {
    const propertyIcon = propertyOverride?.iconId ?? null;
    const tenantIcon = tenantOverride?.iconId ?? null;
    if (propertyIcon && iconAvailable(icons, propertyIcon, locationId)) {
      effectiveIconId = propertyIcon;
      source = "property";
    } else if (tenantIcon && iconAvailable(icons, tenantIcon, locationId)) {
      effectiveIconId = tenantIcon;
      source = "tenant";
    }
  }

  return {
    copyKey: definition.copy_key,
    groupName: groupNameOf(definition),
    // Catalog metadata is part of the admin read so the admin counter and the
    // server enforce the same database-driven limit, and slot metadata is
    // available to consumers without another round trip.
    groupId: definition.group_id,
    subgroup: definition.subgroup,
    subgroupDescription: definition.subgroup_description,
    maxCharacters: definition.max_characters,
    contentSlot: definition.content_slot,
    portalName: definition.portal_name,
    description: definition.description,
    valueType,
    defaultText: definition.default_text,
    defaultIconPath: definition.default_icon_path,
    isGlobal: definition.is_global === 1,
    sortOrder: definition.sort_order,
    tenantOverride,
    propertyOverride,
    effectiveText,
    effectiveIconId,
    effectiveIconPath: valueType === "icon"
      ? iconServePath(effectiveIconId, locationId) ?? definition.default_icon_path
      : null,
    source,
  };
}

async function loadDefinitions(db: D1Database): Promise<DefinitionRow[]> {
  const result = await db.prepare(
    `SELECT s.*, g.name AS catalog_group_name
       FROM sys_app_copy s
       LEFT JOIN sys_app_copy_groups g ON g.id = s.group_id
      ORDER BY COALESCE(g.sort_order, 1000000), g.name COLLATE NOCASE, s.sort_order, s.copy_key`,
  ).all();
  return (result.results ?? []) as unknown as DefinitionRow[];
}

async function loadGroups(db: D1Database, tenantId: string): Promise<AppCopyGroup[]> {
  const result = await db.prepare(
    `SELECT g.id, g.name, g.description, g.sort_order, g.setting_key,
       CASE WHEN g.setting_key IS NULL THEN 1
            WHEN s.value_type = 'boolean'
              AND COALESCE(a.enabled, 1) = 1
              AND json_type(COALESCE(a.value, s.default_value)) = 'true' THEN 1
            ELSE 0 END AS is_enabled
       FROM sys_app_copy_groups g
       LEFT JOIN sys_app_settings s ON s.setting_key = g.setting_key
       LEFT JOIN app_settings a ON a.setting_key = g.setting_key AND a.tenant_id = ?1
       ORDER BY g.sort_order, g.id`,
  ).bind(tenantId).all();
  return ((result.results ?? []) as unknown as GroupRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    sortOrder: Number(row.sort_order),
    settingKey: row.setting_key,
    isEnabled: row.is_enabled === 1,
  }));
}

async function loadOverrides(
  db: D1Database,
  tenantId: string,
  locationId: string | null,
): Promise<{ tenant: Map<string, OverrideRow>; property: Map<string, OverrideRow> }> {
  const orm = drizzle(db);
  const tenantQuery = orm.select({
    copy_key: app_copy.copy_key, custom_text: app_copy.custom_text, icon_id: app_copy.icon_id,
  }).from(app_copy).where(eq(app_copy.tenant_id, tenantId));
  // Execute the generated SQL through D1's named-column result API. This
  // retains the same D1 result contract across production and preview adapters.
  const tenantSql = tenantQuery.toSQL();
  const tenantRows = await db.prepare(tenantSql.sql).bind(...tenantSql.params).all<OverrideRow>();
  const propertyQuery = locationId ? orm.select({
    copy_key: app_copy.copy_key, custom_text: app_copy_locations.custom_text, icon_id: app_copy_locations.icon_id,
  }).from(app_copy_locations).innerJoin(app_copy, and(
    eq(app_copy.tenant_id, app_copy_locations.tenant_id),
    eq(app_copy.id, app_copy_locations.copy_id),
  )).where(and(eq(app_copy_locations.tenant_id, tenantId), eq(app_copy_locations.location_id, locationId))).toSQL() : null;
  const propertyRows = propertyQuery
    ? await db.prepare(propertyQuery.sql).bind(...propertyQuery.params).all<OverrideRow>()
    : { results: [] };
  const toMap = (rows: OverrideRow[]) => new Map(rows.map(row => [row.copy_key, row]));
  return { tenant: toMap(tenantRows.results ?? []), property: toMap(propertyRows.results ?? []) };
}

/** Admin read: definitions, both override layers, and the resolved value. */
export async function listAppCopy(
  ctx: AppCopyCtx,
  authorize: AppCopyAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const location = requestedProperty(ctx.request);
  if (location instanceof Response) return location;
  const denied = await verifyLocationAuthorized(principal, location, db);
  if (denied) return denied;

  const [definitions, groups, overrides, icons, locations] = await Promise.all([
    loadDefinitions(db),
    loadGroups(db, principal.tenantId),
    loadOverrides(db, principal.tenantId, location),
    loadIconAvailability(db, principal.tenantId),
    db.prepare("SELECT id, name, slug FROM locations WHERE tenant_id = ?1 ORDER BY name, id")
      .bind(principal.tenantId).all(),
  ]);
  const visibleLocations = ((locations.results ?? []) as Array<{ id: string; name: string; slug: string }>)
    .filter((row) => principal.authorizedProperties === "all"
      || (Array.isArray(principal.authorizedProperties) && principal.authorizedProperties.includes(row.id)));

  const response: AppCopyAdminResponse = {
    definitions: definitions.map((definition) =>
      mapDefinition(definition, overrides.tenant.get(definition.copy_key), overrides.property.get(definition.copy_key), icons, location)),
    groups,
    locations: visibleLocations,
    selectedLocationId: location,
  };
  return json(response);
}

async function ownedLocation(db: D1Database, tenantId: string, locationId: string): Promise<boolean> {
  const row = await db.prepare("SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2")
    .bind(tenantId, locationId).first();
  return Boolean(row);
}

/** Write or clear one override. Text and icon definitions accept only their own type. */
export async function saveAppCopyOverride(
  ctx: AppCopyCtx,
  copyKey: string,
  authorize: AppCopyAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const principal = await authorize(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  let raw: unknown;
  try { raw = await ctx.request.json(); }
  catch { return json({ error: "invalid_json" }, 400); }
  const parsed = appCopyOverrideInput.safeParse(raw);
  if (!parsed.success) return json({ error: "invalid_override", issues: parsed.error.issues }, 400);
  const input = parsed.data;

  const definition = await db.prepare(
    `SELECT s.*, g.name AS catalog_group_name
       FROM sys_app_copy s
       LEFT JOIN sys_app_copy_groups g ON g.id = s.group_id
      WHERE s.copy_key = ?1`,
  ).bind(copyKey).first() as unknown as DefinitionRow | null;
  if (!definition) return json({ error: "not_found" }, 404);

  const propertyScope = input.scope === "property";
  let locationId: string | null = null;
  if (propertyScope) {
    locationId = input.locationId?.trim() ?? "";
    if (!locationId) return json({ error: "location_required" }, 400);
    if (!isPropertyAuthorized(principal, locationId) || !(await ownedLocation(db, principal.tenantId, locationId))) {
      return json({ error: "forbidden" }, 403);
    }
    if (definition.is_global === 1) return json({ error: "global_definition_has_no_property_override" }, 400);
  } else if (principal.authorizedProperties !== "all") {
    // Tenant-wide copy affects every property; a property-granted admin may
    // only edit overrides for the properties they are granted.
    return json({ error: "forbidden" }, 403);
  }

  if (input.inherit) {
    if (propertyScope) {
      await db.prepare(
        `DELETE FROM app_copy_locations
          WHERE tenant_id = ?1 AND location_id = ?2
            AND copy_id IN (SELECT id FROM app_copy WHERE tenant_id = ?1 AND copy_key = ?3)`,
      ).bind(principal.tenantId, locationId, copyKey).run();
    } else {
      // The parent row is a stable identity: app_copy_locations rows and
      // editorial_entity_links.copy_id reference it. Clearing a tenant
      // override therefore nulls its values instead of deleting the row, so
      // concurrent property writes never race a vanishing parent.
      await db.prepare("UPDATE app_copy SET custom_text = NULL, icon_id = NULL, updated_at = datetime('now') WHERE tenant_id = ?1 AND copy_key = ?2")
        .bind(principal.tenantId, copyKey).run();
    }
    return json({ ok: true, copyKey, scope: input.scope, inherited: true });
  }

  let text: string | null = null;
  let iconId: string | null = null;
  if (definition.value_type === "text") {
    if (typeof input.text !== "string" || (input.iconId !== undefined && input.iconId !== null)) {
      return json({ error: "text_override_required" }, 400);
    }
    // Enforce the per-record catalog limit, not a hardcoded client hint.
    const problem = validateAppCopyText(groupNameOf(definition), input.text, definition.max_characters);
    if (problem) return json({ error: problem }, 400);
    text = input.text;
  } else {
    if (typeof input.iconId !== "string" || input.iconId.trim() === "" || input.text !== undefined && input.text !== null) {
      return json({ error: "icon_override_required" }, 400);
    }
    iconId = input.iconId.trim();
    const icon = await db.prepare(
      "SELECT id, is_global, status FROM icons WHERE tenant_id = ?1 AND id = ?2",
    ).bind(principal.tenantId, iconId).first() as { id: string; is_global: number; status: string } | null;
    if (!icon || icon.status !== "active") return json({ error: "invalid_icon" }, 400);
    if (propertyScope) {
      const usesProperty = icon.is_global === 1 || Boolean(await db.prepare(
        "SELECT 1 AS present FROM icon_locations WHERE tenant_id = ?1 AND icon_id = ?2 AND location_id = ?3",
      ).bind(principal.tenantId, iconId, locationId).first());
      if (!usesProperty) return json({ error: "icon_not_available" }, 409);
    }
  }

  const selectParent = () => db.prepare("SELECT id, is_global, value_type FROM app_copy WHERE tenant_id = ?1 AND copy_key = ?2")
    .bind(principal.tenantId, copyKey).first() as Promise<{ id: string; is_global: number; value_type: string } | null>;
  let parent = await selectParent();
  if (!parent) {
    // Create the stable parent exactly once. A concurrent writer may win the
    // insert; ON CONFLICT DO NOTHING plus re-reading adopts its id instead of
    // failing or creating a second identity for the same copy key.
    await db.prepare(
      `INSERT INTO app_copy (id, tenant_id, copy_key, is_global, value_type)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(tenant_id, copy_key) DO NOTHING`,
    ).bind(crypto.randomUUID(), principal.tenantId, copyKey, definition.is_global, definition.value_type).run();
    parent = await selectParent();
    if (!parent) return json({ error: "parent_create_failed" }, 500);
  }
  if (parent.is_global !== definition.is_global || parent.value_type !== definition.value_type) {
    return json({ error: "definition_scope_mismatch" }, 409);
  }
  if (propertyScope && parent.is_global !== 0) {
    return json({ error: "global_definition_has_no_property_override" }, 400);
  }

  if (propertyScope) {
    await db.prepare(
      `INSERT INTO app_copy_locations
         (tenant_id, copy_id, location_id, global_flag, value_type, custom_text, icon_id)
       VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6)
       ON CONFLICT(tenant_id, copy_id, location_id) DO UPDATE SET
         custom_text = excluded.custom_text,
         icon_id = excluded.icon_id,
         updated_at = datetime('now')`,
    ).bind(principal.tenantId, parent.id, locationId, definition.value_type, text, iconId).run();
  } else {
    await db.prepare(
      "UPDATE app_copy SET custom_text = ?1, icon_id = ?2, updated_at = datetime('now') WHERE tenant_id = ?3 AND id = ?4",
    ).bind(text, iconId, principal.tenantId, parent.id).run();
  }
  return json({ ok: true, copyKey, scope: input.scope, locationId });
}

/**
 * Resolve a Mews property key (e.g. "hotel") to the canonical tenant-scoped
 * D1 location id through the configured Mews property identity. The mapping is
 * tenant-scoped and must be unique; a missing or ambiguous match is not a
 * tenant-wide fallback for an explicit property request.
 */
export async function resolvePropertyLocationId(
  db: D1Database,
  env: Env,
  tenantId: string,
  propertyKey: string,
): Promise<string | null> {
  const binding = propertyByKey(env, propertyKey);
  if (!binding) return null;
  const primaryKey = propertiesForEnv(env)[0]?.key;
  const identities = [...new Set([
    binding.configId,
    propertyKey === primaryKey ? env.MEWS_HOTEL_ID : undefined,
  ].filter((value): value is string => Boolean(value?.trim())).map((value) => value.trim()))];
  if (!identities.length) return null;
  const result = await db.prepare(
    `SELECT DISTINCT id FROM locations
      WHERE tenant_id = ?1 AND mews_hotel_id IN (${identities.map((_, index) => `?${index + 2}`).join(",")})
      ORDER BY id LIMIT 2`,
  ).bind(tenantId, ...identities).all<{ id: string }>();
  const matches = result.results ?? [];
  return matches.length === 1 ? matches[0].id : null;
}

/**
 * Effective guest copy for a tenant and optional location, resolved through
 * the same system -> tenant -> property inheritance the public route uses.
 * Pre-0021 schemas have no Wordsmith catalog; callers then fall back to the
 * legacy editorial feature content.
 */
export async function loadGuestAppCopyItems(
  db: D1Database,
  tenantId: string,
  locationId: string | null = null,
): Promise<GuestAppCopyItem[]> {
  const catalog = await db.prepare(
    "SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='sys_app_copy'",
  ).first();
  if (!catalog) return [];
  const [definitions, overrides, icons] = await Promise.all([
    loadDefinitions(db),
    loadOverrides(db, tenantId, locationId),
    loadIconAvailability(db, tenantId),
  ]);
  return definitions.map((definition) => {
    const view = mapDefinition(definition, overrides.tenant.get(definition.copy_key), overrides.property.get(definition.copy_key), icons, locationId);
    return {
      copyKey: view.copyKey,
      groupName: view.groupName,
      portalName: view.portalName,
      valueType: view.valueType,
      text: view.valueType === "text" ? view.effectiveText : null,
      iconPath: view.valueType === "icon" ? view.effectiveIconPath : null,
    };
  });
}

/** Guest read: effective copy only, never drafts or admin metadata. */
export async function guestAppCopy(ctx: AppCopyCtx): Promise<Response> {
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const tenantId = ctx.env.TENANT_ID?.trim() || "urban-cowboy";
  let location = requestedProperty(ctx.request);
  if (location instanceof Response) return json({ error: "invalid_location" }, 400);
  if (!location) {
    const properties = new URL(ctx.request.url).searchParams.getAll("property");
    if (properties.length > 1 || (properties.length === 1 && (!properties[0] || properties[0] !== properties[0].trim()))) {
      return json({ error: "invalid_property" }, 400);
    }
    if (properties.length === 1) {
      location = await resolvePropertyLocationId(db, ctx.env, tenantId, properties[0]);
      if (!location) return json({ error: "property_not_found" }, 404);
    }
  }
  if (location && !(await ownedLocation(db, tenantId, location))) {
    return json({ error: "invalid_location" }, 400);
  }
  const items = await loadGuestAppCopyItems(db, tenantId, location);
  return new Response(JSON.stringify({ items }), { status: 200, headers: guestHeaders });
}

/**
 * Effective Policy Language text overrides for the guest policy route.
 * Only tenant/property overrides are returned; canonical D1 policy revisions
 * remain the base copy. D1 read/schema failures are surfaced to the route.
 */
export async function loadPolicyLanguageOverrides(
  db: D1Database,
  tenantId: string,
  locationId?: string | null,
): Promise<Partial<PolicyLanguage>> {
  const knownLocation = locationId
    ? await db.prepare("SELECT 1 AS present FROM locations WHERE tenant_id = ?1 AND id = ?2 LIMIT 1")
      .bind(tenantId, locationId).first()
    : null;
  if (locationId && !knownLocation) throw new Error("property_not_found");
  const rows = locationId
    ? await db.prepare(
      `SELECT e.copy_key, e.effective_text
         FROM effective_app_copy_locations e
         JOIN sys_app_copy s ON s.copy_key=e.copy_key
        WHERE e.tenant_id=?1 AND e.location_id=?2 AND s.group_id='policy-language'
          AND e.value_type='text' AND e.source<>'system'`,
    ).bind(tenantId, locationId).all()
    : await db.prepare(
      `SELECT e.copy_key, e.effective_text
         FROM effective_app_copy e
         JOIN sys_app_copy s ON s.copy_key=e.copy_key
        WHERE e.tenant_id=?1 AND s.group_id='policy-language'
          AND e.value_type='text' AND e.source<>'system'`,
    ).bind(tenantId).all();
  const result: Partial<PolicyLanguage> = {};
  for (const row of rows.results ?? []) {
    const field = POLICY_LANGUAGE_COPY_FIELDS[String(row.copy_key) as keyof typeof POLICY_LANGUAGE_COPY_FIELDS];
    const text = String(row.effective_text ?? "");
    // Keep the established guest-safe rule: blank policy copy inherits.
    if (field && text.trim()) result[field] = text;
  }
  return result;
}
