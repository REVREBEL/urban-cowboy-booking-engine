/**
 * COW-146 — Engine Options resolver and typed sparse override writer.
 *
 * Definitions come from `sys_app_settings` when the v10/v12 catalog is present
 * and from the checked-in v10 manifest mirror otherwise. Tenant overrides live
 * in `app_settings`; property overrides live in `app_settings_locations`
 * (candidate schema) or, on the deployed eight-migration D1 whose assignment
 * table has no value column, in a same-tenant derived `app_settings` row with a
 * `locations` target. Untouched controls never create rows.
 */
import { z } from "zod";
import type { Env } from "./mews/_lib.ts";
import { authorizePortfolioRequest, authorizeScopedRequest } from "./auth.ts";
import { readTenantImageConfig } from "./image-config.ts";
import {
  CONFIGURABLE_RATE_CARDS_KEY,
  ENGINE_OPTION_DEFINITIONS,
  getEngineOptionDefinition,
  isValidEngineOptionValue,
  locationOverrideKey,
  parseLocationOverrideKey,
  type EngineOptionDefinition,
  type EngineOptionValue,
} from "../src/shared/engine-options.ts";

export type EngineOptionsCtx = { request: Request; env: Env };
export type EngineOptionsAuthorize = typeof authorizePortfolioRequest;

type ValueSource = "system" | "tenant" | "property";
export interface EngineOptionResolved {
  value: EngineOptionValue;
  source: ValueSource;
  configured: boolean;
  enabled: boolean;
  /** Distinguishes an absent override row from an existing disabled one. */
  rowPresent: boolean;
}
export interface EngineOptionView extends EngineOptionDefinition {
  tenant: EngineOptionResolved;
  properties: Record<string, EngineOptionResolved>;
}
export interface EngineOptionsPayload {
  definitions: EngineOptionView[];
  locations: Array<{ id: string; slug: string; name: string }>;
  rateCardsEnabled: boolean;
}

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store, private" };
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

/** Deployed migrations pin these keys to global booleans until COW-157 migrates the geo setting. */
const LEGACY_GLOBAL_KEYS = new Set([
  CONFIGURABLE_RATE_CARDS_KEY,
  "booking.rate_geo_targeting",
  "booking.member_rates",
]);

interface SchemaInfo {
  candidate: boolean;
  hasLocationValue: boolean;
  /** COW-157 migration present: Rate Geo Targeting is property-scoped again. */
  policyTargetingMigrated: boolean;
  tenantColumns: Set<string>;
}

async function schemaInfo(db: D1Database): Promise<SchemaInfo> {
  const [sys, locationColumns, tenantColumns, policyTargeting] = await Promise.all([
    db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='sys_app_settings'").first(),
    db.prepare("PRAGMA table_info(app_settings_locations)").all(),
    db.prepare("PRAGMA table_info(app_settings)").all(),
    db.prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='sys_geo_regions'").first(),
  ]);
  const locationNames = new Set((locationColumns.results ?? []).map((column: any) => String(column.name)));
  return {
    candidate: Boolean(sys) && locationNames.has("value"),
    hasLocationValue: locationNames.has("value"),
    policyTargetingMigrated: Boolean(policyTargeting),
    tenantColumns: new Set((tenantColumns.results ?? []).map((column: any) => String(column.name))),
  };
}

async function definitionsFor(db: D1Database, info: SchemaInfo): Promise<EngineOptionDefinition[]> {
  if (!info.candidate) return [...ENGINE_OPTION_DEFINITIONS];
  const rows = await db.prepare(
    "SELECT setting_key,group_name,portal_name,description,value_type,default_value,is_global FROM sys_app_settings",
  ).all();
  const byKey = new Map((rows.results ?? []).map((row: any) => [String(row.setting_key), row]));
  return ENGINE_OPTION_DEFINITIONS.map((definition) => {
    const row = byKey.get(definition.settingKey) as any | undefined;
    if (!row) return definition;
    let defaultValue = definition.defaultValue;
    try { defaultValue = JSON.parse(row.default_value); } catch { /* keep v10 mirror */ }
    return {
      ...definition,
      groupName: typeof row.group_name === "string" ? row.group_name : definition.groupName,
      portalName: typeof row.portal_name === "string" ? row.portal_name : definition.portalName,
      description: typeof row.description === "string" ? row.description : definition.description,
      valueType: row.value_type === "string" || row.value_type === "boolean" ? row.value_type : definition.valueType,
      defaultValue,
      isGlobal: row.is_global === 1,
    };
  });
}

