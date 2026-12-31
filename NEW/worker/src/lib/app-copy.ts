import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { Env } from "../types/env.ts";
import { resolvePropertyLocationId, resolveTenantId } from "./guest-scope.ts";

const appCopyTable = sqliteTable("app_copy", {
  id: text("id").notNull(),
  tenant_id: text("tenant_id").notNull(),
  copy_key: text("copy_key").notNull(),
  custom_text: text("custom_text"),
  icon_id: text("icon_id"),
});

const appCopyLocationsTable = sqliteTable("app_copy_locations", {
  tenant_id: text("tenant_id").notNull(),
  copy_id: text("copy_id").notNull(),
  location_id: text("location_id").notNull(),
  custom_text: text("custom_text"),
  icon_id: text("icon_id"),
});

interface DefinitionRow {
  copy_key: string;
  group_name?: string | null;
  catalog_group_name?: string | null;
  portal_name: string;
  default_text: string;
  value_type: "text" | "icon";
  default_icon_path: string | null;
  sort_order: number;
}

interface OverrideRow {
  copy_key: string;
  custom_text: string | null;
  icon_id: string | null;
}

interface IconAvailability {
  isGlobal: boolean;
  locationIds: Set<string>;
}

const json = (body: unknown, status = 200, cacheControl = "no-store, private") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": cacheControl },
  });

function requestedLocationParam(request: Request): string | null | "invalid" {
  const params = new URL(request.url).searchParams;
  const values = [
    ...params.getAll("location"),
    ...params.getAll("location_id"),
    ...params.getAll("locationId"),
  ];
  if (values.length === 0) return null;
  if (values.length > 1) return "invalid";
  const candidate = values[0];
  if (!candidate || candidate !== candidate.trim()) return "invalid";
  return candidate;
}

