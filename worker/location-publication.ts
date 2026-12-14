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

  // Batch-update the locations profile columns for (tenant_id, id).
  // All 25 fields from locationProfilePayloadSchema map to nullable columns
  // added by migration 0006. Every bind is COALESCE-wrapped (mirroring
  // amenityWriteThrough): omitted fields parse as null and leave the
  // canonical column unchanged, so a partial payload never wipes
  // previously published profile data.
  statements.push(
    db.prepare(
      `UPDATE locations SET
         full_name = COALESCE(?1, full_name),
         short_name = COALESCE(?2, short_name),
         address_line_1 = COALESCE(?3, address_line_1),
         address_line_2 = COALESCE(?4, address_line_2),
         city = COALESCE(?5, city),
         state = COALESCE(?6, state),
         postal_code = COALESCE(?7, postal_code),
         primary_phone = COALESCE(?8, primary_phone),
         front_desk_operations_emails = COALESCE(?9, front_desk_operations_emails),
         reservations_email = COALESCE(?10, reservations_email),
         sales_email = COALESCE(?11, sales_email),
         general_email = COALESCE(?12, general_email),
         website = COALESCE(?13, website),
         instagram = COALESCE(?14, instagram),
         instagram_handle = COALESCE(?15, instagram_handle),
         facebook = COALESCE(?16, facebook),
         tripadvisor_url = COALESCE(?17, tripadvisor_url),
         youtube = COALESCE(?18, youtube),
         google_maps_url = COALESCE(?19, google_maps_url),
         privacy_policy = COALESCE(?20, privacy_policy),
         terms_conditions = COALESCE(?21, terms_conditions),
         accessibility = COALESCE(?22, accessibility),
         short_description = COALESCE(?23, short_description),
         long_description = COALESCE(?24, long_description),
         location_details = COALESCE(?25, location_details)
       WHERE tenant_id = ?26 AND id = ?27
         ${guard ? `AND ${observedGuardClause(27)}` : ""}`,
    ).bind(
      value.fullName ?? null,
      value.shortName ?? null,
      value.addressLine1 ?? null,
      value.addressLine2 ?? null,
      value.city ?? null,
      value.state ?? null,
      value.postalCode ?? null,
      value.primaryPhone ?? null,
      value.frontDeskOperationsEmails ?? null,
      value.reservationsEmail ?? null,
      value.salesEmail ?? null,
      value.generalEmail ?? null,
      value.website ?? null,
      value.instagram ?? null,
      value.instagramHandle ?? null,
      value.facebook ?? null,
      value.tripadvisorUrl ?? null,
      value.youtube ?? null,
      value.googleMapsUrl ?? null,
      value.privacyPolicy ?? null,
      value.termsConditions ?? null,
      value.accessibility ?? null,
      value.shortDescription ?? null,
      value.longDescription ?? null,
      value.locationDetails ?? null,
      tenantId,
      slug,
      ...(guard ? observedGuardBinds(guard) : []),
    ),
  );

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
       ${guard ? `WHERE ${observedGuardClause(2)}` : ""}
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