function parseValue(raw: unknown, fallback: EngineOptionValue): EngineOptionValue {
  if (typeof raw === "string") {
    try { const parsed = JSON.parse(raw); return parsed === null ? fallback : parsed; }
    catch { return fallback; }
  }
  return fallback;
}

function resolve(
  definition: EngineOptionDefinition,
  tenantRow: any | undefined,
  propertyRow: any | undefined,
): EngineOptionResolved {
  // A disabled tenant setting gates the capability for every property.
  if (tenantRow && tenantRow.enabled !== 1) {
    return { value: definition.defaultValue, source: "system", configured: false, enabled: false, rowPresent: true };
  }
  // Assignment-only rows on deployed D1 have no value; prefer a derived value row.
  if (propertyRow && propertyRow.value !== null && propertyRow.value !== undefined && propertyRow.enabled !== 0) {
    return { value: parseValue(propertyRow.value, definition.defaultValue), source: "property", configured: true, enabled: true, rowPresent: Boolean(tenantRow) };
  }
  if (tenantRow && tenantRow.value !== null && tenantRow.value !== undefined) {
    return { value: parseValue(tenantRow.value, definition.defaultValue), source: "tenant", configured: true, enabled: true, rowPresent: true };
  }
  return { value: definition.defaultValue, source: "system", configured: false, enabled: true, rowPresent: Boolean(tenantRow) };
}

async function principalFor(ctx: EngineOptionsCtx, authorize: EngineOptionsAuthorize) {
  const result = await authorize(ctx.request, ctx.env, "admin");
  return result instanceof Response || result.authorizedProperties === "all" ? result : respond({ error: "forbidden" }, 403);
}

export async function listEngineOptions(
  ctx: EngineOptionsCtx,
  authorize: EngineOptionsAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return respond({ error: "D1 not configured" }, 503);
  const info = await schemaInfo(db);
  const [definitions, settings, assignments, locations] = await Promise.all([
    definitionsFor(db, info),
    db.prepare("SELECT id,setting_key,value,enabled,is_global FROM app_settings WHERE tenant_id=?1").bind(principal.tenantId).all(),
    info.hasLocationValue
      ? db.prepare(`SELECT l.setting_id,l.location_id,l.value,l.enabled,s.setting_key
          FROM app_settings_locations l JOIN app_settings s ON s.tenant_id=l.tenant_id AND s.id=l.setting_id
          WHERE l.tenant_id=?1`).bind(principal.tenantId).all()
      : db.prepare(`SELECT l.setting_id,l.location_id,s.setting_key
          FROM app_settings_locations l JOIN app_settings s ON s.tenant_id=l.tenant_id AND s.id=l.setting_id
          WHERE l.tenant_id=?1`).bind(principal.tenantId).all(),
    db.prepare("SELECT id,slug,name FROM locations WHERE tenant_id=?1 ORDER BY name,id").bind(principal.tenantId).all(),
  ]);

  const settingsByKey = new Map((settings.results ?? []).map((row: any) => [String(row.setting_key), row]));
  const locationsList = (locations.results ?? []).map((row: any) => ({
    id: String(row.id), slug: String(row.slug), name: String(row.name),
  }));
  const assignmentByKey = new Map<string, Map<string, any>>();
  for (const row of assignments.results ?? []) {
    const key = String((row as any).setting_key);
    const byLocation = assignmentByKey.get(key) ?? new Map<string, any>();
    byLocation.set(String((row as any).location_id), row);
    assignmentByKey.set(key, byLocation);
  }

  const views = definitions.map((definition) => {
    const tenantRow = settingsByKey.get(definition.settingKey);
    const properties: Record<string, EngineOptionResolved> = {};
    if (!definition.isGlobal) for (const location of locationsList) {
      const assigned = assignmentByKey.get(definition.settingKey)?.get(location.id);
      const derived = info.hasLocationValue ? undefined : settingsByKey.get(locationOverrideKey(definition.settingKey, location.id));
      // Deployed D1 assignments carry no value; the derived row is the override.
      const propertyRow = assigned && "value" in assigned ? assigned : derived;
      properties[location.id] = resolve(definition, tenantRow, propertyRow);
    }
    return { ...definition, tenant: resolve(definition, tenantRow, undefined), properties };
  });
  const rateCards = views.find((view) => view.settingKey === CONFIGURABLE_RATE_CARDS_KEY);
  const payload: EngineOptionsPayload = {
    definitions: views,
    locations: locationsList,
    rateCardsEnabled: rateCards?.tenant.enabled === true && rateCards.tenant.value === true,
  };
  return respond(payload);
}

