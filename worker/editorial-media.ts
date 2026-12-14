/** COW-150: atomic media placement write-through for location/building editorial. */
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams } from "./editor-cas.ts";

export interface EditorialMediaPlacementInput {
  mediaAssetId: string;
  placementType: "hero" | "gallery" | "icon";
  displayOrder: number;
  altTextOverride?: string | null;
  captionOverride?: string | null;
  descriptionOverride?: string | null;
}

export type EditorialMediaPlacementResult =
  | { statements: D1PreparedStatement[] }
  | { error: string; status: number };

const fail = (error: string, status = 400): EditorialMediaPlacementResult => ({ error, status });

/**
 * Replace the editorial placement set for one location/building. Asset identity,
 * source URLs and aliases remain in the media registry; this document stores
 * only stable media IDs, semantic placement roles, order and overrides.
 *
 * Every mutation carries the same editor CAS predicate as the parent publish
 * batch. A stale publish therefore cannot delete or partially replace media.
 */
export async function editorialMediaWriteThrough(
  db: D1Database,
  tenantId: string,
  targetTable: "locations" | "buildings",
  targetId: string,
  targetLocationId: string,
  placements: readonly EditorialMediaPlacementInput[],
  guard?: ObservedGuardParams,
): Promise<EditorialMediaPlacementResult> {
  if (!targetLocationId) return fail("media_target_property_required");
  const allowedTypes = targetTable === "locations" ? ["hero", "icon"] : ["hero", "gallery", "icon"];
  const counts = new Map<string, number>();
  const orders = new Set<string>();
  const identities = new Set<string>();
  for (const placement of placements) {
    if (!allowedTypes.includes(placement.placementType)) return fail("invalid_media_placement_type");
    if (!placement.mediaAssetId?.trim()) return fail("media_asset_required");
    if (!Number.isInteger(placement.displayOrder) || placement.displayOrder < 0 || placement.displayOrder > 10_000) {
      return fail("invalid_media_display_order");
    }
    if (placement.placementType === "icon" && placement.displayOrder > (targetTable === "locations" ? 2 : 0)) {
      return fail("invalid_media_display_order");
    }
    const identity = `${placement.placementType}:${placement.mediaAssetId}`;
    const order = `${placement.placementType}:${placement.displayOrder}`;
    if (identities.has(identity)) return fail("duplicate_media_placement");
    if (orders.has(order)) return fail("duplicate_media_display_order");
    identities.add(identity);
    orders.add(order);
    counts.set(placement.placementType, (counts.get(placement.placementType) ?? 0) + 1);
  }
  if ((counts.get("hero") ?? 0) > 1 || (counts.get("icon") ?? 0) > (targetTable === "locations" ? 3 : 1)) {
    return fail("media_placement_limit_exceeded");
  }

  const mediaIds = [...new Set(placements.map((placement) => placement.mediaAssetId))];
  const byId = new Map<string, { id: string; location_id: string | null; kind: string; status: string }>();
  for (let offset = 0; offset < mediaIds.length; offset += 99) {
    const chunk = mediaIds.slice(offset, offset + 99);
    const placeholders = chunk.map((_, index) => `?${index + 2}`).join(", ");
    const assets = await db.prepare(
      `SELECT a.id, a.location_id, a.kind, COALESCE(md.status, 'active') AS status
         FROM media_assets a
         LEFT JOIN media_assets_metadata md
           ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
        WHERE a.tenant_id = ?1 AND a.id IN (${placeholders})`,
    ).bind(tenantId, ...chunk).all() as {
      results?: Array<{ id: string; location_id: string | null; kind: string; status: string }>;
    };
    for (const asset of assets.results ?? []) byId.set(asset.id, asset);
  }
  for (const mediaId of mediaIds) {
    const asset = byId.get(mediaId);
    if (!asset) return fail("media_asset_not_found", 404);
    if (asset.kind !== "image") return fail("media_asset_not_image");
    if (asset.status !== "active") return fail("media_asset_retired", 409);
    if (asset.location_id && asset.location_id !== targetLocationId) return fail("media_asset_property_mismatch", 403);
  }

  const typeParams = allowedTypes.map((_, index) => `?${index + 4}`).join(", ");
  const baseBinds: (string | number | null)[] = [tenantId, targetTable, targetId, ...allowedTypes];
  const guardSql = guard ? ` AND ${observedGuardClause(baseBinds.length, guard)}` : "";
  const guardBinds = guard ? [...observedGuardBinds(guard)] : [];
  const retainedConditions = placements.map((_, index) =>
    `(p.placement_type = ?${baseBinds.length + index * 2 + 1} AND p.media_asset_id = ?${baseBinds.length + index * 2 + 2})`,
  );
  const removalBaseBinds: (string | number | null)[] = [
    tenantId, targetTable, targetId, ...allowedTypes,
    ...placements.flatMap((placement) => [placement.placementType, placement.mediaAssetId]),
  ];
  const removalRetainedSql = retainedConditions.length ? `AND NOT (${retainedConditions.join(" OR ")})` : "";
  const removalGuardSql = guard ? `AND ${observedGuardClause(removalBaseBinds.length, guard)}` : "";
  const statements: D1PreparedStatement[] = [
    // Preserve an audit event for each old placement that is removed or
    // replaced. Same-asset/same-role placements are retained without a false
    // removal event, even when their display order or overrides change.
    db.prepare(
      `INSERT INTO media_revisions
         (id, tenant_id, media_asset_id, action, target_table, target_id, actor, note, metadata_json)
       SELECT lower(hex(randomblob(16))), p.tenant_id, p.media_asset_id, 'remove_placement',
              p.target_table, p.target_id, 'Editorial publish', 'Placement removed or replaced',
              json_object('placementId', p.id, 'placementType', p.placement_type,
                          'displayOrder', p.display_order, 'altTextOverride', p.alt_text_override,
                          'captionOverride', p.caption_override, 'descriptionOverride', p.description_override)
         FROM media_placements p
        WHERE p.tenant_id = ?1 AND p.target_table = ?2 AND p.target_id = ?3
          AND p.placement_type IN (${typeParams}) ${removalRetainedSql} ${removalGuardSql}`,
    ).bind(...removalBaseBinds, ...(guard ? guardBinds : [])),
    db.prepare(
      `DELETE FROM media_placement_flags
        WHERE tenant_id = ?1
          AND placement_id IN (
            SELECT id FROM media_placements
             WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3
               AND placement_type IN (${typeParams})
          )${guardSql}`,
    ).bind(...baseBinds, ...guardBinds),
    db.prepare(
      `DELETE FROM media_placements
        WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3
          AND placement_type IN (${typeParams})${guardSql}`,
    ).bind(...baseBinds, ...guardBinds),
  ];

  for (const placement of placements) {
    const id = crypto.randomUUID();
    const values: (string | number | null)[] = [
      id, tenantId, placement.mediaAssetId, targetTable, targetId,
      placement.placementType, placement.altTextOverride ?? null,
      placement.captionOverride ?? null, placement.descriptionOverride ?? null,
      placement.displayOrder,
    ];
    const insertGuard = guard ? ` WHERE ${observedGuardClause(values.length, guard)}` : "";
    statements.push(
      db.prepare(
        `INSERT INTO media_placements
           (id, tenant_id, media_asset_id, target_table, target_id, placement_type,
            alt_text_override, caption_override, description_override, display_order)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10${insertGuard}`,
      ).bind(...values, ...(guard ? guardBinds : [])),
    );
    const revisionValues: (string | number | null)[] = [
      crypto.randomUUID(), null, "Editorial publish", JSON.stringify({
        placementType: placement.placementType,
        displayOrder: placement.displayOrder,
        altTextOverride: placement.altTextOverride ?? null,
        captionOverride: placement.captionOverride ?? null,
        descriptionOverride: placement.descriptionOverride ?? null,
      }), id, tenantId, targetTable, targetId,
    ];
    const revisionGuard = guard ? ` AND ${observedGuardClause(revisionValues.length, guard)}` : "";
    statements.push(
      db.prepare(
        `INSERT INTO media_revisions
           (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
            target_table, target_id, actor, note, metadata_json)
         SELECT ?1, p.tenant_id, p.media_asset_id, 'set_placement', NULL, NULL,
                p.target_table, p.target_id, ?2, ?3, ?4
           FROM media_placements p
          WHERE p.id = ?5 AND p.tenant_id = ?6 AND p.target_table = ?7 AND p.target_id = ?8${revisionGuard}`,
      ).bind(...revisionValues, ...(guard ? guardBinds : [])),
    );
  }
  return { statements };
}
