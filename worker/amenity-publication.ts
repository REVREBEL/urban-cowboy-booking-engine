/**
 * COW-73: publish-time write-through from the COW-38 revision documents to the
 * canonical amenity tables, plus published snapshot refreshes.
 *
 * Editing always lands in content_revisions first. Only publish/rollback moves
 * values into `amenities` and `room_type_amenities`, so the
 * guest never observes a draft. These helpers are called from content-editor.ts
 * with prepared statements added to the same atomic D1 batch as the pointer
 * update; the snapshot refresh is best-effort and mirrors the existing editor.
 */
import type { Env } from "./mews/_lib.ts";
import {
  AMENITY_CONTENT_KIND,
  ROOM_AMENITIES_KIND,
  amenityContentPayloadSchema,
  roomAmenitiesPayloadSchema,
} from "../src/types/editor-contracts.ts";
import {
  buildSnapshot,
  loadPublishedCollection,
  type ContentCollection,
} from "./content-provider.ts";
import { amenitySnapshotRevision, getSnapshotPointer, saveAmenitySnapshotBatch, saveSnapshot } from "./published-snapshots.ts";
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams } from "./editor-cas.ts";

export type WriteThroughResult =
  | { statements: D1PreparedStatement[] }
  | { error: string; status: number };

const fail = (error: string, status = 400): WriteThroughResult => ({ error, status });

