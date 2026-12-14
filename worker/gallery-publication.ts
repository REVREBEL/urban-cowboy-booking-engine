/**
 * COW-84 publish-time write-through for room gallery documents.
 *
 * Editors only change a COW-38 revision. Publishing moves the ordered list into
 * COW-33 placements, placement metadata and per-photo flags. Source URLs and
 * asset identity are registry facts and are never written from the payload.
 *
 * Ordering is two-phase so a reorder cannot hit the (room, display_order)
 * UNIQUE constraint: active placements are temporarily parked above the editor
 * range, then rewritten at 1..N. Imported rows parked by COW-67 (above
 * PARK_OFFSET) are left untouched, so reconciliation does not overwrite
 * deliberate editor changes or resurrect removed images.
 */
import { ROOM_GALLERY_KIND, roomGalleryPayloadSchema } from "../src/types/editor-contracts.ts";
import { listRoomGallery } from "./d1.ts";
import type { ContentCollection } from "./content-provider.ts";
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams } from "./editor-cas.ts";

export type GalleryWriteResult =
  | { statements: D1PreparedStatement[] }
  | { error: string; status: number };

const fail = (error: string, status = 400): GalleryWriteResult => ({ error, status });
const PARK_OFFSET = 1_000_000;
const TEMP_OFFSET = 900_000_000;

export function gallerySnapshotCollections(kind: string): ContentCollection[] {
  return kind === ROOM_GALLERY_KIND ? ["roomGallery"] : [];
}

/**
 * COW-151: when a `guard` is supplied, every statement carries the success-state
 * predicate (the working pointer equals the revision being committed), so a lost
 * publish/rollback compare-and-swap turns the whole write-through into no-ops.
 */
