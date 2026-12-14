/**
 * COW-150: publish-time write-through from the COW-38 revision documents to the
 * canonical `buildings` columns and inline `buildings.status`.
 *
 * Editing always lands in content_revisions first. Only publish/rollback moves
 * values into `buildings` columns and `buildings.status`, so the guest never
 * observes a draft. These helpers are called from content-editor.ts with
 * prepared statements added to the same atomic D1 batch as the pointer update;
 * the snapshot refresh is best-effort and mirrors the existing editor.
 *
 * BUILD-01: building-level policy assignments are NOT written here. `policy-2`
 * refs are reconciled through room types only (COW-157, exception E-B3).
 */
import {
  buildingContentPayloadSchema,
  BUILDING_CONTENT_KIND,
} from "../src/types/editor-contracts.ts";
import {
  buildSnapshot,
  loadPublishedCollection,
  type ContentCollection,
} from "./content-provider.ts";
import {
  getSnapshotPointer,
  saveSnapshot,
} from "./published-snapshots.ts";
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams } from "./editor-cas.ts";
import { editorialMediaWriteThrough } from "./editorial-media.ts";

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
 * building document. A malformed payload fails before any statement is produced,
 * so publish never partially applies a building edit.
 *
 * The building's location is verified by the caller (publishEditorItem) via
 * verifyBuildingAuthorized — this write-through assumes the building belongs to
 * the authorized property and updates the inline `buildings` columns.
 */
export async function buildingWriteThrough(
  db: D1Database,
  tenantId: string,
  slug: string,
  payloadJson: string,
  guard?: ObservedGuardParams,
): Promise<WriteThroughResult> {
  const payload = parsePayload(payloadJson);
  if (!payload) return fail("invalid_payload");

  const parsed = buildingContentPayloadSchema.safeParse(payload);
  if (!parsed.success) return fail("invalid_building_content");

  const value = parsed.data;
  const statements: D1PreparedStatement[] = [];

  // Batch-update the buildings columns for (tenant_id, id).
  // Columns from BUILD-01 approved fields: name, slug, subheadline,
  // short_description, long_description, feature_benefits, sort_order, status.
  // Optional fields are COALESCE-bound (mirroring amenityWriteThrough): a
  // partial payload that omits them (parsed null/undefined) leaves the
  // canonical values unchanged instead of wiping copy or resetting sort.
  // This write-through runs only on publish/rollback, so canonical status is
  // always 'published' — the payload's draft-staging status never reaches
  // guest-visible canonical data.
  statements.push(
    db.prepare(
      `UPDATE buildings SET
         name = ?1,
         slug = ?2,
         subheadline = COALESCE(?3, subheadline),
         short_description = COALESCE(?4, short_description),
         long_description = COALESCE(?5, long_description),
         feature_benefits = COALESCE(?6, feature_benefits),
         sort_order = COALESCE(?7, sort_order),
         status = ?8
       WHERE tenant_id = ?9 AND id = ?10
         ${guard ? `AND ${observedGuardClause(10)}` : ""}`,
    ).bind(
      value.name,
      value.slug,
      value.subheadline ?? null,
      value.shortDescription ?? null,
      value.longDescription ?? null,
      value.featureBenefits ?? null,
      value.sortOrder ?? null,
      "published",
      tenantId,
      slug,
      ...(guard ? observedGuardBinds(guard) : []),
    ),
  );

  if (value.mediaPlacements !== undefined) {
    const building = await db.prepare(
      "SELECT location_id FROM buildings WHERE id = ?1 AND tenant_id = ?2",
    ).bind(slug, tenantId).first() as { location_id: string | null } | null;
    if (!building?.location_id) return fail("building_property_required", 409);
    const media = await editorialMediaWriteThrough(
      db, tenantId, "buildings", slug, building.location_id, value.mediaPlacements, guard,
    );
    if ("error" in media) return fail(media.error, media.status);
    statements.push(...media.statements);
  }

  return { statements };
}

/** Collections whose published snapshot changes when a building document publishes. */
export function buildingSnapshotCollections(kind: string): ContentCollection[] {
  if (kind === BUILDING_CONTENT_KIND) return ["buildings"];
  return [];
}

/** Best-effort refresh; a failed refresh never rolls back a committed publish.
 * A snapshot_pointer_conflict (a concurrent refresh won the pointer CAS) is
 * retried against freshly loaded source so the refresh ultimately installs current
 * data instead of reporting success on a stale build.
 */
export async function refreshBuildingSnapshots(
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
      for (const collection of collections) {
        if (collection === "buildings") continue;
        const records = await loadPublishedCollection(db, scope, collection);
        await saveSnapshot(db, scope, collection, await buildSnapshot(collection, records), expected.get(collection) ?? null);
      }
      // Build + save the buildings snapshot.
      const records = await loadPublishedCollection(db, scope, "buildings");
      await saveSnapshot(db, scope, "buildings", await buildSnapshot("buildings", records), expected.get("buildings") ?? null);
      return true;
    } catch (err) {
      if (err instanceof Error && err.message === "snapshot_pointer_conflict" && attempt < 2) continue;
      console.error("[buildingPublication] published snapshot refresh failed", err);
      return false;
    }
  }
  return false;
}