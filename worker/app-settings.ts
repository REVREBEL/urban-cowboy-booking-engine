/** Tenant-scoped application setting registry with explicit location assignments. */
import { z } from "zod";
import type { Env } from "./mews/_lib.ts";
import { authorizePortfolioRequest } from "./auth.ts";
import { ENGINE_OPTION_KEYS, parseLocationOverrideKey } from "../src/shared/engine-options.ts";

export type SettingsRegistryCtx = { request: Request; env: Env };
export type SettingsRegistryAuthorize = typeof authorizePortfolioRequest;

const settingInput = z.object({
  settingKey: z.string().trim().min(1).max(160).regex(/^[a-z][a-z0-9_.-]*$/),
  groupName: z.string().trim().min(1).max(120),
  portalName: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable(),
  valueType: z.enum(["boolean", "string", "number", "json"]),
  defaultValue: z.unknown(),
  value: z.unknown().nullable(),
  enabled: z.boolean(),
  isGlobal: z.boolean(),
  targetTable: z.string().trim().min(1).max(120).regex(/^[a-z][a-z0-9_]*$/).nullable(),
  targetId: z.string().trim().min(1).max(200).nullable(),
  locationIds: z.array(z.string().min(1).max(200)).max(100),
}).strict().superRefine((value, ctx) => {
  if (["booking.visual_rate_product_card", "booking.rate_geo_targeting", "booking.configurable_rate_cards", "booking.member_rates"].includes(value.settingKey) &&
      (!value.isGlobal || value.valueType !== "boolean" || value.targetTable !== null)) {
    ctx.addIssue({ code: "custom", message: "rate_card_global_boolean_required" });
  }
  if ((value.targetTable === null) !== (value.targetId === null)) {
    ctx.addIssue({ code: "custom", message: "target_table_and_id_required_together" });
  }
  if (value.isGlobal && value.locationIds.length) {
    ctx.addIssue({ code: "custom", message: "global_settings_have_no_locations" });
  }
  if (new Set(value.locationIds).size !== value.locationIds.length) {
    ctx.addIssue({ code: "custom", message: "duplicate_location" });
  }
  const matches = (candidate: unknown) =>
    value.valueType === "json" ||
    (value.valueType === "boolean" && typeof candidate === "boolean") ||
    (value.valueType === "string" && typeof candidate === "string") ||
    (value.valueType === "number" && typeof candidate === "number" && Number.isFinite(candidate));
  if (!matches(value.defaultValue) || (value.value !== null && !matches(value.value))) {
    ctx.addIssue({ code: "custom", message: "setting_value_type_mismatch" });
  }
  try {
    if (JSON.stringify(value.defaultValue) === undefined ||
        (value.value !== null && JSON.stringify(value.value) === undefined)) {
      ctx.addIssue({ code: "custom", message: "value_not_json_serializable" });
    }
  } catch {
    ctx.addIssue({ code: "custom", message: "value_not_json_serializable" });
  }
});
export type AppSettingInput = z.infer<typeof settingInput>;

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store, private" };
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });

async function principalFor(ctx: SettingsRegistryCtx, authorize: SettingsRegistryAuthorize) {
  const result = await authorize(ctx.request, ctx.env, "admin");
  return result instanceof Response || result.authorizedProperties === "all" ? result : respond({error:"forbidden"},403);
}

function mapSetting(row: any, locations: string[]) {
  return {
    id: row.id,
    settingKey: row.setting_key,
    groupName: row.group_name,
    portalName: row.portal_name,
    description: row.description,
    valueType: row.value_type,
    defaultValue: JSON.parse(row.default_value),
    value: row.value === null ? null : JSON.parse(row.value),
    enabled: row.enabled === 1,
    isGlobal: row.is_global === 1,
    targetTable: row.target_table,
    targetId: row.target_id,
    locationIds: locations,
    updatedAt: row.updated_at,
  };
}

export async function listAppSettings(
  ctx: SettingsRegistryCtx,
  authorize: SettingsRegistryAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize);
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return respond({ error: "D1 not configured" }, 503);
  const [settings, assignments, locations] = await Promise.all([
    db.prepare("SELECT * FROM app_settings WHERE tenant_id = ?1 ORDER BY group_name COLLATE NOCASE, portal_name COLLATE NOCASE, id")
      .bind(principal.tenantId).all(),
    db.prepare("SELECT setting_id, location_id FROM app_settings_locations WHERE tenant_id = ?1 ORDER BY location_id")
      .bind(principal.tenantId).all(),
    db.prepare("SELECT id, slug, name FROM locations WHERE tenant_id = ?1 ORDER BY name, id")
      .bind(principal.tenantId).all(),
  ]);
  const bySetting = new Map<string, string[]>();
  for (const row of assignments.results ?? []) {
    const settingId = String(row.setting_id);
    const list = bySetting.get(settingId) ?? [];
    list.push(String(row.location_id));
    bySetting.set(settingId, list);
  }
  return respond({
    items: (settings.results ?? []).map((row) => mapSetting(row, bySetting.get(String(row.id)) ?? [])),
    locations: locations.results ?? [],
  });
}

