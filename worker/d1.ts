// Thin D1 helpers for the Urban Cowboy platform. Mews remains source of truth
// for availability/rates/reservations; D1 owns editorial content, settings,
// revisions, media IDs, merchandising, recovery state and reporting read models.

import type { Env } from "./mews/_lib";
import { z } from "zod";
import {
  addOnRowSchema,
  amenityEditorialRowSchema,
  amenityRowSchema,
  buildingRowSchema,
  contentItemRowSchema,
  contentProvenanceRowSchema,
  editorialEntityLinkRowSchema,
  eventRowSchema,
  locationExtraAssignmentRowSchema,
  locationPublicationRowSchema,
  locationRowSchema,
  mewsReferenceSyncRowSchema,
  mediaAliasRowSchema,
  mediaAssetRowSchema,
  roomTypePublicationRowSchema,
  roomTypeRowSchema,
  roomGalleryRowSchema,
  roomAmenityAssignmentRowSchema,
  upgradeRowSchema,
  type AddOnContract,
  type AmenityContract,
  type AmenityEditorialContract,
  type BuildingContract,
  type ContentItemContract,
  type ContentProvenanceContract,
  type EditorialEntityLinkRow,
  type EditorialStatus,
  type EventContract,
  type LocationContract,
  type LocationExtraAssignmentContract,
  type LocationPublicationContract,
  type MediaAliasContract,
  type MediaAssetContract,
  type MediaAliasType,
  type MewsReferenceSyncContract,
  type MewsReferenceType,
  type RoomTypeContract,
  type RoomTypePublicationContract,
  type RoomGalleryRow,
  type RoomAmenityAssignmentRow,
  type UpgradeContract,
} from "../src/types/d1-contracts.ts";
import { EDITOR_KIND_OWNER_COLUMN } from "../src/types/editor-contracts.ts";
import type { EditorialEntityLinkInput } from "../src/types/editor-contracts.ts";

export interface TenantScope {
  tenantId: string;
  locationId?: string | null;
}

type OwnerRef = {
  table: string;
  idColumn: string;
  tenantColumn: string;
  value: string;
  locationColumn?: string;
  locationValue?: string;
};

function ownerRef(link: EditorialEntityLinkInput): OwnerRef | null {
  if (link.roomTypeGroupId) {
    if (!link.groupLocationId) return null;
    return {
      table: "room_type_groups",
      idColumn: "id",
      tenantColumn: "tenant_id",
      value: link.roomTypeGroupId,
      locationColumn: "location_id",
      locationValue: link.groupLocationId,
    };
  }
  if (link.groupLocationId) return null;

  const entries: Array<[keyof EditorialEntityLinkInput, string, string]> = [
    ["locationId", "locations", "id"],
    ["buildingId", "buildings", "id"],
    ["roomTypeId", "room_types", "id"],
    ["amenityId", "amenities_features", "id"],
    ["policyDefinitionId", "policies", "id"],
    ["rateId", "rates", "id"],
    ["extraId", "extras", "id"],
    ["outletId", "outlets", "id"],
    ["eventId", "events", "id"],
    ["upgradeId", "upgrades", "id"],
    ["iconId", "icons", "id"],
    ["rateThemeId", "rate_card_themes", "id"],
    ["settingId", "app_settings", "id"],
    ["copyId", "app_copy", "id"],
  ];
  for (const [key, table, idColumn] of entries) {
    const value = link[key];
    if (value) return { table, idColumn, tenantColumn: "tenant_id", value: value as string };
  }
  return null;
}

export async function assertOwnerInTenant(
  db: D1Database, tenantId: string, link: EditorialEntityLinkInput,
): Promise<string | null> {
  const ref = ownerRef(link);
  if (!ref) return "invalid_entity_owner";
  if (ref.locationColumn) {
    const row = await db.prepare(
      `SELECT 1 AS ok FROM ${ref.table} WHERE ${ref.idColumn} = ?1 AND ${ref.locationColumn} = ?2 AND ${ref.tenantColumn} = ?3`,
    ).bind(ref.value, ref.locationValue, tenantId).first();
    return row ? null : "entity_owner_not_found";
  }
  const row = await db.prepare(
    `SELECT 1 AS ok FROM ${ref.table} WHERE ${ref.idColumn} = ?1 AND ${ref.tenantColumn} = ?2`,
  ).bind(ref.value, tenantId).first();
  return row ? null : "entity_owner_not_found";
}

/** Parses D1 rows through a Zod contract so callers never see raw snake_case rows. */
async function allScoped<T>(
  db: D1Database,
  sql: string,
  bindings: unknown[],
  schema: { parse(value: unknown): T },
): Promise<T[]> {
  const result = await db.prepare(sql).bind(...bindings).all();
  return (result.results ?? []).map((row) => schema.parse(row));
}

export function getDb(env: Env): D1Database | null {
  return env.DB ?? null;
}

export async function listContentItems(
  db: D1Database,
  scope: TenantScope,
  kind?: string,
  publishedOnly = true,
): Promise<unknown[]> {
  const statusClause = publishedOnly ? " AND status = 'published'" : "";
  const stmt = kind
    ? db.prepare(
        `SELECT id, tenant_id, location_id, kind, slug, status, current_revision_id, created_at, updated_at FROM content_items WHERE tenant_id = ?1 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=content_items.location_id AND l.tenant_id=content_items.tenant_id)) AND (?2 IS NULL OR location_id = ?2) AND kind = ?3${statusClause} ORDER BY updated_at DESC`,
      ).bind(scope.tenantId, scope.locationId ?? null, kind)
    : db.prepare(
        `SELECT id, tenant_id, location_id, kind, slug, status, current_revision_id, created_at, updated_at FROM content_items WHERE tenant_id = ?1 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=content_items.location_id AND l.tenant_id=content_items.tenant_id)) AND (?2 IS NULL OR location_id = ?2)${statusClause} ORDER BY updated_at DESC`,
      ).bind(scope.tenantId, scope.locationId ?? null);
  const result = await stmt.all();
  return result.results ?? [];
}

