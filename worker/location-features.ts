/** COW-150: stage and atomically publish property-specific feature membership. */
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams } from "./editor-cas.ts";

export type LocationFeatureSectionResult =
  | { statements: D1PreparedStatement[] }
  | { error: string; status: number };

/**
 * Build the section-membership writes for the same CAS-guarded D1 batch as the
 * parent location and feature revision pointers. Draft saves never call this:
 * the currently published section links remain guest-visible until publish.
 */
export async function locationFeatureSectionWriteThrough(
  db: D1Database,
  tenantId: string,
  locationId: string,
  itemIds: readonly string[],
  guard: ObservedGuardParams,
): Promise<LocationFeatureSectionResult> {
  const ids = [...new Set(itemIds)];
  if (ids.length !== itemIds.length || ids.length > 3) {
    return { error: "invalid_feature_item_ids", status: 400 };
  }
  if (ids.length) {
    const placeholders = ids.map((_, index) => `?${index + 3}`).join(", ");
    const rows = await db.prepare(
      `SELECT id FROM content_items WHERE tenant_id = ?1 AND location_id = ?2 AND kind = 'location_feature' AND id IN (${placeholders})`,
    ).bind(tenantId, locationId, ...ids).all();
    if ((rows.results ?? []).length !== ids.length) {
      return { error: "feature_item_property_mismatch", status: 403 };
    }
  }

  const settings = await db.prepare(
    "SELECT id FROM content_items WHERE tenant_id = ?1 AND location_id = ?2 AND kind = 'site_settings' AND slug = 'site-settings' LIMIT 1",
  ).bind(tenantId, locationId).first() as { id: string } | null;
  // A property with no Site Settings item and no active feature membership has
  // nothing to synchronize. Empty feature collections must not block profiles.
  if (!settings && ids.length === 0) return { statements: [] };
  if (!settings) return { error: "site_settings_item_missing", status: 409 };

  const existing = await db.prepare(
    "SELECT id FROM content_sections WHERE tenant_id = ?1 AND location_id = ?2 AND slug = 'location-feature' LIMIT 1",
  ).bind(tenantId, locationId).first() as { id: string } | null;
  const sectionId = existing?.id ?? "location-feature";
  const statements: D1PreparedStatement[] = [
    db.prepare(
      `INSERT INTO content_sections (tenant_id, location_id, id, slug, name, settings_content_id, setting_key, settings_kind)
       SELECT ?1, ?2, ?3, 'location-feature', 'Location Features', ?4, 'enableFeatureSection', 'site_settings'
       WHERE ${observedGuardClause(4, guard)}
       ON CONFLICT (tenant_id, location_id, slug) DO UPDATE SET
         name = excluded.name, settings_content_id = excluded.settings_content_id,
         setting_key = excluded.setting_key, settings_kind = excluded.settings_kind`,
    ).bind(tenantId, locationId, sectionId, settings.id, ...observedGuardBinds(guard)),
    db.prepare(
      `DELETE FROM content_section_items
       WHERE tenant_id = ?1 AND location_id = ?2 AND section_id = ?3
         AND content_kind = 'location_feature' AND ${observedGuardClause(3, guard)}`,
    ).bind(tenantId, locationId, sectionId, ...observedGuardBinds(guard)),
  ];
  for (const itemId of ids) {
    statements.push(db.prepare(
      `INSERT INTO content_section_items (tenant_id, location_id, section_id, content_item_id, content_kind)
       SELECT ?1, ?2, ?3, ?4, 'location_feature' WHERE ${observedGuardClause(4, guard)}`,
    ).bind(tenantId, locationId, sectionId, itemId, ...observedGuardBinds(guard)));
  }
  return { statements };
}