const writeInput = z.object({
  settingKey: z.string().trim().min(1).max(160),
  value: z.unknown(),
  locationId: z.string().trim().min(1).max(200).nullable().optional(),
}).strict();

export async function saveEngineOption(
  ctx: EngineOptionsCtx,
  authorize: EngineOptionsAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize);
  if (principal instanceof Response) return principal;
  let raw: unknown;
  try { raw = await ctx.request.json(); }
  catch { return respond({ error: "invalid_json" }, 400); }
  const parsed = writeInput.safeParse(raw);
  if (!parsed.success) return respond({ error: "invalid_option", issues: parsed.error.issues }, 400);
  const definition = getEngineOptionDefinition(parsed.data.settingKey);
  if (!definition) return respond({ error: "unknown_setting" }, 400);
  if (!isValidEngineOptionValue(definition, parsed.data.value)) return respond({ error: "invalid_value_type" }, 400);
  const locationId = parsed.data.locationId ?? null;
  if (locationId && definition.isGlobal) return respond({ error: "global_setting_cannot_have_locations" }, 400);

  const db = ctx.env.DB;
  if (!db) return respond({ error: "D1 not configured" }, 503);
  const info = await schemaInfo(db);
  if (locationId) {
    const owned = await db.prepare("SELECT id FROM locations WHERE tenant_id=?1 AND id=?2").bind(principal.tenantId, locationId).first();
    if (!owned) return respond({ error: "invalid_location" }, 400);
  }
  const valueJson = JSON.stringify(parsed.data.value);
  const existing = await db.prepare("SELECT id FROM app_settings WHERE tenant_id=?1 AND setting_key=?2")
    .bind(principal.tenantId, definition.settingKey).first() as any | null;
  const parentId = existing?.id ?? crypto.randomUUID();
  // Deployed migrations require three v10 property settings to remain global booleans.
  // COW-157 restores Rate Geo Targeting to its property-capable definition.
  const legacyGlobal =
    LEGACY_GLOBAL_KEYS.has(definition.settingKey) &&
    !(definition.settingKey === "booking.rate_geo_targeting" && info.policyTargetingMigrated);
  const physicalGlobal = !info.candidate && legacyGlobal ? 1 : (definition.isGlobal ? 1 : 0);
  const statements: D1PreparedStatement[] = [];

  // A property-only save must never rewrite an existing parent: that would
  // re-enable a disabled tenant setting and could overwrite a concurrent
  // tenant edit. The parent is created sparsely only when the location FK
  // requires it. Tenant saves use one atomic upsert with no captured value.
  if (!locationId || !existing) {
    const parentValueJson = locationId ? null : valueJson;
    if (info.tenantColumns.has("group_name")) {
      statements.push(db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,
          value_type,default_value,value,enabled,is_global,target_table,target_id)
          VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,1,?10,NULL,NULL)
          ON CONFLICT(tenant_id,setting_key) DO UPDATE SET
            value=excluded.value,enabled=1,value_type=excluded.value_type,
            is_global=excluded.is_global,updated_at=datetime('now')`)
        .bind(parentId, principal.tenantId, definition.settingKey, definition.groupName, definition.portalName,
          definition.description, definition.valueType, JSON.stringify(definition.defaultValue), parentValueJson, physicalGlobal));
    } else {
      statements.push(db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value,enabled)
          VALUES (?1,?2,?3,?4,?5,?6,1)
          ON CONFLICT(tenant_id,setting_key) DO UPDATE SET
            value=excluded.value,enabled=1,value_type=excluded.value_type,
            is_global=excluded.is_global,updated_at=datetime('now')`)
        .bind(parentId, principal.tenantId, definition.settingKey, definition.valueType, physicalGlobal, parentValueJson));
    }
  }

  if (locationId) {
    if (info.hasLocationValue) {
      statements.push(db.prepare(`INSERT INTO app_settings_locations
        (tenant_id,setting_id,location_id,value_type,value,enabled)
        VALUES (?1,?2,?3,?4,?5,1)
        ON CONFLICT(tenant_id,setting_id,location_id) DO UPDATE SET
          value_type=excluded.value_type,value=excluded.value,enabled=1,updated_at=datetime('now')`)
        .bind(principal.tenantId, parentId, locationId, definition.valueType, valueJson));
    } else {
      const derivedKey = locationOverrideKey(definition.settingKey, locationId);
      const derived = await db.prepare("SELECT id FROM app_settings WHERE tenant_id=?1 AND setting_key=?2")
        .bind(principal.tenantId, derivedKey).first() as any | null;
      const derivedId = derived?.id ?? crypto.randomUUID();
      if (info.tenantColumns.has("group_name")) {
        statements.push(derived
          ? db.prepare(`UPDATE app_settings SET value=?1,value_type=?2,enabled=1,updated_at=datetime('now') WHERE id=?3 AND tenant_id=?4`)
            .bind(valueJson, definition.valueType, derivedId, principal.tenantId)
          : db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,group_name,portal_name,description,
              value_type,default_value,value,enabled,is_global,target_table,target_id)
              VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,1,0,'locations',?10)`)
            .bind(derivedId, principal.tenantId, derivedKey, definition.groupName, `${definition.portalName} (property)`,
              definition.description, definition.valueType, JSON.stringify(definition.defaultValue), valueJson, locationId));
      } else {
        statements.push(derived
          ? db.prepare(`UPDATE app_settings SET value=?1,value_type=?2,enabled=1,updated_at=datetime('now') WHERE id=?3 AND tenant_id=?4`)
            .bind(valueJson, definition.valueType, derivedId, principal.tenantId)
          : db.prepare(`INSERT INTO app_settings(id,tenant_id,setting_key,value_type,is_global,value,enabled,target_table,target_id)
              VALUES (?1,?2,?3,?4,0,?5,1,'locations',?6)`)
            .bind(derivedId, principal.tenantId, derivedKey, definition.valueType, valueJson, locationId));
      }
      if (physicalGlobal === 0) {
        statements.push(db.prepare(`INSERT OR IGNORE INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES (?1,?2,?3)`)
          .bind(principal.tenantId, parentId, locationId));
      }
    }
  }

  try { await db.batch(statements); }
  catch (error) {
    const message = String(error);
    if (/UNIQUE|CONSTRAINT|FOREIGN KEY|global_setting_cannot_have_locations|global_boolean_required/i.test(message)) {
      return respond({ error: "invalid_setting_relationship" }, 400);
    }
    throw error;
  }
  return respond({
    settingKey: definition.settingKey,
    value: parsed.data.value,
    source: locationId ? "property" : "tenant",
    locationId,
  });
}

/** Resolve one option's effective state without trusting client-side controls. */
export async function engineOptionState(
  db: D1Database,
  tenantId: string,
  settingKey: string,
  locationId: string | null = null,
): Promise<EngineOptionResolved> {
  const definition = getEngineOptionDefinition(settingKey);
  if (!definition) return { value: false, source: "system", configured: false, enabled: false, rowPresent: false };
  const info = await schemaInfo(db);
  const tenantRow = await db.prepare("SELECT value,enabled FROM app_settings WHERE tenant_id=?1 AND setting_key=?2")
    .bind(tenantId, settingKey).first() as any | null;
  let propertyRow: any | null = null;
  if (locationId && !definition.isGlobal) {
    if (info.hasLocationValue) {
      propertyRow = await db.prepare(`SELECT l.value,l.enabled FROM app_settings_locations l
        JOIN app_settings s ON s.tenant_id=l.tenant_id AND s.id=l.setting_id
        WHERE l.tenant_id=?1 AND l.location_id=?2 AND s.setting_key=?3`)
        .bind(tenantId, locationId, settingKey).first() as any | null;
    } else {
      propertyRow = await db.prepare("SELECT value,enabled FROM app_settings WHERE tenant_id=?1 AND setting_key=?2")
        .bind(tenantId, locationOverrideKey(settingKey, locationId)).first() as any | null;
    }
  }
  return resolve(definition, tenantRow ?? undefined, propertyRow ?? undefined);
}

export async function engineOptionValue(
  db: D1Database,
  tenantId: string,
  settingKey: string,
  locationId: string | null = null,
): Promise<EngineOptionValue> {
  return (await engineOptionState(db, tenantId, settingKey, locationId)).value;
}

export async function engineOptionEnabled(
  db: D1Database | undefined,
  tenantId: string,
  settingKey: string,
  locationId: string | null = null,
): Promise<boolean> {
  if (!db) return false;
  try {
    const state = await engineOptionState(db, tenantId, settingKey, locationId);
    return state.enabled && state.value === true;
  } catch (error) {
    // Fail closed, but make a resolver/D1 outage distinguishable from an
    // intentionally disabled flag in the Worker logs.
    console.warn("[engine-options] flag resolution failed", settingKey, error);
    return false;
  }
}

export type RateCardsRuntimeState = "unconfigured" | "enabled" | "disabled";

/** Single decision point used by the rate-cards route and its tests. */
export function rateCardsRouteDecision(runtime: RateCardsRuntimeState): {
  serveCards: boolean;
  cacheControl?: string;
} {
  if (runtime === "disabled") return { serveCards: false };
  return { serveCards: true, cacheControl: runtime === "unconfigured" ? undefined : "no-store" };
}

/**
 * Unconfigured keeps the current published D1 presentation authoritative;
 * only an explicit tenant save changes the configurable-card runtime path.
 */
export async function rateCardsRuntimeState(
  db: D1Database | undefined,
  tenantId: string,
): Promise<RateCardsRuntimeState> {
  if (!db) return "unconfigured";
  try {
    const state = await engineOptionState(db, tenantId, CONFIGURABLE_RATE_CARDS_KEY);
    // An existing disabled row is explicit Off, not an unset control.
    if (!state.enabled) return "disabled";
    if (!state.configured) return "unconfigured";
    return state.value === true ? "enabled" : "disabled";
  } catch (error) {
    console.warn("[engine-options] rate-cards runtime state failed", error);
    return "unconfigured";
  }
}

/** Read-only, non-sensitive flag view for viewers and guest consumers. */
export async function engineOptionFlags(tenantId: string, db: D1Database | undefined) {
  const state = await rateCardsRuntimeState(db, tenantId);
  return {
    rateCardsEnabled: state === "enabled",
    rateCardsConfigured: state !== "unconfigured",
    rateCardsState: state,
  };
}

export async function engineOptionFlagsResponse(
  env: Env,
  request?: Request,
  authorize = authorizeScopedRequest,
): Promise<Response> {
  const params = request ? new URL(request.url).searchParams : null;
  let tenantId = env.TENANT_ID?.trim() || "urban-cowboy";
  if (params?.get("scope") === "admin" && request) {
    const principal = await authorize(request, env, "viewer");
    if (principal instanceof Response) return principal;
    tenantId = principal.tenantId;
  }
  const flags = await engineOptionFlags(tenantId, env.DB);
  if (params?.get("include") !== "image-config") return respond(flags);
  // Guest requests use the deployment tenant, never caller-provided tenant IDs.
  const imageTenant = params?.get("scope") === "admin" ? tenantId : env.TENANT_ID?.trim();
  if (!env.DB || !imageTenant) return respond({ error: "image_config_unavailable" }, 503);
  try {
    return respond({ ...flags, imageConfig: await readTenantImageConfig(env.DB, imageTenant) });
  } catch {
    return respond({ error: "image_config_unavailable" }, 503);
  }
}
