/** COW-150: link property-specific feature revisions to the property's site settings section. */
import { authorizeScopedRequest, verifyLocationAuthorized, type Principal } from "./auth.ts";
import type { Env } from "./mews/_lib.ts";
import { json } from "./mews/_lib.ts";

export type LocationFeaturesCtx = { request: Request; env: Env };

export async function syncLocationFeatureSection(
  ctx: LocationFeaturesCtx,
  locationId: string,
): Promise<Response> {
  const principal = await authorizeScopedRequest(ctx.request, ctx.env, "admin");
  if (principal instanceof Response) return principal;
  const db = ctx.env.DB;
  if (!db) return json({ error: "D1 not configured" }, 503);
  const tenantId = (principal as Principal).tenantId;
  const denied = await verifyLocationAuthorized(principal as Principal, locationId, db);
  if (denied) return denied;

  let body: unknown;
  try { body = await ctx.request.json(); }
  catch { return json({ error: "invalid_json" }, 400); }
  const ids = body && typeof body === "object"
    ? (body as { contentItemIds?: unknown }).contentItemIds
    : null;
  if (!Array.isArray(ids) || ids.length > 3 || ids.some((id) => typeof id !== "string" || !id.trim())) {
    return json({ error: "invalid_feature_item_ids" }, 400);
  }
  const itemIds = [...new Set(ids as string[])];
  if (itemIds.length !== ids.length) return json({ error: "duplicate_feature_item_ids" }, 400);

  if (itemIds.length) {
    const placeholders = itemIds.map((_, index) => "?" + (index + 3)).join(", ");
    const rows = await db.prepare(
      "SELECT id FROM content_items WHERE tenant_id = ?1 AND location_id = ?2 AND kind = 'location_feature' AND id IN (" + placeholders + ")",
    ).bind(tenantId, locationId, ...itemIds).all();
    if ((rows.results ?? []).length !== itemIds.length) {
      return json({ error: "feature_item_property_mismatch" }, 403);
    }
  }

  const settings = await db.prepare(
    "SELECT id FROM content_items WHERE tenant_id = ?1 AND location_id = ?2 AND kind = 'site_settings' AND slug = 'site-settings' LIMIT 1",
  ).bind(tenantId, locationId).first() as { id: string } | null;
  if (!settings) return json({ error: "site_settings_item_missing" }, 409);

  const existing = await db.prepare(
    "SELECT id FROM content_sections WHERE tenant_id = ?1 AND location_id = ?2 AND slug = 'location-feature' LIMIT 1",
  ).bind(tenantId, locationId).first() as { id: string } | null;
  const sectionId = existing?.id ?? "location-feature";
  const statements: D1PreparedStatement[] = [
    db.prepare(
      "INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind) " +
      "VALUES (?1, ?2, ?3, 'location-feature', 'Location Features', ?4, 'enableFeatureSection', 'site_settings') " +
      "ON CONFLICT (tenant_id, location_id, slug) DO UPDATE SET " +
      "name = excluded.name, settings_content_id = excluded.settings_content_id, setting_key = excluded.setting_key, settings_kind = excluded.settings_kind",
    ).bind(tenantId, locationId, sectionId, settings.id),
    db.prepare(
      "DELETE FROM content_section_items WHERE tenant_id = ?1 AND location_id = ?2 AND section_id = ?3 AND content_kind = 'location_feature'",
    ).bind(tenantId, locationId, sectionId),
  ];
  for (const itemId of itemIds) {
    statements.push(
      db.prepare(
        "INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind) " +
        "VALUES (?1, ?2, ?3, ?4, 'location_feature')",
      ).bind(tenantId, locationId, sectionId, itemId),
    );
  }
  await db.batch(statements);
  return json({ ok: true, locationId, sectionId, contentItemIds: itemIds });
}