function iconAvailable(
  icons: Map<string, IconAvailability>,
  iconId: string | null,
  locationId: string | null,
): boolean {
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

async function loadIconAvailability(
  db: D1Database,
  tenantId: string,
): Promise<Map<string, IconAvailability>> {
  const [icons, locations] = await Promise.all([
    db
      .prepare("SELECT id, is_global FROM icons WHERE tenant_id = ?1 AND status = 'active'")
      .bind(tenantId)
      .all(),
    db
      .prepare("SELECT icon_id, location_id FROM icon_locations WHERE tenant_id = ?1")
      .bind(tenantId)
      .all(),
  ]);
  const map = new Map<string, IconAvailability>();
  for (const row of icons.results ?? []) {
    map.set(String(row.id), { isGlobal: Number(row.is_global) === 1, locationIds: new Set() });
  }
  for (const row of locations.results ?? []) {
    map.get(String(row.icon_id))?.locationIds.add(String(row.location_id));
  }
  return map;
}

async function loadOverrides(
  db: D1Database,
  tenantId: string,
  locationId: string | null,
): Promise<{ tenant: Map<string, OverrideRow>; property: Map<string, OverrideRow> }> {
  const orm = drizzle(db);
  const tenantSql = orm
    .select({
      copy_key: appCopyTable.copy_key,
      custom_text: appCopyTable.custom_text,
      icon_id: appCopyTable.icon_id,
    })
    .from(appCopyTable)
    .where(eq(appCopyTable.tenant_id, tenantId))
    .toSQL();
  const tenantRows = await db
    .prepare(tenantSql.sql)
    .bind(...tenantSql.params)
    .all<OverrideRow>();

  const propertySql = locationId
    ? orm
        .select({
          copy_key: appCopyTable.copy_key,
          custom_text: appCopyLocationsTable.custom_text,
          icon_id: appCopyLocationsTable.icon_id,
        })
        .from(appCopyLocationsTable)
        .innerJoin(
          appCopyTable,
          and(
            eq(appCopyTable.tenant_id, appCopyLocationsTable.tenant_id),
            eq(appCopyTable.id, appCopyLocationsTable.copy_id),
          ),
        )
        .where(
          and(
            eq(appCopyLocationsTable.tenant_id, tenantId),
            eq(appCopyLocationsTable.location_id, locationId),
          ),
        )
        .toSQL()
    : null;
  const propertyRows = propertySql
    ? await db
        .prepare(propertySql.sql)
        .bind(...propertySql.params)
        .all<OverrideRow>()
    : { results: [] };

  const toMap = (rows: OverrideRow[]) => new Map(rows.map((row) => [row.copy_key, row]));
  return { tenant: toMap(tenantRows.results ?? []), property: toMap(propertyRows.results ?? []) };
}

/** Guest read: effective copy only, never drafts or admin metadata. */
export async function serveGuestAppCopy(request: Request, env: Env): Promise<Response> {
  const db = env.DB;
  if (!db) return json({ error: "d1_not_configured" }, 503);
  const tenantId = resolveTenantId(env);
  let location = requestedLocationParam(request);
  if (location === "invalid") return json({ error: "invalid_location" }, 400);

  if (!location) {
    const properties = new URL(request.url).searchParams.getAll("property");
    if (
      properties.length > 1 ||
      (properties.length === 1 && (!properties[0] || properties[0] !== properties[0].trim()))
    ) {
      return json({ error: "invalid_property" }, 400);
    }
    if (properties.length === 1) {
      location = await resolvePropertyLocationId(db, env, tenantId, properties[0]);
      if (!location) return json({ error: "property_not_found" }, 404);
    }
  }

  if (location) {
    const exists = await db
      .prepare("SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2")
      .bind(tenantId, location)
      .first();
    if (!exists) return json({ error: "invalid_location" }, 400);
  }

  const catalog = await db
    .prepare("SELECT 1 AS present FROM sqlite_master WHERE type='table' AND name='sys_app_copy'")
    .first();
  if (!catalog) {
    return json({ items: [] }, 200, "public, max-age=60, s-maxage=300");
  }

  const [defResult, overrides, icons] = await Promise.all([
    db
      .prepare(
        `SELECT s.copy_key, s.group_name, s.portal_name, s.default_text, s.value_type,
                s.default_icon_path, s.sort_order, g.name AS catalog_group_name
           FROM sys_app_copy s
           LEFT JOIN sys_app_copy_groups g ON g.id = s.group_id
          ORDER BY COALESCE(g.sort_order, 1000000), g.name COLLATE NOCASE, s.sort_order, s.copy_key`,
      )
      .all<DefinitionRow>(),
    loadOverrides(db, tenantId, location),
    loadIconAvailability(db, tenantId),
  ]);

  const hasText = (value: string | null | undefined): value is string =>
    typeof value === "string" && value.trim() !== "";

  const items = (defResult.results ?? []).map((definition) => {
    const tenant = overrides.tenant.get(definition.copy_key);
    const property = overrides.property.get(definition.copy_key);
    let effectiveText: string | null = null;
    let effectiveIconPath: string | null = null;

    if (definition.value_type === "text") {
      if (hasText(property?.custom_text)) effectiveText = property!.custom_text;
      else if (hasText(tenant?.custom_text)) effectiveText = tenant!.custom_text;
      else effectiveText = definition.default_text;
    } else {
      const propertyIcon = property?.icon_id ?? null;
      const tenantIcon = tenant?.icon_id ?? null;
      if (propertyIcon && iconAvailable(icons, propertyIcon, location)) {
        effectiveIconPath = iconServePath(propertyIcon, location);
      } else if (tenantIcon && iconAvailable(icons, tenantIcon, location)) {
        effectiveIconPath = iconServePath(tenantIcon, location);
      } else {
        effectiveIconPath = definition.default_icon_path;
      }
    }

    return {
      copyKey: definition.copy_key,
      groupName: definition.catalog_group_name?.trim() || definition.group_name?.trim() || "General",
      portalName: definition.portal_name,
      valueType: definition.value_type,
      text: definition.value_type === "text" ? effectiveText : null,
      iconPath: definition.value_type === "icon" ? effectiveIconPath : null,
    };
  });

  return json({ items }, 200, "public, max-age=60, s-maxage=300");
}