async function validatedInput(ctx: SettingsRegistryCtx): Promise<AppSettingInput | Response> {
  let raw: unknown;
  try { raw = await ctx.request.json(); }
  catch { return respond({ error: "invalid_json" }, 400); }
  const parsed = settingInput.safeParse(raw);
  if (!parsed.success) return respond({ error: "invalid_setting", issues: parsed.error.issues }, 400);
  return parsed.data;
}

async function locationsOwned(db: D1Database, tenantId: string, ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const found = await db.prepare(`SELECT id FROM locations WHERE tenant_id = ?1 AND id IN (${ids.map((_,i)=>`?${i+2}`).join(",")})`)
    .bind(tenantId, ...ids).all();
  return new Set((found.results ?? []).map((x) => x.id)).size === ids.length;
}

function params(value: AppSettingInput) {
  return [value.settingKey, value.groupName, value.portalName, value.description,
    value.valueType, JSON.stringify(value.defaultValue),
    value.value === null ? null : JSON.stringify(value.value),
    value.enabled ? 1 : 0, value.isGlobal ? 1 : 0,
    value.targetTable, value.targetId] as const;
}

export async function saveAppSetting(
  ctx: SettingsRegistryCtx,
  id: string | null,
  authorize: SettingsRegistryAuthorize = authorizePortfolioRequest,
): Promise<Response> {
  const principal = await principalFor(ctx, authorize);
  if (principal instanceof Response) return principal;
  const input = await validatedInput(ctx);
  if (input instanceof Response) return input;
  // COW-146: typed Engine Options must be written through the definition-driven
  // endpoint. The generic registry editor may rename keys/value types and would
  // otherwise break resolution or create wrongly typed rows.
  if (ENGINE_OPTION_KEYS.has(input.settingKey) || parseLocationOverrideKey(input.settingKey)) {
    return respond({ error: "typed_engine_option_write_via_registry_forbidden" }, 400);
  }
  const db = ctx.env.DB;
  if (!db) return respond({ error: "D1 not configured" }, 503);
  if (!await locationsOwned(db, principal.tenantId, input.locationIds)) {
    return respond({ error: "invalid_location" }, 400);
  }
  if (id && !await db.prepare("SELECT id FROM app_settings WHERE id=?1 AND tenant_id=?2")
    .bind(id, principal.tenantId).first()) return respond({ error: "not_found" }, 404);
  const settingId = id ?? crypto.randomUUID();
  const bindings = params(input);
  const statements: D1PreparedStatement[] = [
    id
      ? db.prepare(`UPDATE app_settings SET setting_key=?1, group_name=?2, portal_name=?3, description=?4,
          value_type=?5, default_value=?6, value=?7, enabled=?8, is_global=?9,
          target_table=?10, target_id=?11, updated_at=datetime('now')
          WHERE id=?12 AND tenant_id=?13`).bind(...bindings, settingId, principal.tenantId)
      : db.prepare(`INSERT INTO app_settings (setting_key, group_name, portal_name, description,
          value_type, default_value, value, enabled, is_global, target_table, target_id, id, tenant_id)
          VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)`)
          .bind(...bindings, settingId, principal.tenantId),
    db.prepare("DELETE FROM app_settings_locations WHERE setting_id=?1 AND tenant_id=?2")
      .bind(settingId, principal.tenantId),
  ];
  if (!input.isGlobal) for (const locationId of input.locationIds) {
    statements.push(db.prepare("INSERT INTO app_settings_locations(tenant_id,setting_id,location_id) VALUES (?1,?2,?3)")
      .bind(principal.tenantId, settingId, locationId));
  }
  try { await db.batch(statements); }
  catch (error) {
    if (/UNIQUE constraint failed/i.test(String(error))) return respond({ error: "setting_key_conflict" }, 409);
    if (/FOREIGN KEY constraint failed|global_setting_cannot_have_locations|visual_rate_product_card_global_boolean_required|rate_card_global_boolean_required|member_rates_global_boolean_required/i.test(String(error))) {
      return respond({ error: "invalid_setting_relationship" }, 400);
    }
    throw error;
  }
  return respond({ id: settingId, ...input }, id ? 200 : 201);
}

/** Resolve one setting for a property without relying on portal/client controls.
 * No location means only explicitly global settings can apply.
 */
export async function resolveAppSetting(
  db: D1Database, tenantId: string, settingKey: string, locationId: string | null,
): Promise<{ enabled: boolean; value: unknown; source: "custom" | "default" } | null> {
  const row = await db.prepare(`
    SELECT s.*, EXISTS (
      SELECT 1 FROM app_settings_locations l
      WHERE l.tenant_id=s.tenant_id AND l.setting_id=s.id AND l.location_id=?3
    ) AS location_allowed
    FROM app_settings s
    WHERE s.tenant_id=?1 AND s.setting_key=?2
  `).bind(tenantId, settingKey, locationId).first() as any | null;
  if (!row) return null;
  const active = row.enabled === 1 && (row.is_global === 1 || (locationId !== null && row.location_allowed === 1));
  const custom = active && row.value !== null;
  return {
    enabled: active,
    value: custom ? JSON.parse(row.value) : JSON.parse(row.default_value),
    source: custom ? "custom" : "default",
  };
}