export async function galleryWriteThrough(
  db: D1Database,
  tenantId: string,
  roomTypeId: string,
  payloadJson: string,
  guard?: ObservedGuardParams,
): Promise<GalleryWriteResult> {
  let raw: unknown;
  try { raw = JSON.parse(payloadJson); }
  catch { return fail("invalid_room_gallery"); }
  const parsed = roomGalleryPayloadSchema.safeParse(raw);
  if (!parsed.success) return fail("invalid_room_gallery");

  const room = await db.prepare(
    "SELECT id FROM room_types WHERE id = ?1 AND tenant_id = ?2",
  ).bind(roomTypeId, tenantId).first();
  if (!room) return fail("room_not_found", 404);

  const ids = parsed.data.items.map((item) => item.mediaAssetId);
  if (ids.length) {
    const placeholders = ids.map((_, index) => `?${index + 2}`).join(", ");
    const found = await db.prepare(
      `SELECT id FROM media_assets WHERE tenant_id = ?1 AND kind = 'image' AND id IN (${placeholders})`,
    ).bind(tenantId, ...ids).all();
    const foundIds = new Set((found.results ?? []).map((row: any) => row.id as string));
    if (foundIds.size !== ids.length) return fail("media_not_in_tenant");
  }

  const current = await listRoomGallery(db, tenantId, roomTypeId);
  const active = current.filter((row) => row.displayOrder < PARK_OFFSET);
  const wanted = new Set(ids);
  const removed = active.filter((row) => !wanted.has(row.mediaAssetId)).map((row) => row.placementId);

  const statements: D1PreparedStatement[] = [];
  if (removed.length) {
    // COW-151 review (kilo): each DELETE numbers its IN-clause parameters from
    // its own bind prefix. The flags DELETE binds [tenantId, ...removed]
    // (?2..), the placements DELETE binds [tenantId, roomTypeId, ...removed]
    // (?3..). Sharing one placeholder variable shifted every flags binding —
    // historically a silent no-op (unbound ?N binds NULL) — so the two get
    // separate placeholder lists.
    const flagPlaceholders = removed.map((_, index) => `?${index + 2}`).join(", ");
    const placementPlaceholders = removed.map((_, index) => `?${index + 3}`).join(", ");
    const flagBinds = guard
      ? [tenantId, ...removed, ...observedGuardBinds(guard)]
      : [tenantId, ...removed];
    statements.push(db.prepare(
      `DELETE FROM media_placement_flags
        WHERE tenant_id = ?1 AND placement_id IN (${flagPlaceholders})` +
      (guard ? ` AND ${observedGuardClause(1 + removed.length)}` : ""),
    ).bind(...flagBinds));
    const placementBinds = guard
      ? [tenantId, roomTypeId, ...removed, ...observedGuardBinds(guard)]
      : [tenantId, roomTypeId, ...removed];
    statements.push(db.prepare(
      `DELETE FROM media_placements
        WHERE tenant_id = ?1 AND target_table = 'room_types' AND target_id = ?2
          AND placement_type IN ('room_gallery','gallery') AND id IN (${placementPlaceholders})` +
      (guard ? ` AND ${observedGuardClause(2 + removed.length)}` : ""),
    ).bind(...placementBinds));
  }
  statements.push(db.prepare(
    `UPDATE media_placements
        SET display_order = ${TEMP_OFFSET} + rowid, updated_at = datetime('now')
      WHERE tenant_id = ?1 AND target_table = 'room_types' AND target_id = ?2
        AND placement_type IN ('room_gallery','gallery') AND display_order < ?3` +
    (guard ? ` AND ${observedGuardClause(3)}` : ""),
  ).bind(
    tenantId, roomTypeId, PARK_OFFSET,
    ...(guard ? observedGuardBinds(guard) : []),
  ));

  for (const item of parsed.data.items) {
    const existing = await db.prepare(
      `SELECT id FROM media_placements
        WHERE tenant_id = ?1 AND target_table = 'room_types' AND target_id = ?2
          AND placement_type IN ('room_gallery','gallery') AND media_asset_id = ?3
        ORDER BY CASE WHEN placement_type = 'room_gallery' THEN 0 ELSE 1 END LIMIT 1`,
    ).bind(tenantId, roomTypeId, item.mediaAssetId).first() as { id: string } | null;
    const placementId = existing?.id ?? crypto.randomUUID();
    // Update an existing row in place so a legacy 'gallery' placement keeps its
    // type. Re-inserting it as 'room_gallery' would collide on the primary key.
    statements.push(existing
      ? db.prepare(
        `UPDATE media_placements
            SET alt_text_override = ?1, caption_override = ?2, description_override = ?3,
                display_order = ?4, updated_at = datetime('now')
          WHERE id = ?5 AND tenant_id = ?6` +
        (guard ? ` AND ${observedGuardClause(6)}` : ""),
      ).bind(
        item.altText ?? null, item.caption ?? null, item.description ?? null,
        item.displayOrder, placementId, tenantId,
        ...(guard ? observedGuardBinds(guard) : []),
      )
      : db.prepare(
        guard
          ? `INSERT INTO media_placements
             (id, tenant_id, media_asset_id, target_table, target_id, placement_type,
              alt_text_override, caption_override, description_override, display_order)
             SELECT ?1,?2,?3,'room_types',?4,'room_gallery',?5,?6,?7,?8
             WHERE ${observedGuardClause(8)}`
          : `INSERT INTO media_placements
             (id, tenant_id, media_asset_id, target_table, target_id, placement_type,
              alt_text_override, caption_override, description_override, display_order)
             VALUES (?1,?2,?3,'room_types',?4,'room_gallery',?5,?6,?7,?8)`,
      ).bind(
        placementId, tenantId, item.mediaAssetId, roomTypeId,
        item.altText ?? null, item.caption ?? null, item.description ?? null, item.displayOrder,
        ...(guard ? observedGuardBinds(guard) : []),
      ));
    statements.push(db.prepare(
      guard
        ? `INSERT INTO media_placement_flags (placement_id, tenant_id, excluded, updated_at)
           SELECT ?1, ?2, ?3, datetime('now')
           WHERE ${observedGuardClause(3)}
           ON CONFLICT (placement_id) DO UPDATE SET
             excluded = excluded.excluded, updated_at = datetime('now')`
        : `INSERT INTO media_placement_flags (placement_id, tenant_id, excluded, updated_at)
           VALUES (?1, ?2, ?3, datetime('now'))
           ON CONFLICT (placement_id) DO UPDATE SET
             excluded = excluded.excluded, updated_at = datetime('now')`,
    ).bind(placementId, tenantId, item.excluded ? 1 : 0,
      ...(guard ? observedGuardBinds(guard) : [])));
  }
  return { statements };
}
