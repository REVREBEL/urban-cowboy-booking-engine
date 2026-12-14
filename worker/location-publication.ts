/**
 * COW-150: publish-time write-through from the COW-38 revision documents to the
 * canonical `locations` profile columns and `location_publications` sidecar.
 *
 * Editing always lands in content_revisions first. Only publish/rollback moves
 * values into `locations` columns and `location_publications.status`, so the
 * guest never observes a draft. These helpers are called from content-editor.ts
 * with prepared statements added to the same atomic D1 batch as the pointer
 * update; the snapshot refresh is best-effort and mirrors the existing editor.
 */
import type { Env } from "./mews/_lib.ts";
import {
  locationProfilePayloadSchema,
  LOCATION_PROFILE_KIND,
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
 * location document. A malformed payload or a foreign id fails before any
 * statement is produced, so publish never partially applies a location edit.
 */
export async function locationWriteThrough(
  db: D1Database,
  tenantId: string,
  slug: string,
  payloadJson: string,
  guard?: ObservedGuardParams,
): Promise<WriteThroughResult> {
  const payload = parsePayload(payloadJson);
  if (!payload) return fail("invalid_payload");

  const parsed = locationProfilePayloadSchema.safeParse(payload);
  if (!parsed.success) return fail("invalid_location_profile");

  const value = parsed.data;
  const statements: D1PreparedStatement[] = [];

  // Only keys present in the revision are written. Explicit null clears a
  // canonical field; an omitted key preserves the existing value for legacy
  // partial revisions and non-UI callers.
  const fields = ([
    ["full_name", value.fullName],
    ["short_name", value.shortName],
    ["address_line_1", value.addressLine1],
    ["address_line_2", value.addressLine2],
    ["city", value.city],
    ["state", value.state],
    ["postal_code", value.postalCode],
    ["primary_phone", value.primaryPhone],
    ["front_desk_operations_emails", value.frontDeskOperationsEmails],
    ["reservations_email", value.reservationsEmail],
    ["sales_email", value.salesEmail],
    ["general_email", value.generalEmail],
    ["website", value.website],
    ["instagram", value.instagram],
    ["instagram_handle", value.instagramHandle],
    ["facebook", value.facebook],
    ["tripadvisor_url", value.tripadvisorUrl],
    ["youtube", value.youtube],
    ["google_maps_url", value.googleMapsUrl],
    ["privacy_policy", value.privacyPolicy],
    ["terms_conditions", value.termsConditions],
    ["accessibility", value.accessibility],
    ["short_description", value.shortDescription],
    ["long_description", value.longDescription],
    ["location_details", value.locationDetails],
  ] as Array<[string, unknown]>).filter((entry) => entry[1] !== undefined);
  if (fields.length) {
    const assignments = fields.map(([column], index) => `${column} = ?${index + 1}`).join(", ");
    const tenantIndex = fields.length + 1;
    const locationIndex = fields.length + 2;
    statements.push(db.prepare(
      `UPDATE locations SET ${assignments}
       WHERE tenant_id = ?${tenantIndex} AND id = ?${locationIndex}
         ${guard ? `AND ${observedGuardClause(locationIndex, guard)}` : ""}`,
    ).bind(
      ...fields.map(([, value]) => value as string | null),
      tenantId,
      slug,
      ...(guard ? observedGuardBinds(guard) : []),
    ));
  }

  if (value.mediaPlacements !== undefined) {
    const media = await editorialMediaWriteThrough(
      db, tenantId, "locations", slug, slug, value.mediaPlacements, guard,
    );
    if ("error" in media) return fail(media.error, media.status);
    statements.push(...media.statements);
  }

  // Upsert the location publication sidecar: status='published', state_source='editor'.
  statements.push(
    db.prepare(
      `INSERT INTO location_publications
         (tenant_id, location_id, status, state_source, source_snapshot_date)
       SELECT ?1, ?2, 'published', 'editor', datetime('now')
       ${guard ? `WHERE ${observedGuardClause(2, guard)}` : ""}
       ON CONFLICT (tenant_id, location_id) DO UPDATE SET
         status = excluded.status,
         state_source = 'editor',
         source_snapshot_date = excluded.source_snapshot_date,
         updated_at = datetime('now')`,
    ).bind(tenantId, slug, ...(guard ? observedGuardBinds(guard) : [])),
  );

  return { statements };
}

/** Collections whose published snapshot changes when a location document publishes. */
export function locationSnapshotCollections(kind: string): ContentCollection[] {
  if (kind === LOCATION_PROFILE_KIND) return ["locations"];
  return [];
}

/** Best-effort refresh; a failed refresh never rolls back a committed publish.
 * A snapshot_pointer_conflict (a concurrent refresh won the pointer CAS) is
 * retried against freshly loaded source so the refresh ultimately installs current
 * data (e.g. the archived item stays out) instead of reporting success on a stale build.
 */
export async function refreshLocationSnapshots(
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
        if (collection === "locations") continue;
        const records = await loadPublishedCollection(db, scope, collection);
        await saveSnapshot(db, scope, collection, await buildSnapshot(collection, records), expected.get(collection) ?? null);
      }
      // Build + save the locations snapshot.
      const records = await loadPublishedCollection(db, scope, "locations");
      await saveSnapshot(db, scope, "locations", await buildSnapshot("locations", records), expected.get("locations") ?? null);
      return true;
    } catch (err) {
      if (err instanceof Error && err.message === "snapshot_pointer_conflict" && attempt < 2) continue;
      console.error("[locationPublication] published snapshot refresh failed", err);
      return false;
    }
  }
  return false;
}