export async function getContentItem(
  db: D1Database,
  id: string,
  tenantId: string,
  locationId?: string | null,
): Promise<unknown | null> {
  const row = await db
    .prepare(
      "SELECT id, tenant_id, location_id, kind, slug, status, current_revision_id, created_at, updated_at FROM content_items WHERE id = ?1 AND tenant_id = ?2 AND (?3 IS NULL OR location_id = ?3)",
    )
    .bind(id, tenantId, locationId ?? null)
    .first();
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Property-scoped, contract-validated queries (COW-30).
//
// Each supported combination (location present/absent, optional filter
// present/absent) has its own SQL with explicit predicates instead of an
// "(? IS NULL OR column = ?) OR" pattern. This lets SQLite use the location-
// prefixed index and honour the ORDER BY without a temporary sort. The query
// builders are exported so tests exercise the exact production SQL.
// ---------------------------------------------------------------------------

export interface ScopedQuery {
  sql: string;
  bindings: unknown[];
}

const CONTENT_ITEMS_SELECT =
  "SELECT id, tenant_id, location_id, kind, slug, status, current_revision_id, created_at, updated_at FROM content_items";

export function contentItemsQuery(scope: TenantScope, kind?: string): ScopedQuery {
  if (scope.locationId != null && kind) {
    return {
      sql: `${CONTENT_ITEMS_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 AND kind = ?3 AND status = 'published' ORDER BY updated_at DESC, id`,
      bindings: [scope.tenantId, scope.locationId, kind],
    };
  }
  if (scope.locationId != null) {
    return {
      sql: `${CONTENT_ITEMS_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 AND status = 'published' ORDER BY updated_at DESC, id`,
      bindings: [scope.tenantId, scope.locationId],
    };
  }
  if (kind) {
    return {
      sql: `${CONTENT_ITEMS_SELECT} WHERE tenant_id = ?1 AND kind = ?2 AND status = 'published' ORDER BY updated_at DESC, id`,
      bindings: [scope.tenantId, kind],
    };
  }
  return {
    sql: `${CONTENT_ITEMS_SELECT} WHERE tenant_id = ?1 AND status = 'published' ORDER BY updated_at DESC, id`,
    bindings: [scope.tenantId],
  };
}

const EVENTS_SELECT =
  "SELECT id, tenant_id, location_id, title, description, venue, time_zone, starts_at, ends_at, recurrence_rule, capacity, display_flag, media_asset_id, created_at, updated_at FROM events";

export function eventsQuery(scope: TenantScope): ScopedQuery {
  if (scope.locationId != null) {
    return {
      sql: `${EVENTS_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 AND display_flag = 1 ORDER BY starts_at, id`,
      bindings: [scope.tenantId, scope.locationId],
    };
  }
  return {
    sql: `${EVENTS_SELECT} WHERE tenant_id = ?1 AND display_flag = 1 ORDER BY starts_at, id`,
    bindings: [scope.tenantId],
  };
}

const MEDIA_SELECT =
  "SELECT id, tenant_id, location_id, kind, original_filename, created_at, updated_at FROM media_assets";

export function mediaAssetsQuery(
  scope: TenantScope,
  kind?: "image" | "video" | "document",
): ScopedQuery {
  if (scope.locationId != null && kind) {
    return {
      sql: `${MEDIA_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 AND kind = ?3 ORDER BY id`,
      bindings: [scope.tenantId, scope.locationId, kind],
    };
  }
  if (scope.locationId != null) {
    return {
      sql: `${MEDIA_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 ORDER BY id`,
      bindings: [scope.tenantId, scope.locationId],
    };
  }
  if (kind) {
    return {
      sql: `${MEDIA_SELECT} WHERE tenant_id = ?1 AND kind = ?2 ORDER BY id`,
      bindings: [scope.tenantId, kind],
    };
  }
  return {
    sql: `${MEDIA_SELECT} WHERE tenant_id = ?1 ORDER BY id`,
    bindings: [scope.tenantId],
  };
}

const LOCATIONS_SELECT =
  "SELECT id, tenant_id, slug, name, time_zone, mews_hotel_id, created_at FROM locations";

export function locationsQuery(scope: TenantScope): ScopedQuery {
  if (scope.locationId != null) {
    return {
      sql: `${LOCATIONS_SELECT} WHERE tenant_id = ?1 AND id = ?2 ORDER BY slug`,
      bindings: [scope.tenantId, scope.locationId],
    };
  }
  return {
    sql: `${LOCATIONS_SELECT} WHERE tenant_id = ?1 ORDER BY slug`,
    bindings: [scope.tenantId],
  };
}

const ALIAS_SELECT =
  "SELECT a.id, a.tenant_id, a.media_asset_id, a.alias_type, a.alias_value, a.created_at FROM media_aliases a";

// Always join the owning asset and require both tenant IDs to match. The
// composite FK in 0003 prevents mismatched rows in a conforming database, but
// the read path does not rely on that alone (legacy/imported data may predate
// the constraint). Neither query may return another tenant's media ID.
const ALIAS_JOIN = "JOIN media_assets m ON m.id = a.media_asset_id AND m.tenant_id = a.tenant_id";

export function mediaAliasQuery(
  scope: TenantScope,
  aliasType: MediaAliasType,
  aliasValue: string,
): ScopedQuery {
  if (scope.locationId != null) {
    return {
      sql: `${ALIAS_SELECT} ${ALIAS_JOIN} WHERE a.tenant_id = ?1 AND m.location_id = ?2 AND a.alias_type = ?3 AND a.alias_value = ?4`,
      bindings: [scope.tenantId, scope.locationId, aliasType, aliasValue],
    };
  }
  return {
    sql: `${ALIAS_SELECT} ${ALIAS_JOIN} WHERE a.tenant_id = ?1 AND a.alias_type = ?2 AND a.alias_value = ?3`,
    bindings: [scope.tenantId, aliasType, aliasValue],
  };
}

const PROVENANCE_SELECT =
  "SELECT tenant_id, location_id, target_table, target_id, source_system, source_collection, source_id, source_snapshot_date, source_hash, imported_at FROM content_provenance";

export function provenanceQuery(
  scope: TenantScope,
  targetTable: string,
  targetId: string,
): ScopedQuery {
  if (scope.locationId != null) {
    return {
      sql: `${PROVENANCE_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 AND target_table = ?3 AND target_id = ?4`,
      bindings: [scope.tenantId, scope.locationId, targetTable, targetId],
    };
  }
  return {
    sql: `${PROVENANCE_SELECT} WHERE tenant_id = ?1 AND target_table = ?2 AND target_id = ?3`,
    bindings: [scope.tenantId, targetTable, targetId],
  };
}

export function listScopedContentItems(
  db: D1Database,
  scope: TenantScope,
  kind?: string,
): Promise<ContentItemContract[]> {
  const query = contentItemsQuery(scope, kind);
  return allScoped(db, query.sql, query.bindings, contentItemRowSchema);
}

/** Published current-revision payload for one content item, tenant scoped. */
export async function publishedRevisionPayload(
  db: D1Database,
  scope: TenantScope,
  itemId: string,
): Promise<string | null> {
  const row = await db.prepare(
    `SELECT cr.payload_json
       FROM content_items ci
       JOIN content_revisions cr ON cr.id = ci.current_revision_id
      WHERE ci.tenant_id = ?1 AND ci.id = ?2 AND ci.status = 'published'
        AND (?3 IS NULL OR ci.location_id = ?3)`,
  ).bind(scope.tenantId, itemId, scope.locationId ?? null).first() as { payload_json: string } | null;
  return row?.payload_json ?? null;
}

const ROOM_TYPES_SELECT =
  "SELECT id, tenant_id, location_id, mews_room_category_id, name, slug, sort_order, created_at FROM room_types";
const BUILDINGS_SELECT =
  "SELECT id, tenant_id, location_id, name, slug, sort_order, created_at FROM buildings";
const AMENITIES_SELECT = (scope: TenantScope, editorial = false) =>
  `SELECT id, tenant_id, name, image_name, ${editorial ? "image_path" : `COALESCE(CASE WHEN icon_id IS NOT NULL THEN 'api/icons/' || icon_id || '.svg'${scope.locationId != null ? " || '?location=' || ?2" : ""} END, image_path)`} AS image_path, sort_order, created_at FROM amenities_features`;
const ADD_ONS_SELECT =
  "SELECT e.id, e.tenant_id, NULL AS location_id, e.name, e.item_name, e.short_description, e.long_description AS description, e.slug, e.mews_product_id, e.icon_media_asset_id, e.quantity_cap, e.enable_quantity, e.sort_order, e.status, e.created_at, e.updated_at FROM extras e";

/** Tenant-wide or location-scoped reads for the structured editorial tables. */
export function listScopedRoomTypes(db: D1Database, scope: TenantScope): Promise<RoomTypeContract[]> {
  return allScoped(
    db,
    scope.locationId != null
      ? `${ROOM_TYPES_SELECT} WHERE tenant_id = ?1 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=room_types.location_id AND l.tenant_id=room_types.tenant_id)) AND location_id = ?2 ORDER BY sort_order, id`
      : `${ROOM_TYPES_SELECT} WHERE tenant_id = ?1 AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=room_types.location_id AND l.tenant_id=room_types.tenant_id)) ORDER BY sort_order, id`,
    scope.locationId != null ? [scope.tenantId, scope.locationId] : [scope.tenantId],
    roomTypeRowSchema,
  );
}

export function listScopedBuildings(db: D1Database, scope: TenantScope): Promise<BuildingContract[]> {
  return allScoped(
    db,
    scope.locationId != null
      ? `${BUILDINGS_SELECT} WHERE tenant_id = ?1 AND location_id = ?2 ORDER BY sort_order, id`
      : `${BUILDINGS_SELECT} WHERE tenant_id = ?1 ORDER BY sort_order, id`,
    scope.locationId != null ? [scope.tenantId, scope.locationId] : [scope.tenantId],
    buildingRowSchema,
  );
}

export function listScopedAmenities(db: D1Database, scope: TenantScope, editorial = false): Promise<AmenityContract[]> {
  return allScoped(
    db,
    scope.locationId != null
      ? `${AMENITIES_SELECT(scope, editorial)} WHERE tenant_id = ?1 AND active = 1 AND (is_global = 1 OR EXISTS
          (SELECT 1 FROM amenity_feature_locations afl WHERE afl.tenant_id = ?1
           AND afl.amenity_feature_id = amenities_features.id AND afl.location_id = ?2 AND afl.enabled=1))
         ORDER BY sort_order, id`
      : `${AMENITIES_SELECT(scope, editorial)} WHERE tenant_id = ?1 AND active = 1${editorial ? "" : " AND is_global = 1"} ORDER BY sort_order, id`,
    scope.locationId != null ? [scope.tenantId,scope.locationId] : [scope.tenantId],
    amenityRowSchema,
  );
}

/** COW-73: published editorial overlay rows for amenities in this tenant. */
export function listScopedAmenityEditorial(
  db: D1Database,
  scope: TenantScope,
): Promise<AmenityEditorialContract[]> {
  return allScoped(
    db,
    "SELECT id AS amenity_id, tenant_id, short_name, short_description, long_description, active, COALESCE(updated_at, created_at) AS updated_at FROM amenities_features WHERE tenant_id = ?1",
    [scope.tenantId],
    amenityEditorialRowSchema,
  );
}

/**
 * COW-73: a room only opts into D1-sourced guest amenities once an editor has
 * published its own `room_amenities` document. Without that explicit per-room
 * decision the guest must keep the Webflow list, even if other rooms migrated.
 */
export async function hasPublishedRoomAmenities(
  db: D1Database,
  tenantId: string,
  roomTypeId: string,
): Promise<boolean> {
  const row = await db.prepare(
    `SELECT 1 FROM content_items
      WHERE tenant_id = ?1 AND kind = 'room_amenities' AND slug = ?2
        AND status = 'published'`,
  ).bind(tenantId, roomTypeId).first();
  return row !== null;
}

/**
 * Resolve the canonical media metadata table. Current migrations use
 * `media_assets_metadata`; legacy 0001-0031 snapshots use the singular name.
 */
export async function resolveMediaMetadataTable(db: D1Database): Promise<"media_assets_metadata" | "media_asset_metadata"> {
  const row = await db.prepare(
    "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = 'media_assets_metadata'",
  ).first();
  return row ? "media_assets_metadata" : "media_asset_metadata";
}

const GALLERY_SQL = `
  SELECT p.id AS placement_id, p.media_asset_id, p.display_order,
         a.original_filename,
         COALESCE(v.squarespace_url, a.squarespace_url) AS source_url,
         a.squarespace_asset_id AS source_asset_id,
         COALESCE(mf.excluded, 0) AS excluded,
         COALESCE(v.width, a.width) AS width,
         COALESCE(v.height, a.height) AS height,
         COALESCE(p.alt_text_override, a.alt_text) AS alt_text,
         COALESCE(p.caption_override, md.caption) AS caption,
         COALESCE(p.description_override, md.description) AS description,
         md.tags, md.current_version_id,
         vf.cloudinary_public_id, vf.cloudinary_version, vf.sha256
    FROM media_placements p
    JOIN room_types rt ON rt.id = p.target_id AND rt.tenant_id = p.tenant_id
    JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
    LEFT JOIN __MEDIA_METADATA_TABLE__ md
      ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
    LEFT JOIN media_versions v ON v.id = md.current_version_id
    LEFT JOIN media_version_files vf
      ON vf.version_id = v.id AND vf.tenant_id = a.tenant_id
    LEFT JOIN media_placement_flags mf
      ON mf.placement_id = p.id AND mf.tenant_id = p.tenant_id
   WHERE p.tenant_id = ?1 AND p.target_table = 'room_types'
     AND p.target_id = ?2 AND p.placement_type IN ('room_gallery', 'gallery')
   ORDER BY p.display_order, p.id`;

export async function listRoomGallery(
  db: D1Database,
  tenantId: string,
  roomTypeId: string,
): Promise<RoomGalleryRow[]> {
  const metadataTable = await resolveMediaMetadataTable(db);
  const result = await db.prepare(GALLERY_SQL.replace("__MEDIA_METADATA_TABLE__", metadataTable)).bind(tenantId, roomTypeId).all();
  const items: RoomGalleryRow[] = [];
  for (const row of result.results ?? []) {
    const parsed = roomGalleryRowSchema.safeParse(row);
    // One malformed registry row must not hide the rest of the room's gallery.
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

/** Slugs of rooms whose own assignment document has been published. */
export async function listPublishedRoomAmenitySlugs(
  db: D1Database,
  tenantId: string,
): Promise<Set<string>> {
  const result = await db.prepare(
    `SELECT slug FROM content_items
      WHERE tenant_id = ?1 AND kind = 'room_amenities' AND status = 'published'`,
  ).bind(tenantId).all();
  return new Set((result.results ?? []).map((row: any) => row.slug as string));
}

/** Room IDs with an explicitly published gallery document (W3.4 migration gate). */
export async function listPublishedRoomGallerySlugs(
  db: D1Database,
  tenantId: string,
): Promise<Set<string>> {
  const result = await db.prepare(
    `SELECT slug FROM content_items WHERE tenant_id = ?1 AND kind = 'room_gallery' AND status = 'published'`,
  ).bind(tenantId).all();
  return new Set((result.results ?? []).map((row: any) => row.slug as string));
}

/** Tenant-wide ordered assignments in one query, grouped by the caller. */
export function listRoomAmenityAssignmentsForTenant(
  db: D1Database,
  tenantId: string,
  publishedOnly = false,
): Promise<RoomAmenityAssignmentRow[]> {
  const activeClause = publishedOnly
    ? " AND (a.active IS NULL OR a.active = 1) AND (a.is_global=1 OR EXISTS (SELECT 1 FROM amenity_feature_locations afl WHERE afl.tenant_id=a.tenant_id AND afl.amenity_feature_id=a.id AND afl.location_id=rt.location_id AND afl.enabled=1))"
    : "";
  return allScoped(
    db,
    `SELECT ra.room_type_id, a.id AS amenity_id, a.name, a.image_name,
            COALESCE(CASE WHEN a.icon_id IS NOT NULL THEN 'api/icons/' || a.icon_id || '.svg' || CASE WHEN rt.location_id IS NULL THEN '' ELSE '?location=' || rt.location_id END END, a.image_path) AS image_path,
            a.sort_order,
            COALESCE(a.short_name, a.name) AS short_name,
            a.short_description, a.long_description,
            COALESCE(a.active, 1) AS active,
            ra.display_order, ra.excluded
       FROM room_type_amenities ra
       JOIN room_types rt ON rt.id = ra.room_type_id AND rt.tenant_id = ?1
       JOIN amenities_features a ON a.id = ra.amenity_id AND a.tenant_id = ?1
      WHERE 1 = 1${activeClause}
      ORDER BY ra.room_type_id, ra.display_order, a.sort_order, a.id`,
    [tenantId],
    roomAmenityAssignmentRowSchema,
  );
}

/**
 * COW-73: ordered amenities assigned to one room, joined to the published
 * editorial overlay. Tenant ownership is proven by both the room and the
 * amenity rows. `publishedOnly` hides inactive amenities from guest snapshots
 * while the admin keeps seeing them so they can be re-enabled.
 */
export function listRoomAmenityAssignments(
  db: D1Database,
  tenantId: string,
  roomTypeId: string,
  publishedOnly = false,
): Promise<RoomAmenityAssignmentRow[]> {
  const activeClause = publishedOnly
    ? " AND (a.active IS NULL OR a.active = 1) AND (a.is_global=1 OR EXISTS (SELECT 1 FROM amenity_feature_locations afl WHERE afl.tenant_id=a.tenant_id AND afl.amenity_feature_id=a.id AND afl.location_id=rt.location_id AND afl.enabled=1))"
    : "";
  return allScoped(
    db,
    `SELECT ra.room_type_id, a.id AS amenity_id, a.name, a.image_name,
            COALESCE(CASE WHEN a.icon_id IS NOT NULL THEN 'api/icons/' || a.icon_id || '.svg' || CASE WHEN rt.location_id IS NULL THEN '' ELSE '?location=' || rt.location_id END END, a.image_path) AS image_path,
            a.sort_order,
            COALESCE(a.short_name, a.name) AS short_name,
            a.short_description, a.long_description,
            COALESCE(a.active, 1) AS active,
            ra.display_order, ra.excluded
       FROM room_type_amenities ra
       JOIN room_types rt ON rt.id = ra.room_type_id AND rt.tenant_id = ?2
       JOIN amenities_features a ON a.id = ra.amenity_id AND a.tenant_id = ?2
      WHERE ra.room_type_id = ?1${activeClause}
      ORDER BY ra.display_order, a.sort_order, a.id`,
    [roomTypeId, tenantId],
    roomAmenityAssignmentRowSchema,
  );
}

export function listScopedAddOns(db: D1Database, scope: TenantScope): Promise<AddOnContract[]> {
  return allScoped(
    db,
    scope.locationId != null
      ? `${ADD_ONS_SELECT} WHERE e.tenant_id = ?1 AND e.status = 'published'
         AND (NOT EXISTS (SELECT 1 FROM location_extras le WHERE le.tenant_id=e.tenant_id AND le.extra_id=e.id)
           OR EXISTS (SELECT 1 FROM location_extras le WHERE le.tenant_id=e.tenant_id AND le.extra_id=e.id AND le.location_id=?2))
         ORDER BY e.sort_order, lower(COALESCE(NULLIF(trim(e.item_name), ''), e.name)), e.id`
      : `${ADD_ONS_SELECT} WHERE e.tenant_id = ?1 AND e.status = 'published' ORDER BY e.sort_order, lower(COALESCE(NULLIF(trim(e.item_name), ''), e.name)), e.id`,
    scope.locationId != null ? [scope.tenantId, scope.locationId] : [scope.tenantId],
    addOnRowSchema,
  );
}

/**
 * COW-158 property assignments for extras. An extra with no assignment row is
 * tenant-wide; an extra with rows is available only at those properties. This
 * is editorial scoping, never Mews availability.
 */
export function listScopedExtraAssignments(
  db: D1Database,
  scope: TenantScope,
): Promise<LocationExtraAssignmentContract[]> {
  return allScoped(
    db,
    scope.locationId != null
      ? "SELECT tenant_id, location_id, extra_id FROM location_extras WHERE tenant_id = ?1 AND location_id = ?2 ORDER BY location_id, extra_id"
      : "SELECT tenant_id, location_id, extra_id FROM location_extras WHERE tenant_id = ?1 ORDER BY location_id, extra_id",
    scope.locationId != null ? [scope.tenantId, scope.locationId] : [scope.tenantId],
    locationExtraAssignmentRowSchema,
  );
}

const UPGRADES_SELECT =
  "SELECT id, tenant_id, location_id, name, description, priority, audience_rule, room_rule, media_asset_id, status, created_at, updated_at FROM upgrades";

/** COW-158 scoped upgrade merchandising read; Mews owns any live upsell price. */
export function listScopedUpgrades(db: D1Database, scope: TenantScope): Promise<UpgradeContract[]> {
  return allScoped(
    db,
    scope.locationId != null
      ? `${UPGRADES_SELECT} WHERE tenant_id = ?1 AND status = 'published'
         AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=upgrades.location_id AND l.tenant_id=upgrades.tenant_id))
         AND (location_id = ?2 OR location_id IS NULL)
         ORDER BY priority DESC, name, id`
      : `${UPGRADES_SELECT} WHERE tenant_id = ?1 AND status = 'published'
         AND (location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id=upgrades.location_id AND l.tenant_id=upgrades.tenant_id))
         ORDER BY priority DESC, name, id`,
    scope.locationId != null ? [scope.tenantId, scope.locationId] : [scope.tenantId],
    upgradeRowSchema,
  );
}

export function listScopedLocations(
  db: D1Database,
  scope: TenantScope,
): Promise<LocationContract[]> {
  const query = locationsQuery(scope);
  return allScoped(db, query.sql, query.bindings, locationRowSchema);
}

// ---------------------------------------------------------------------------
// COW-97 editorial publication state and Mews reference metadata
// ---------------------------------------------------------------------------

const publishedIdRowSchema = z.object({ id: z.string().min(1) });

async function resolvePublicationTable(
  db: D1Database,
  preferred: "room_type_publications" | "location_publications",
  fallback: "room_type_publication" | "location_publication",
): Promise<string> {
  try {
    const stmtPref = db.prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?1",
    ).bind(preferred);
    const row = typeof (stmtPref as any).first === "function"
      ? await (stmtPref as any).first()
      : (await stmtPref.all())?.results?.[0];
    if (row) return preferred;

    const stmtFall = db.prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?1",
    ).bind(fallback);
    const fallbackRow = typeof (stmtFall as any).first === "function"
      ? await (stmtFall as any).first()
      : (await stmtFall.all())?.results?.[0];
    if (fallbackRow) return fallback;
  } catch {
    // ignore
  }
  return preferred;
}

/**
 * IDs visible to guests. A row with no publication record keeps the historical
 * published behavior; an explicit draft/archived record excludes it. Both the
 * source row and the publication row must belong to the requested tenant, so a
 * mismatched publication row can never publish another tenant's record.
 */
async function publishedEditorialIds(
  db: D1Database,
  scope: TenantScope,
  sourceTable: "room_types" | "locations",
  publicationTable: "room_type_publication" | "location_publication" | "room_type_publications" | "location_publications",
  publicationIdColumn: "room_type_id" | "location_id",
  scopeColumn: "location_id" | "id",
): Promise<Set<string>> {
  const preferred = publicationTable.endsWith("s")
    ? (publicationTable as "room_type_publications" | "location_publications")
    : (`${publicationTable}s` as "room_type_publications" | "location_publications");
  const fallback = publicationTable.endsWith("s")
    ? (publicationTable.slice(0, -1) as "room_type_publication" | "location_publication")
    : (publicationTable as "room_type_publication" | "location_publication");
  const actualTable = await resolvePublicationTable(db, preferred, fallback);

  const scoped = scope.locationId != null;
  const where = scoped
    ? `rt.tenant_id = ?1 AND rt.${scopeColumn} = ?2`
    : "rt.tenant_id = ?1";
  const rows = await allScoped(
    db,
    `SELECT rt.id AS id FROM ${sourceTable} rt
       LEFT JOIN ${actualTable} p
         ON p.tenant_id = rt.tenant_id AND p.${publicationIdColumn} = rt.id
      WHERE ${where} AND (p.${publicationIdColumn} IS NULL OR p.status = 'published')`,
    scoped ? [scope.tenantId, scope.locationId] : [scope.tenantId],
    publishedIdRowSchema,
  );
  return new Set(rows.map((row) => row.id));
}

export function publishedRoomTypeIds(db: D1Database, scope: TenantScope): Promise<Set<string>> {
  return publishedEditorialIds(
    db, scope, "room_types", "room_type_publications", "room_type_id", "location_id",
  );
}

export function publishedLocationIds(db: D1Database, scope: TenantScope): Promise<Set<string>> {
  return publishedEditorialIds(
    db, scope, "locations", "location_publications", "location_id", "id",
  );
}

export async function listPublishedRoomTypes(
  db: D1Database,
  scope: TenantScope,
): Promise<RoomTypeContract[]> {
  const ids = await publishedRoomTypeIds(db, scope);
  const rows = await listScopedRoomTypes(db, scope);
  return rows.filter((row) => ids.has(row.id));
}

export async function listPublishedLocations(
  db: D1Database,
  scope: TenantScope,
): Promise<LocationContract[]> {
  const ids = await publishedLocationIds(db, scope);
  const rows = await listScopedLocations(db, scope);
  return rows.filter((row) => ids.has(row.id));
}

export async function listRoomTypePublications(
  db: D1Database,
  scope: TenantScope,
): Promise<RoomTypePublicationContract[]> {
  const actualTable = await resolvePublicationTable(db, "room_type_publications", "room_type_publication");
  return allScoped(
    db,
    `SELECT p.tenant_id, p.room_type_id, p.status, p.state_source, p.source_snapshot_date, p.updated_at
       FROM ${actualTable} p
       JOIN room_types rt ON rt.id = p.room_type_id AND rt.tenant_id = p.tenant_id
      WHERE p.tenant_id = ?1 AND (?2 IS NULL OR rt.location_id = ?2)`,
    [scope.tenantId, scope.locationId ?? null],
    roomTypePublicationRowSchema,
  );
}

export async function listLocationPublications(
  db: D1Database,
  scope: TenantScope,
): Promise<LocationPublicationContract[]> {
  const actualTable = await resolvePublicationTable(db, "location_publications", "location_publication");
  return allScoped(
    db,
    `SELECT p.tenant_id, p.location_id, p.status, p.state_source, p.source_snapshot_date, p.updated_at
       FROM ${actualTable} p
       JOIN locations l ON l.id = p.location_id AND l.tenant_id = p.tenant_id
      WHERE p.tenant_id = ?1 AND (?2 IS NULL OR p.location_id = ?2)`,
    [scope.tenantId, scope.locationId ?? null],
    locationPublicationRowSchema,
  );
}

/** Stable Mews reference metadata. No ARI type can be stored here. */
export function listMewsReferenceSync(
  db: D1Database,
  scope: TenantScope,
  referenceType?: MewsReferenceType,
): Promise<MewsReferenceSyncContract[]> {
  return allScoped(
    db,
    `SELECT id, tenant_id, location_id, reference_type, reference_id, payload_json,
            source_system, synced_at, reconciled_at, created_at
       FROM mews_reference_sync
      WHERE tenant_id = ?1 AND (?2 IS NULL OR location_id = ?2)
        AND (?3 IS NULL OR reference_type = ?3)
      ORDER BY reference_type, reference_id`,
    [scope.tenantId, scope.locationId ?? null, referenceType ?? null],
    mewsReferenceSyncRowSchema,
  );
}

/**
 * Explicit D1 editor decision. Stamping `state_source='editor'` makes the row
 * immune to both migration re-application and CMS reseeding.
 */
export async function setRoomTypePublication(
  db: D1Database,
  scope: TenantScope,
  roomTypeId: string,
  status: EditorialStatus,
  sourceSnapshotDate: string | null = null,
): Promise<RoomTypePublicationContract> {
  const actualTable = await resolvePublicationTable(db, "room_type_publications", "room_type_publication");
  await db.prepare(
    `INSERT INTO ${actualTable}
       (tenant_id, room_type_id, status, state_source, source_snapshot_date)
     VALUES (?1, ?2, ?3, 'editor', ?4)
     ON CONFLICT (tenant_id, room_type_id) DO UPDATE SET
       status = excluded.status,
       state_source = 'editor',
       source_snapshot_date = excluded.source_snapshot_date,
       updated_at = datetime('now')`,
  ).bind(scope.tenantId, roomTypeId, status, sourceSnapshotDate).run();
  const rows = await listRoomTypePublications(db, scope);
  const updated = rows.find((row) => row.roomTypeId === roomTypeId);
  if (!updated) throw new Error(`room type ${roomTypeId} is outside the requested scope`);
  return updated;
}

export async function setLocationPublication(
  db: D1Database,
  scope: TenantScope,
  locationId: string,
  status: EditorialStatus,
  sourceSnapshotDate: string | null = null,
): Promise<LocationPublicationContract> {
  const actualTable = await resolvePublicationTable(db, "location_publications", "location_publication");
  await db.prepare(
    `INSERT INTO ${actualTable}
       (tenant_id, location_id, status, state_source, source_snapshot_date)
     VALUES (?1, ?2, ?3, 'editor', ?4)
     ON CONFLICT (tenant_id, location_id) DO UPDATE SET
       status = excluded.status,
       state_source = 'editor',
       source_snapshot_date = excluded.source_snapshot_date,
       updated_at = datetime('now')`,
  ).bind(scope.tenantId, locationId, status, sourceSnapshotDate).run();
  const rows = await listLocationPublications(db, scope);
  const updated = rows.find((row) => row.locationId === locationId);
  if (!updated) throw new Error(`location ${locationId} is outside the requested scope`);
  return updated;
}

// ---------------------------------------------------------------------------
// COW-149 shared editorial entity links
// ---------------------------------------------------------------------------

/** Bind one editor item to its concrete owning entity (exactly one owner col). */
export async function linkContentItemToEntity(
  db: D1Database,
  tenantId: string,
  contentItemId: string,
  kind: string,
  link: {
    groupLocationId?: string | null;
    locationId?: string | null;
    buildingId?: string | null;
    roomTypeId?: string | null;
    roomTypeGroupId?: string | null;
    amenityId?: string | null;
    policyDefinitionId?: string | null;
    rateId?: string | null;
    extraId?: string | null;
    outletId?: string | null;
    eventId?: string | null;
    upgradeId?: string | null;
    iconId?: string | null;
    rateThemeId?: string | null;
    settingId?: string | null;
    copyId?: string | null;
  },
): Promise<EditorialEntityLinkRow> {
  const {
    groupLocationId, locationId, buildingId, roomTypeId, roomTypeGroupId,
    amenityId, policyDefinitionId, rateId, extraId, outletId,
    eventId, upgradeId, iconId, rateThemeId, settingId, copyId,
  } = link;
  // The content item must exist and belong to the same tenant as the link.
  const contentItem = await db.prepare(
    "SELECT 1 AS ok FROM content_items WHERE id = ?1 AND tenant_id = ?2",
  ).bind(contentItemId, tenantId).first();
  if (!contentItem) throw new Error("content item does not belong to tenant");
  // The populated owner column must match the content kind's canonical owner.
  const ownerCol = EDITOR_KIND_OWNER_COLUMN[kind];
  if (ownerCol) {
    const populated = Object.entries(link).filter(([, v]) => v != null && v !== "");
    if (populated.length !== 1 || populated[0][0] !== ownerCol) {
      throw new Error("kind/owner mismatch");
    }
  }
  // Same-tenant ownership: reject any owner row that does not belong to the
  // item's tenant, mirroring createEditorDraft's assertion.
  const ownerErr = await assertOwnerInTenant(db, tenantId, link);
  if (ownerErr) throw new Error(ownerErr);
  await db.prepare(
    `INSERT INTO editorial_entity_links
       (tenant_id, content_item_id, kind, group_location_id, location_id,
        building_id, room_type_id, room_type_group_id, amenity_id,
        policy_definition_id, rate_id, extra_id, outlet_id,
        event_id, upgrade_id, icon_id, rate_theme_id, setting_id, copy_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
             ?15, ?16, ?17, ?18, ?19)
     ON CONFLICT (tenant_id, content_item_id) DO UPDATE SET
        kind = excluded.kind,
        group_location_id = excluded.group_location_id,
        location_id = excluded.location_id,
        building_id = excluded.building_id,
        room_type_id = excluded.room_type_id,
        room_type_group_id = excluded.room_type_group_id,
        amenity_id = excluded.amenity_id,
        policy_definition_id = excluded.policy_definition_id,
        rate_id = excluded.rate_id,
        extra_id = excluded.extra_id,
        outlet_id = excluded.outlet_id,
        event_id = excluded.event_id,
        upgrade_id = excluded.upgrade_id,
        icon_id = excluded.icon_id,
        rate_theme_id = excluded.rate_theme_id,
        setting_id = excluded.setting_id,
        copy_id = excluded.copy_id,
        updated_at = datetime('now')`,
  ).bind(
    tenantId, contentItemId, kind,
    groupLocationId ?? null, locationId ?? null, buildingId ?? null,
    roomTypeId ?? null, roomTypeGroupId ?? null, amenityId ?? null,
    policyDefinitionId ?? null, rateId ?? null,
    extraId ?? null, outletId ?? null, eventId ?? null, upgradeId ?? null,
    iconId ?? null, rateThemeId ?? null, settingId ?? null, copyId ?? null,
  ).run();
  const linkRow = await getEntityLink(db, tenantId, contentItemId);
  if (!linkRow) throw new Error("editorial_entity_link_insert_failed");
  return linkRow;
}

/** Remove the entity link for one editor item. */
export async function unlinkContentItemEntity(
  db: D1Database,
  tenantId: string,
  contentItemId: string,
): Promise<void> {
  await db.prepare(
    "DELETE FROM editorial_entity_links WHERE tenant_id = ?1 AND content_item_id = ?2",
  ).bind(tenantId, contentItemId).run();
}

/** The concrete owner of one editor item, tenant scoped. */
export async function getEntityLink(
  db: D1Database,
  tenantId: string,
  contentItemId: string,
): Promise<EditorialEntityLinkRow | null> {
  const row = await db.prepare(
    `SELECT tenant_id, content_item_id, kind, group_location_id, location_id,
            building_id, room_type_id, room_type_group_id, amenity_id,
            policy_definition_id, rate_id, extra_id, outlet_id,
            event_id, upgrade_id, icon_id, rate_theme_id, setting_id, copy_id,
            updated_at
       FROM editorial_entity_links
      WHERE tenant_id = ?1 AND content_item_id = ?2`,
  ).bind(tenantId, contentItemId).first();
  if (!row) return null;
  return editorialEntityLinkRowSchema.parse(row);
}

/** All entity links for a tenant, optionally filtered by kind. */
export async function listEntityLinks(
  db: D1Database,
  tenantId: string,
  kind?: string,
): Promise<EditorialEntityLinkRow[]> {
  const columns =
    "tenant_id, content_item_id, kind, group_location_id, location_id, " +
    "building_id, room_type_id, room_type_group_id, amenity_id, " +
    "policy_definition_id, rate_id, extra_id, outlet_id, " +
    "event_id, upgrade_id, icon_id, rate_theme_id, setting_id, copy_id, " +
    "updated_at";
  const sql = kind
    ? `SELECT ${columns} FROM editorial_entity_links WHERE tenant_id = ?1 AND kind = ?2 ORDER BY updated_at DESC, content_item_id`
    : `SELECT ${columns} FROM editorial_entity_links WHERE tenant_id = ?1 ORDER BY updated_at DESC, content_item_id`;
  const result = await allScoped(
    db, sql, kind ? [tenantId, kind] : [tenantId], editorialEntityLinkRowSchema,
  );
  return result;
}

export function listScopedEvents(
  db: D1Database,
  scope: TenantScope,
): Promise<EventContract[]> {
  const query = eventsQuery(scope);
  return allScoped(db, query.sql, query.bindings, eventRowSchema);
}

export function listScopedMediaAssets(
  db: D1Database,
  scope: TenantScope,
  kind?: "image" | "video" | "document",
): Promise<MediaAssetContract[]> {
  const query = mediaAssetsQuery(scope, kind);
  return allScoped(db, query.sql, query.bindings, mediaAssetRowSchema);
}

/** Resolves a legacy ID/CDN URL to its stable media asset within the tenant. */
export async function resolveMediaAlias(
  db: D1Database,
  scope: TenantScope,
  aliasType: MediaAliasType,
  aliasValue: string,
): Promise<MediaAliasContract | null> {
  const query = mediaAliasQuery(scope, aliasType, aliasValue);
  const rows = await allScoped(db, query.sql, query.bindings, mediaAliasRowSchema);
  return rows[0] ?? null;
}

export async function getProvenance(
  db: D1Database,
  scope: TenantScope,
  targetTable: string,
  targetId: string,
): Promise<ContentProvenanceContract | null> {
  const query = provenanceQuery(scope, targetTable, targetId);
  const rows = await allScoped(db, query.sql, query.bindings, contentProvenanceRowSchema);
  return rows[0] ?? null;
}