function parsePayload(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Validates the draft payload and builds the canonical writes for one published
 * document. A malformed payload or a foreign id fails before any statement is
 * produced, so publish never partially applies an amenity edit.
 *
 * COW-151: when a `guard` is supplied, every statement carries the success-state
 * predicate (the working pointer equals the revision being committed), so a lost
 * publish/rollback compare-and-swap turns the whole write-through into no-ops.
 */
export async function amenityWriteThrough(
  db: D1Database,
  tenantId: string,
  kind: string,
  slug: string,
  payloadJson: string,
  guard?: ObservedGuardParams,
): Promise<WriteThroughResult> {
  const payload = parsePayload(payloadJson);
  if (kind === AMENITY_CONTENT_KIND) {
    const parsed = amenityContentPayloadSchema.safeParse(payload);
    if (!parsed.success) return fail("invalid_amenity_content");
    const amenity = await db.prepare(
      "SELECT id FROM amenities_features WHERE id = ?1 AND tenant_id = ?2",
    ).bind(slug, tenantId).first();
    if (!amenity) return fail("amenity_not_found", 404);
    const value = parsed.data;
    const binds = [slug, tenantId, value.shortName, value.shortDescription,
      value.longDescription, value.active ? 1 : 0,
      value.name ?? null, value.imageName ?? null, value.imagePath ?? null];
    // SET binds ?3..?9; WHERE holds ?1,?2; the guard follows at ?10..?12.
    const where = "WHERE id = ?1 AND tenant_id = ?2" +
      (guard ? ` AND ${observedGuardClause(9)}` : "");
    return {
      statements: [
        db.prepare(
          `UPDATE amenities_features SET
             short_name = ?3, short_description = ?4, long_description = ?5,
             active = ?6, name = COALESCE(?7, name),
             image_name = ?8, image_path = ?9, updated_at = datetime('now')
           ${where}`,
        ).bind(...binds, ...(guard ? observedGuardBinds(guard) : [])),
      ],
    };
  }

  if (kind === ROOM_AMENITIES_KIND) {
    const parsed = roomAmenitiesPayloadSchema.safeParse(payload);
    if (!parsed.success) return fail("invalid_room_amenities");
    const room = await db.prepare(
      "SELECT id,location_id FROM room_types WHERE id = ?1 AND tenant_id = ?2",
    ).bind(slug, tenantId).first();
    if (!room) return fail("room_not_found", 404);
    // Rooms without an assigned location may use global features only.
    const roomLocation = (room as {location_id?:string|null}).location_id ?? null;

    const ids = parsed.data.items.map((item) => item.amenityId);
    if (ids.length) {
      const placeholders = ids.map((_, index) => `?${index + 2}`).join(", ");
      const found = await db.prepare(
        `SELECT a.id FROM amenities_features a WHERE a.tenant_id = ?1 AND a.id IN (${placeholders})
          AND (a.is_global=1 OR EXISTS(SELECT 1 FROM amenity_feature_locations f
            WHERE f.tenant_id=a.tenant_id AND f.amenity_feature_id=a.id
            AND f.location_id=?${ids.length+2} AND f.enabled=1))`,
      ).bind(tenantId, ...ids, roomLocation).all();
      const foundIds = new Set((found.results ?? []).map((row: any) => row.id as string));
      if (foundIds.size !== ids.length) {
        const allTenantRows = await db.prepare(`SELECT id FROM amenities_features
          WHERE tenant_id=?1 AND id IN (${placeholders})`).bind(tenantId,...ids).all();
        if ((allTenantRows.results??[]).length !== ids.length) return fail("amenity_not_in_tenant");
        return fail("amenity_not_available_for_room");
      }
    }

    // DELETE takes ?1; the guarded form adds ?2..?4. INSERT keeps ?1..?4 as a
    // SELECT source and adds the guard at ?5..?7.
    const guardSql = guard ? observedGuardClause(1) : "";
    const statements: D1PreparedStatement[] = [
      db.prepare(
        `DELETE FROM room_type_amenities WHERE room_type_id = ?1` +
        (guard ? ` AND ${guardSql}` : ""),
      ).bind(slug, ...(guard ? observedGuardBinds(guard) : [])),
    ];
    for (const item of parsed.data.items) {
      statements.push(guard
        ? db.prepare(
          `INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded)
           SELECT ?1, ?2, ?3, ?4 WHERE ${observedGuardClause(4)}`,
        ).bind(slug, item.amenityId, item.displayOrder, item.excluded ? 1 : 0, ...observedGuardBinds(guard))
        : db.prepare(
          `INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded)
           VALUES (?1, ?2, ?3, ?4)`,
        ).bind(slug, item.amenityId, item.displayOrder, item.excluded ? 1 : 0));
    }
    return { statements };
  }

  // Other editor kinds (policy, site settings, events...) keep their existing
  // publish path: no canonical amenity writes and no extra statements.
  return { statements: [] };
}

/** Collections whose published snapshot changes when an amenity document publishes. */
export function amenitySnapshotCollections(kind: string): ContentCollection[] {
  if (kind === AMENITY_CONTENT_KIND) return ["amenities", "roomAmenities"];
  if (kind === ROOM_AMENITIES_KIND) return ["roomAmenities"];
  return [];
}

/** Best-effort refresh; a failed refresh never rolls back a committed publish.
 * A snapshot_pointer_conflict (a concurrent refresh won the pointer CAS) is
 * retried against freshly loaded source so the refresh still installs current
 * data; other failures return false immediately. */
export async function refreshAmenitySnapshots(
  db: D1Database,
  tenantId: string,
  collections: ContentCollection[],
): Promise<boolean> {
  if (!collections.length) return true;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const scope = { tenantId };
      // Observe pointers BEFORE loading any source, so a concurrent
      // archive/publish committing first fails our CAS and triggers a
      // rebuild retry rather than being overwritten by stale data.
      const expected = new Map<ContentCollection, string | null>();
      for (const collection of collections) {
        expected.set(collection, (await getSnapshotPointer(db, scope, collection))?.currentVersion ?? null);
      }
      if (collections.some(collection => collection === "amenities" || collection === "roomAmenities")) {
        for (const collection of ["amenities", "roomAmenities"] as const) {
          if (!expected.has(collection)) {
            expected.set(collection, (await getSnapshotPointer(db, scope, collection))?.currentVersion ?? null);
          }
        }
        const revision = await amenitySnapshotRevision(db);
        const entries = await Promise.all((["amenities", "roomAmenities"] as const).map(async collection => ({
          collection, built: await buildSnapshot(collection, await loadPublishedCollection(db, scope, collection)),
        })));
        await saveAmenitySnapshotBatch(db, scope, revision, entries, expected);
      }
      for (const collection of collections) {
        if (collection === "amenities" || collection === "roomAmenities") continue;
        const records = await loadPublishedCollection(db, scope, collection);
        await saveSnapshot(db, scope, collection, await buildSnapshot(collection, records), expected.get(collection) ?? null);
      }
      return true;
    } catch (err) {
      if (err instanceof Error && err.message === "snapshot_pointer_conflict" && attempt < 2) continue;
      console.error("[amenityPublication] published snapshot refresh failed", err);
      return false;
    }
  }
  return false;
}
