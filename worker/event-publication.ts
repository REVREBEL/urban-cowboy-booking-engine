/**
 * COW-161: publish-time write-through from revision documents to canonical `events`
 * and `event_recurrence_weekdays`.
 */
import {
  eventContentPayloadSchema,
  EVENT_KIND,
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
import { observedGuardBinds, observedGuardClause, type ObservedGuardParams, type ObservedGuardState } from "./editor-cas.ts";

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

function guardItemId(guard?: ObservedGuardParams): string | null {
  if (!guard) return null;
  return Array.isArray(guard) ? guard[1] : ((guard as { all: readonly ObservedGuardState[] }).all[0]?.[1] ?? null);
}

export async function eventWriteThrough(
  db: D1Database,
  tenantId: string,
  slugOrId: string,
  payloadJson: string,
  guard?: ObservedGuardParams,
): Promise<WriteThroughResult> {
  const payload = parsePayload(payloadJson);
  if (!payload) return fail("invalid_payload");

  const parsed = eventContentPayloadSchema.safeParse(payload);
  if (!parsed.success) return fail("invalid_event_content");

  const value = parsed.data;
  const statements: D1PreparedStatement[] = [];

  const existing = (await db.prepare(
    "SELECT id, location_id FROM events WHERE tenant_id = ?1 AND (id = ?2 OR slug = ?2)",
  ).bind(tenantId, slugOrId).first()) as { id: string; location_id: string } | null;

  let locationId = existing?.location_id ?? null;
  const itemId = guardItemId(guard);
  if (!locationId && itemId) {
    const item = (await db.prepare(
      "SELECT location_id FROM content_items WHERE tenant_id = ?1 AND id = ?2",
    ).bind(tenantId, itemId).first()) as { location_id: string | null } | null;
    locationId = item?.location_id ?? null;
  }
  if (!locationId) {
    const itemBySlug = (await db.prepare(
      "SELECT location_id FROM content_items WHERE tenant_id = ?1 AND slug = ?2 AND kind = 'event'",
    ).bind(tenantId, slugOrId).first()) as { location_id: string | null } | null;
    locationId = itemBySlug?.location_id ?? null;
  }

  if (!locationId) {
    return fail("event_property_required", 409);
  }

  // Onsite scope validation
  if (value.venueType === "onsite") {
    if (value.venueBuildingId) {
      const bldg = (await db.prepare(
        "SELECT location_id FROM buildings WHERE tenant_id = ?1 AND id = ?2",
      ).bind(tenantId, value.venueBuildingId).first()) as { location_id: string } | null;
      if (!bldg || bldg.location_id !== locationId) {
        return fail("onsite_building_location_mismatch", 400);
      }
    } else if (value.venueOutletId) {
      const outlet = (await db.prepare(
        "SELECT location_id FROM outlets WHERE tenant_id = ?1 AND id = ?2",
      ).bind(tenantId, value.venueOutletId).first()) as { location_id: string } | null;
      if (!outlet || outlet.location_id !== locationId) {
        return fail("onsite_outlet_location_mismatch", 400);
      }
    } else {
      return fail("onsite_venue_target_required", 400);
    }
  }

  const targetId = existing?.id ?? slugOrId;

  if (existing) {
    const assignments = [
      "title = ?1",
      "slug = ?2",
      "short_description = ?3",
      "long_description = ?4",
      "read_more_url = ?5",
      "adults_only_21 = ?6",
      "venue_type = ?7",
      "venue_outlet_id = ?8",
      "venue_building_id = ?9",
      "venue_name = ?10",
      "venue_address = ?11",
      "time_zone = ?12",
      "starts_at = ?13",
      "ends_at = ?14",
      "recurrence_type = ?15",
      "repeat_every = ?16",
      "recurrence_end_at = ?17",
      "capacity = ?18",
      "display_flag = ?19",
      "status = 'published'",
      "is_locked = CASE WHEN source IS NOT NULL THEN 1 ELSE is_locked END",
      "media_asset_id = ?20",
      "updated_at = datetime('now')",
    ];

    const binds: Array<string | number | null> = [
      value.title,
      value.slug ?? null,
      value.shortDescription ?? null,
      value.longDescription ?? null,
      value.readMoreUrl ?? null,
      value.adultsOnly21 ? 1 : 0,
      value.venueType,
      value.venueOutletId ?? null,
      value.venueBuildingId ?? null,
      value.venueName ?? null,
      value.venueAddress ?? null,
      value.timeZone,
      value.startsAt,
      value.endsAt ?? null,
      value.recurrenceType,
      value.repeatEvery,
      value.recurrenceEndAt ?? null,
      value.capacity ?? null,
      value.displayFlag ? 1 : 0,
      value.mediaAssetId ?? null,
    ];

    const tenantIndex = binds.length + 1;
    const eventIndex = binds.length + 2;

    statements.push(
      db.prepare(
        `UPDATE events SET ${assignments.join(", ")}
         WHERE tenant_id = ?${tenantIndex} AND id = ?${eventIndex}
           ${guard ? `AND ${observedGuardClause(eventIndex, guard)}` : ""}`,
      ).bind(
        ...binds,
        tenantId,
        targetId,
        ...(guard ? observedGuardBinds(guard) : []),
      ),
    );
  } else {
    statements.push(
      db.prepare(
        `INSERT INTO events (
           id, tenant_id, location_id, title, slug, short_description, long_description,
           read_more_url, adults_only_21, venue_type, venue_outlet_id, venue_building_id,
           venue_name, venue_address, time_zone, starts_at, ends_at, recurrence_type, repeat_every,
           recurrence_end_at, capacity, display_flag, status, media_asset_id, created_at, updated_at
         ) VALUES (
           ?1, ?2, ?3, ?4, ?5, ?6, ?7,
           ?8, ?9, ?10, ?11, ?12,
           ?13, ?14, ?15, ?16, ?17, ?18, ?19,
           ?20, ?21, ?22, 'published', ?23, datetime('now'), datetime('now')
         )`,
      ).bind(
        targetId,
        tenantId,
        locationId,
        value.title,
        value.slug ?? null,
        value.shortDescription ?? null,
        value.longDescription ?? null,
        value.readMoreUrl ?? null,
        value.adultsOnly21 ? 1 : 0,
        value.venueType,
        value.venueOutletId ?? null,
        value.venueBuildingId ?? null,
        value.venueName ?? null,
        value.venueAddress ?? null,
        value.timeZone,
        value.startsAt,
        value.endsAt ?? null,
        value.recurrenceType,
        value.repeatEvery,
        value.recurrenceEndAt ?? null,
        value.capacity ?? null,
        value.displayFlag ? 1 : 0,
        value.mediaAssetId ?? null,
      ),
    );
  }

  // Manage recurrence weekdays
  statements.push(
    db.prepare(
      "DELETE FROM event_recurrence_weekdays WHERE tenant_id = ?1 AND event_id = ?2",
    ).bind(tenantId, targetId),
  );

  if (value.recurrenceType === "weekly" && value.weekdays.length > 0) {
    const uniqueWeekdays = [...new Set(value.weekdays)].sort((a, b) => a - b);
    for (const day of uniqueWeekdays) {
      statements.push(
        db.prepare(
          "INSERT INTO event_recurrence_weekdays (tenant_id, event_id, weekday, updated_at) VALUES (?1, ?2, ?3, datetime('now'))",
        ).bind(tenantId, targetId, day),
      );
    }
  }

  return { statements };
}

export function eventSnapshotCollections(kind: string): ContentCollection[] {
  if (kind === EVENT_KIND) return ["events"];
  return [];
}

export async function refreshEventSnapshots(
  db: D1Database,
  tenantId: string,
  collections: ContentCollection[],
): Promise<boolean> {
  if (!collections.includes("events")) return true;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const scope = { tenantId };
      const expected = (await getSnapshotPointer(db, scope, "events"))?.currentVersion ?? null;
      const records = await loadPublishedCollection(db, scope, "events");
      await saveSnapshot(db, scope, "events", await buildSnapshot("events", records), expected);
      return true;
    } catch (err) {
      if (err instanceof Error && err.message === "snapshot_pointer_conflict" && attempt < 2) continue;
      console.error("[eventPublication] published snapshot refresh failed", err);
      return false;
    }
  }
  return false;
}
