/**
 * COW-161: publish-time write-through from revision documents to canonical `outlets`.
 */
import {
  outletContentPayloadSchema,
  OUTLET_KIND,
} from "../src/types/editor-contracts.ts";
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

export async function outletWriteThrough(
  db: D1Database,
  tenantId: string,
  slugOrId: string,
  payloadJson: string,
  guard?: ObservedGuardParams,
): Promise<WriteThroughResult> {
  const payload = parsePayload(payloadJson);
  if (!payload) return fail("invalid_payload");

  const parsed = outletContentPayloadSchema.safeParse(payload);
  if (!parsed.success) return fail("invalid_outlet_content");

  const value = parsed.data;
  const statements: D1PreparedStatement[] = [];

  const existing = (await db.prepare(
    "SELECT id, location_id FROM outlets WHERE tenant_id = ?1 AND (id = ?2 OR slug = ?2)",
  ).bind(tenantId, slugOrId).first()) as { id: string; location_id: string | null } | null;

  const targetId = existing?.id ?? slugOrId;

  if (existing) {
    const assignments = [
      "name = ?1",
      "slug = ?2",
      "status = 'published'",
      "outlet_name = ?3",
      "short_name = ?4",
      "outlet_type_id = ?5",
      "short_description = ?6",
      "long_description = ?7",
      "hours_of_operation = ?8",
      "address_line_1 = ?9",
      "address_line_2 = ?10",
      "city = ?11",
      "state = ?12",
      "postal_code = ?13",
      "latitude = ?14",
      "longitude = ?15",
      "phone = ?16",
      "email = ?17",
      "website = ?18",
      "instagram = ?19",
      "facebook = ?20",
      "yelp = ?21",
      "reservations_url = ?22",
      "google_maps_url = ?23",
      "image_media_asset_id = ?24",
      "updated_at = datetime('now')",
    ];

    const binds: Array<string | number | null> = [
      value.name,
      value.slug,
      value.outletName ?? null,
      value.shortName ?? null,
      value.outletTypeId ?? null,
      value.shortDescription ?? null,
      value.longDescription ?? null,
      value.hoursOfOperation ?? null,
      value.addressLine1 ?? null,
      value.addressLine2 ?? null,
      value.city ?? null,
      value.state ?? null,
      value.postalCode ?? null,
      value.latitude ?? null,
      value.longitude ?? null,
      value.phone ?? null,
      value.email ?? null,
      value.website ?? null,
      value.instagram ?? null,
      value.facebook ?? null,
      value.yelp ?? null,
      value.reservationsUrl ?? null,
      value.googleMapsUrl ?? null,
      value.imageMediaAssetId ?? null,
    ];

    const tenantIndex = binds.length + 1;
    const outletIndex = binds.length + 2;

    statements.push(
      db.prepare(
        `UPDATE outlets SET ${assignments.join(", ")}
         WHERE tenant_id = ?${tenantIndex} AND id = ?${outletIndex}
           ${guard ? `AND ${observedGuardClause(outletIndex, guard)}` : ""}`,
      ).bind(
        ...binds,
        tenantId,
        targetId,
        ...(guard ? observedGuardBinds(guard) : []),
      ),
    );
  } else {
    // New outlet insertion
    let locationId: string | null = null;
    const itemId = guardItemId(guard);
    if (itemId) {
      const item = (await db.prepare(
        "SELECT location_id FROM content_items WHERE tenant_id = ?1 AND id = ?2",
      ).bind(tenantId, itemId).first()) as { location_id: string | null } | null;
      locationId = item?.location_id ?? null;
    }

    statements.push(
      db.prepare(
        `INSERT INTO outlets (
           id, tenant_id, location_id, name, outlet_name, short_name, slug, status,
           outlet_type_id, short_description, long_description, hours_of_operation,
           address_line_1, address_line_2, city, state, postal_code, latitude, longitude, phone, email,
           website, instagram, facebook, yelp, reservations_url, google_maps_url,
           image_media_asset_id, created_at, updated_at
         ) VALUES (
           ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'published',
           ?8, ?9, ?10, ?11,
           ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20,
           ?21, ?22, ?23, ?24, ?25, ?26,
           ?27, datetime('now'), datetime('now')
         )`,
      ).bind(
        targetId,
        tenantId,
        locationId,
        value.name,
        value.outletName ?? null,
        value.shortName ?? null,
        value.slug,
        value.outletTypeId ?? null,
        value.shortDescription ?? null,
        value.longDescription ?? null,
        value.hoursOfOperation ?? null,
        value.addressLine1 ?? null,
        value.addressLine2 ?? null,
        value.city ?? null,
        value.state ?? null,
        value.postalCode ?? null,
        value.latitude ?? null,
        value.longitude ?? null,
        value.phone ?? null,
        value.email ?? null,
        value.website ?? null,
        value.instagram ?? null,
        value.facebook ?? null,
        value.yelp ?? null,
        value.reservationsUrl ?? null,
        value.googleMapsUrl ?? null,
        value.imageMediaAssetId ?? null,
      ),
    );
  }

  return { statements };
}

export function outletSnapshotCollections(_kind: string): string[] {
  return [];
}
