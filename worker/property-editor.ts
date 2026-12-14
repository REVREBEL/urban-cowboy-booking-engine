/** COW-150: property-scoped canonical records and media placements for editors. */
import { authorizeScopedRequest, verifyBuildingAuthorized, verifyLocationAuthorized, type Principal } from "./auth.ts";
import type { Env } from "./mews/_lib.ts";
import { json } from "./mews/_lib.ts";

export type PropertyEditorCtx = { request: Request; env: Env };

function camelCaseRow(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );
}

async function mediaPlacements(
  db: D1Database,
  tenantId: string,
  targetTable: "locations" | "buildings",
  targetId: string,
): Promise<Record<string, unknown>[]> {
  const sql = [
    "SELECT p.id, p.media_asset_id, p.placement_type, p.display_order,",
    "p.alt_text_override, p.caption_override, p.description_override,",
    "a.original_filename, a.alt_text,",
    "COALESCE(v.squarespace_url, a.squarespace_url) AS source_url,",
    "COALESCE(v.squarespace_asset_id, a.squarespace_asset_id) AS source_asset_id,",
    "COALESCE(md.status, 'active') AS asset_status,",
    "(SELECT json_group_array(json_object('type', ma.alias_type, 'value', ma.alias_value))",
    "FROM media_aliases ma WHERE ma.tenant_id = p.tenant_id AND ma.media_asset_id = p.media_asset_id) AS source_aliases",
    "FROM media_placements p",
    "JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id",
    "LEFT JOIN media_assets_metadata md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id",
    "LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id",
    "WHERE p.tenant_id = ?1 AND p.target_table = ?2 AND p.target_id = ?3",
    "AND p.placement_type IN ('hero', 'gallery', 'icon')",
    "ORDER BY p.placement_type, p.display_order, p.id",
  ].join(" ");
  const result = await db.prepare(sql).bind(tenantId, targetTable, targetId).all();
  return (result.results ?? []).map((row: any) => {
    let aliases: unknown[] = [];
    try {
      const parsed = JSON.parse(String(row.source_aliases ?? "[]"));
      if (Array.isArray(parsed)) aliases = parsed;
    } catch {}
    return {
      id: row.id,
      mediaAssetId: row.media_asset_id,
      placementType: row.placement_type,
      displayOrder: Number(row.display_order),
      altTextOverride: row.alt_text_override ?? null,
      captionOverride: row.caption_override ?? null,
      descriptionOverride: row.description_override ?? null,
      filename: row.original_filename ?? null,
      assetAltText: row.alt_text ?? null,
      sourceUrl: row.source_url ?? null,
      sourceAssetId: row.source_asset_id ?? null,
      assetStatus: row.asset_status ?? "active",
      sourceAliases: aliases,
    };
  });
}

/** Read one authorized location/building plus its canonical media placements. */
export async function getPropertyEditorRecord(
  ctx: PropertyEditorCtx,
  entity: "locations" | "buildings",
  id: string,
): Promise<Response> {
  const principal = await authorizeScopedRequest(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);

  if (entity === "locations") {
    const denied = await verifyLocationAuthorized(principal as Principal, id, db);
    if (denied) return denied;
    const row = await db.prepare(
      "SELECT * FROM locations WHERE id = ?1 AND tenant_id = ?2",
    ).bind(id, (principal as Principal).tenantId).first() as Record<string, unknown> | null;
    if (!row) return json({ error: "location_not_found" }, 404);
    const tenantId = (principal as Principal).tenantId;
    const linkedRows = await db.prepare(
      `SELECT csi.content_item_id
         FROM content_sections cs
         JOIN content_section_items csi
           ON csi.tenant_id = cs.tenant_id AND csi.location_id = cs.location_id AND csi.section_id = cs.id
         JOIN content_items settings
           ON settings.id = cs.settings_content_id AND settings.tenant_id = cs.tenant_id
        WHERE cs.tenant_id = ?1 AND cs.location_id = ?2
          AND cs.settings_kind = 'site_settings' AND settings.kind = 'site_settings'
          AND settings.slug = 'site-settings' AND csi.content_kind = 'location_feature'`,
    ).bind(tenantId, id).all();
    return json({
      record: camelCaseRow(row),
      mediaPlacements: await mediaPlacements(db, tenantId, entity, id),
      linkedFeatureItemIds: (linkedRows.results ?? []).map((entry: any) => entry.content_item_id),
    });
  }

  const denied = await verifyBuildingAuthorized(principal as Principal, id, db);
  if (denied) return denied;
  const row = await db.prepare(
    "SELECT * FROM buildings WHERE id = ?1 AND tenant_id = ?2",
  ).bind(id, (principal as Principal).tenantId).first() as Record<string, unknown> | null;
  if (!row) return json({ error: "building_not_found" }, 404);
  return json({
    record: camelCaseRow(row),
    mediaPlacements: await mediaPlacements(db, (principal as Principal).tenantId, entity, id),
  });
}
