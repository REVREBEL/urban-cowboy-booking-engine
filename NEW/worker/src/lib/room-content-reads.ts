/**
 * Slice 03 canonical D1 guest readers for Room Selection:
 * - GET /api/content/buildings
 * - GET /api/content/room-type-reviews (including published amenities, galleries, hotspots)
 */
import { z } from "zod";
import type { Env } from "../types/env.ts";
import { guestScopeFailure, resolveGuestScope } from "./guest-scope.ts";
import {
  cmsIconUrl,
  cmsPhotoKeys,
  remapCrop,
  toDisplayPercent,
  transformOrientation,
  type ExifOrientation,
} from "./hotspot-geometry.ts";

type RoomTypeGroupKey =
  | "alpine"
  | "walden"
  | "lodge"
  | "forest-house"
  | "cabin"
  | "chalet"
  | "opas"
  | "slide-mountain"
  | "mountain-view";

interface BuildingPolicyCms {
  id: string;
  name: string;
  slug: string | null;
}

interface BuildingCms {
  id: string;
  groupKey: RoomTypeGroupKey;
  name: string;
  slug: string;
  subheading: string | null;
  shortDescription: string | null;
  featureBenefits: string | null;
  heroImageUrl: string | null;
  galleryImages: string[];
  iconUrl: string | null;
  policy: BuildingPolicyCms[];
}

interface CmsRoomAmenity {
  id: string;
  name: string;
  shortName: string;
  shortDescription: string | null;
  longDescription: string | null;
  iconPath: string | null;
  imageUrl: string | null;
  restricted: boolean;
}

interface CmsPhotoHotspot {
  id: string;
  amenityId: string;
  photoKey: string;
  x: number;
  y: number;
  order: number;
}

type CmsPhotoHotspotMap = Record<string, CmsPhotoHotspot[]>;
type CmsPhotoHotspotMapByRoom = Record<string, CmsPhotoHotspotMap>;

const ICON_NAME = /^[a-z0-9_-]+\.svg$/i;
const NO_STORE_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const safeUrl = (value: unknown): string | null => {
  const candidate = text(value);
  return /^https:\/\//i.test(candidate) ? candidate : null;
};
const safeIconUrl = (value: unknown): string | null => {
  const candidate = text(value);
  if (!candidate) return null;
  return /^https:\/\//i.test(candidate) || (candidate.startsWith("/") && !candidate.startsWith("//"))
    ? candidate
    : null;
};

const fail = (error: string, status = 503): Response =>
  new Response(JSON.stringify({ error }), { status, headers: NO_STORE_HEADERS });

function scopeError(error: unknown): Response {
  const scopeFailure = guestScopeFailure(error);
  if (scopeFailure) return fail(scopeFailure.error, scopeFailure.status);
  console.warn("[room-content-reads] D1 read failed", error instanceof Error ? error.message : error);
  return fail("d1_read_failed");
}

const GROUP_BY_SLUG: Readonly<Record<string, RoomTypeGroupKey>> = {
  "alpine-haus": "alpine",
  "walden-haus": "walden",
  "the-lodge": "lodge",
  "forest-house": "forest-house",
  "the-cabin": "cabin",
  chalet: "chalet",
  "opas-cabin": "opas",
  "slide-mountain-haus": "slide-mountain",
  "mountain-view-haus": "mountain-view",
};
const GROUP_KEYS = new Set<string>(Object.values(GROUP_BY_SLUG));

function groupBuildings(items: BuildingCms[]) {
  const buildingGroups: Partial<Record<RoomTypeGroupKey, BuildingCms[]>> = {};
  for (const item of items) {
    (buildingGroups[item.groupKey] ??= []).push(item);
  }
  const buildings: Partial<Record<RoomTypeGroupKey, BuildingCms>> = {};
  for (const [key, list] of Object.entries(buildingGroups) as [RoomTypeGroupKey, BuildingCms[]][]) {
    if (list.length) buildings[key] = list[0];
  }
  return { buildings, buildingGroups };
}

async function resolveMediaMetadataTable(
  db: D1Database,
): Promise<"media_assets_metadata" | "media_asset_metadata"> {
  const row = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = 'media_assets_metadata'",
    )
    .first();
  return row ? "media_assets_metadata" : "media_asset_metadata";
}

async function resolvePublicationTable(
  db: D1Database,
  preferred: "room_type_publications",
  fallback: "room_type_publication",
): Promise<"room_type_publications" | "room_type_publication"> {
  const row = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?1",
    )
    .bind(preferred)
    .first();
  return row ? preferred : fallback;
}

async function getPublishedSnapshot(
  db: D1Database,
  tenantId: string,
  collection: "roomAmenities" | "roomGallery",
): Promise<{ payloadJson: string } | null> {
  const pointer = await db
    .prepare(
      `SELECT current_version
         FROM snapshot_pointers
        WHERE tenant_id = ?1 AND location_id = '' AND collection = ?2`,
    )
    .bind(tenantId, collection)
    .first<{ current_version: string }>();
  if (!pointer?.current_version) return null;
  return db
    .prepare(
      `SELECT payload_json AS payloadJson
         FROM published_snapshots
        WHERE tenant_id = ?1 AND location_id = '' AND collection = ?2 AND version = ?3`,
    )
    .bind(tenantId, collection, pointer.current_version)
    .first<{ payloadJson: string }>();
}

const buildingRowSchema = z.object({
  id: z.string().min(1),
  slug: z.string().nullable(),
  name: z.string(),
  subheadline: z.string().nullable(),
  short_description: z.string().nullable(),
  long_description: z.string().nullable(),
  feature_benefits: z.string().nullable(),
});

export async function serveBuildings(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return fail("d1_not_configured");
  try {
    const scope = await resolveGuestScope(request, env);
    const buildingQuery = scope.locationId
      ? `SELECT id, slug, name, subheadline, short_description, long_description, feature_benefits
           FROM buildings
          WHERE tenant_id = ?1 AND status = 'published' AND (location_id = ?2 OR location_id IS NULL)
          ORDER BY sort_order, name, id`
      : `SELECT id, slug, name, subheadline, short_description, long_description, feature_benefits
           FROM buildings
          WHERE tenant_id = ?1 AND status = 'published'
          ORDER BY sort_order, name, id`;
    const buildingRows =
      (
        await env.DB.prepare(buildingQuery)
          .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
          .all()
      ).results ?? [];
    if (buildingRows.length === 0) return fail("d1_content_incomplete");
    const parsedRows = buildingRows.map((row) => buildingRowSchema.safeParse(row));

    const junctionQuery = scope.locationId
      ? `SELECT rtb.building_id, rtb.group_id
           FROM room_type_group_buildings rtb
           JOIN buildings b ON b.id = rtb.building_id AND b.tenant_id = rtb.tenant_id
          WHERE rtb.tenant_id = ?1 AND (b.location_id = ?2 OR b.location_id IS NULL)
          ORDER BY rtb.building_id, rtb.group_id`
      : `SELECT building_id, group_id
           FROM room_type_group_buildings
          WHERE tenant_id = ?1
          ORDER BY building_id, group_id`;
    const junctions =
      (
        await env.DB.prepare(junctionQuery)
          .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
          .all<{ building_id: string; group_id: string }>()
      ).results ?? [];
    const groupsByBuilding = new Map<string, Set<RoomTypeGroupKey>>();
    for (const row of junctions) {
      if (!GROUP_KEYS.has(row.group_id)) continue;
      const values = groupsByBuilding.get(row.building_id) ?? new Set<RoomTypeGroupKey>();
      values.add(row.group_id as RoomTypeGroupKey);
      groupsByBuilding.set(row.building_id, values);
    }

    const metadataTable = await resolveMediaMetadataTable(env.DB);
    const mediaQuery = scope.locationId
      ? `SELECT p.target_id, p.placement_type, p.display_order,
                COALESCE(v.squarespace_url, a.squarespace_url) AS source_url
           FROM media_placements p
           JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
           LEFT JOIN ${metadataTable} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
           LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
          WHERE p.tenant_id = ?1 AND p.target_table = 'buildings'
            AND p.placement_type IN ('hero', 'gallery', 'icon')
            AND COALESCE(md.status, 'active') = 'active'
            AND (a.location_id = ?2 OR a.location_id IS NULL)
          ORDER BY p.target_id, p.placement_type, p.display_order, p.id`
      : `SELECT p.target_id, p.placement_type, p.display_order,
                COALESCE(v.squarespace_url, a.squarespace_url) AS source_url
           FROM media_placements p
           JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
           LEFT JOIN ${metadataTable} md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
           LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
          WHERE p.tenant_id = ?1 AND p.target_table = 'buildings'
            AND p.placement_type IN ('hero', 'gallery', 'icon')
            AND COALESCE(md.status, 'active') = 'active'
          ORDER BY p.target_id, p.placement_type, p.display_order, p.id`;
    const mediaRows =
      (
        await env.DB.prepare(mediaQuery)
          .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
          .all<{ target_id: string; placement_type: string; source_url: string | null }>()
      ).results ?? [];
    const media = new Map<string, { hero: string | null; gallery: string[]; icon: string | null }>();
    for (const row of mediaRows) {
      const entry = media.get(row.target_id) ?? { hero: null, gallery: [], icon: null };
      if (row.placement_type === "hero") {
        const url = safeUrl(row.source_url);
        if (url && !entry.hero) entry.hero = url;
      } else if (row.placement_type === "gallery") {
        const url = safeUrl(row.source_url);
        if (url && !entry.gallery.includes(url)) entry.gallery.push(url);
      } else if (row.placement_type === "icon") {
        const url = safeIconUrl(row.source_url);
        if (url && !entry.icon) entry.icon = url;
      }
      media.set(row.target_id, entry);
    }

    const pubTable = await resolvePublicationTable(
      env.DB,
      "room_type_publications",
      "room_type_publication",
    );
    const policyQuery = scope.locationId
      ? `SELECT rt.building_id, p.id AS policy_id, p.name, p.slug
           FROM room_types rt
           LEFT JOIN ${pubTable} rp ON rp.tenant_id = rt.tenant_id AND rp.room_type_id = rt.id
           JOIN policy_assignments pa
             ON pa.tenant_id = rt.tenant_id AND pa.room_type_id = rt.id AND pa.policy_type_id = 'room_type'
           JOIN policies p ON p.tenant_id = pa.tenant_id AND p.id = pa.policy_id
          WHERE rt.tenant_id = ?1 AND rt.location_id = ?2 AND rt.building_id IS NOT NULL
            AND (rp.room_type_id IS NULL OR rp.status = 'published')
            AND p.active = 1 AND pa.enabled = 1 AND pa.member_only = 0
            AND (pa.booking_start_date IS NULL OR pa.booking_start_date < date('now')
              OR (pa.booking_start_date = date('now') AND (pa.booking_start_time IS NULL OR pa.booking_start_time <= time('now'))))
            AND (pa.booking_end_date IS NULL OR pa.booking_end_date > date('now')
              OR (pa.booking_end_date = date('now') AND (pa.booking_end_time IS NULL OR pa.booking_end_time >= time('now'))))
          ORDER BY rt.building_id, pa.display_order, p.name, p.id`
      : `SELECT rt.building_id, p.id AS policy_id, p.name, p.slug
           FROM room_types rt
           LEFT JOIN ${pubTable} rp ON rp.tenant_id = rt.tenant_id AND rp.room_type_id = rt.id
           JOIN policy_assignments pa
             ON pa.tenant_id = rt.tenant_id AND pa.room_type_id = rt.id AND pa.policy_type_id = 'room_type'
           JOIN policies p ON p.tenant_id = pa.tenant_id AND p.id = pa.policy_id
          WHERE rt.tenant_id = ?1 AND rt.building_id IS NOT NULL
            AND (rp.room_type_id IS NULL OR rp.status = 'published')
            AND p.active = 1 AND pa.enabled = 1 AND pa.member_only = 0
            AND (pa.booking_start_date IS NULL OR pa.booking_start_date < date('now')
              OR (pa.booking_start_date = date('now') AND (pa.booking_start_time IS NULL OR pa.booking_start_time <= time('now'))))
            AND (pa.booking_end_date IS NULL OR pa.booking_end_date > date('now')
              OR (pa.booking_end_date = date('now') AND (pa.booking_end_time IS NULL OR pa.booking_end_time >= time('now'))))
          ORDER BY rt.building_id, pa.display_order, p.name, p.id`;
    const policyRows =
      (
        await env.DB.prepare(policyQuery)
          .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
          .all<{ building_id: string; policy_id: string; name: string; slug: string | null }>()
      ).results ?? [];
    const policies = new Map<string, BuildingPolicyCms[]>();
    for (const row of policyRows) {
      const list = policies.get(row.building_id) ?? [];
      if (!list.some((item) => item.id === row.policy_id)) {
        list.push({ id: row.policy_id, name: row.name, slug: row.slug });
      }
      policies.set(row.building_id, list);
    }

    const all: BuildingCms[] = [];
    for (const parsed of parsedRows) {
      if (!parsed.success) return fail("d1_content_incomplete");
      const row = parsed.data;
      const slug = text(row.slug);
      const name = text(row.name);
      const keys = groupsByBuilding.get(row.id);
      const groupKeys = keys?.size ? [...keys] : GROUP_BY_SLUG[slug] ? [GROUP_BY_SLUG[slug]] : [];
      if (!slug || !name || !groupKeys.length) return fail("d1_content_incomplete");
      const benefits = text(row.feature_benefits);
      const longDescription = text(row.long_description);
      const shortDescription =
        text(row.short_description) ||
        (benefits && longDescription.endsWith(benefits)
          ? longDescription.slice(0, -benefits.length).trim()
          : longDescription);
      const pictures = media.get(row.id) ?? { hero: null, gallery: [], icon: null };
      for (const groupKey of groupKeys) {
        all.push({
          id: row.id,
          groupKey,
          name,
          slug,
          subheading: text(row.subheadline) || null,
          shortDescription: shortDescription || null,
          featureBenefits: benefits || null,
          heroImageUrl: pictures.hero,
          galleryImages: pictures.gallery,
          iconUrl: pictures.icon,
          policy: policies.get(row.id) ?? [],
        });
      }
    }

    const grouped = groupBuildings(all);
    return new Response(
      JSON.stringify({ ...grouped, generatedAt: new Date().toISOString(), stale: false }),
      {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=300",
          "X-Content-Source": "d1",
        },
      },
    );
  } catch (error) {
    return scopeError(error);
  }
}

interface SnapshotAmenity {
  amenityId: string;
  name: string;
  shortName: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  imagePath: string | null;
  imageName: string | null;
  displayOrder: number;
  excluded: boolean;
}

function amenityIconPath(imagePath: string | null, imageName: string | null): string | null {
  const explicit = cmsIconUrl(imagePath);
  if (explicit) return explicit;
  const name = imageName?.trim();
  return name && ICON_NAME.test(name) ? cmsIconUrl(`assets/icons/icons-simple/${name}`) : null;
}

async function loadPublishedAmenities(
  db: D1Database,
  tenantId: string,
): Promise<Record<string, CmsRoomAmenity[]>> {
  const [snapshot, publishedRes] = await Promise.all([
    getPublishedSnapshot(db, tenantId, "roomAmenities"),
    db
      .prepare(
        `SELECT slug FROM content_items
          WHERE tenant_id = ?1 AND kind = 'room_amenities' AND status = 'published'`,
      )
      .bind(tenantId)
      .all<{ slug: string }>(),
  ]);
  const publishedCount = (publishedRes.results ?? []).length;
  if (!snapshot) {
    if (publishedCount > 0) throw new Error("d1_content_incomplete");
    return {};
  }
  const stored = JSON.parse(snapshot.payloadJson) as {
    items?: Array<{ id: string; payload?: Record<string, unknown> }>;
  } | null;
  const records = stored?.items;
  if (!Array.isArray(records)) throw new Error("d1_content_incomplete");

  const overlay: Record<string, CmsRoomAmenity[]> = {};
  for (const record of records) {
    const roomId = String(record.payload?.mewsRoomCategoryId ?? "");
    if (!roomId || record.payload?.migrated !== true) continue;
    const amenities = Array.isArray(record.payload?.amenities)
      ? (record.payload.amenities as SnapshotAmenity[])
      : [];
    overlay[roomId] = amenities
      .slice()
      .sort((a, b) => a.displayOrder - b.displayOrder || a.amenityId.localeCompare(b.amenityId))
      .map((amenity) => ({
        id: amenity.amenityId,
        name: amenity.name,
        shortName: amenity.shortName || amenity.name,
        shortDescription: amenity.shortDescription ?? null,
        longDescription: amenity.longDescription ?? null,
        iconPath: amenityIconPath(amenity.imagePath, amenity.imageName),
        imageUrl: null,
        restricted: amenity.excluded === true,
      }));
  }
  return overlay;
}

async function loadPublishedGalleries(
  db: D1Database,
  tenantId: string,
): Promise<Record<string, { roomTypeId: string; images: string[] }>> {
  const [snapshot, publishedRes] = await Promise.all([
    getPublishedSnapshot(db, tenantId, "roomGallery"),
    db
      .prepare(
        `SELECT slug FROM content_items
          WHERE tenant_id = ?1 AND kind = 'room_gallery' AND status = 'published'`,
      )
      .bind(tenantId)
      .all<{ slug: string }>(),
  ]);
  const publishedRooms = new Set((publishedRes.results ?? []).map((row) => row.slug));
  if (!publishedRooms.size) return {};
  if (!snapshot) throw new Error("d1_content_incomplete");

  const payload = JSON.parse(snapshot.payloadJson) as {
    items?: Array<{
      id?: unknown;
      payload?: { mewsRoomCategoryId?: unknown; items?: Array<{ sourceUrl?: unknown }> };
    }>;
  };
  const galleries: Record<string, { roomTypeId: string; images: string[] }> = {};
  for (const record of payload.items ?? []) {
    const roomId = typeof record.id === "string" ? record.id : "";
    if (!publishedRooms.has(roomId)) continue;
    const mewsId = record.payload?.mewsRoomCategoryId;
    if (typeof mewsId !== "string" || !mewsId.trim()) continue;
    const images = (record.payload?.items ?? [])
      .map((item) => item.sourceUrl)
      .filter((url): url is string => typeof url === "string" && url.length > 0);
    if (!images.length) continue;
    galleries[mewsId] = { roomTypeId: mewsId, images };
  }
  return galleries;
}

interface PublishedHotspotRow {
  id: string;
  room_id: string;
  amenity_id: string;
  source_x: number;
  source_y: number;
  display_order: number;
  source_width: number | null;
  source_height: number | null;
  exif_orientation: number;
  crop_left: number | null;
  crop_top: number | null;
  crop_width: number | null;
  crop_height: number | null;
  squarespace_asset_id: string | null;
  squarespace_url: string | null;
  current_orientation: number | null;
}

function guestPoint(row: PublishedHotspotRow): { x: number; y: number } {
  const source = { width: row.source_width ?? 0, height: row.source_height ?? 0 };
  const crop =
    row.crop_left !== null &&
    row.crop_top !== null &&
    row.crop_width !== null &&
    row.crop_height !== null
      ? { left: row.crop_left, top: row.crop_top, width: row.crop_width, height: row.crop_height }
      : null;
  let point = { x: row.source_x, y: row.source_y };
  const remapped = remapCrop(point, source, crop);
  if (remapped) point = remapped;
  const from = (row.exif_orientation || 1) as ExifOrientation;
  const to = (row.current_orientation || from) as ExifOrientation;
  if (to !== from) point = transformOrientation(point, from, to);
  return toDisplayPercent(point);
}

async function loadPublishedHotspots(
  db: D1Database,
  tenantId: string,
): Promise<CmsPhotoHotspotMapByRoom> {
  const metadataTable = await resolveMediaMetadataTable(db);
  const result = await db
    .prepare(
      `SELECT m.id, p.target_id AS room_id, m.amenity_id, m.source_x, m.source_y,
              m.display_order, m.source_width, m.source_height, m.exif_orientation,
              m.crop_left, m.crop_top, m.crop_width, m.crop_height,
              a.squarespace_asset_id, a.squarespace_url,
              cf.exif_orientation AS current_orientation
         FROM photo_hotspot_mappings m
         JOIN media_placements p
           ON p.id = m.placement_id AND p.tenant_id = m.tenant_id AND p.target_table = 'room_types'
         JOIN media_assets a ON a.id = m.media_asset_id AND a.tenant_id = m.tenant_id
         LEFT JOIN ${metadataTable} md
           ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
         LEFT JOIN media_version_fingerprints cf
           ON cf.version_id = md.current_version_id AND cf.tenant_id = a.tenant_id
        WHERE m.tenant_id = ?1
          AND m.status = 'published'
          AND m.review_state = 'approved'
          AND (m.review_reason IS NULL OR m.review_reason != 'deleted')
        ORDER BY p.target_id, a.id, m.display_order, m.id`,
    )
    .bind(tenantId)
    .all<PublishedHotspotRow>();

  const byRoom: CmsPhotoHotspotMapByRoom = {};
  for (const raw of result.results ?? []) {
    const point = guestPoint(raw);
    const keys = new Set<string>();
    if (raw.squarespace_asset_id) {
      for (const key of cmsPhotoKeys(raw.squarespace_asset_id)) keys.add(key);
    }
    if (raw.squarespace_url) {
      for (const key of cmsPhotoKeys(raw.squarespace_url)) keys.add(key);
    }
    for (const key of keys) {
      const roomMap = (byRoom[raw.room_id] ??= {});
      (roomMap[key] ??= []).push({
        id: raw.id,
        amenityId: raw.amenity_id,
        photoKey: key,
        x: point.x,
        y: point.y,
        order: raw.display_order,
      });
    }
  }
  return byRoom;
}

export async function serveRoomTypeReviews(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return fail("d1_not_configured");
  try {
    const scope = await resolveGuestScope(request, env);
    const pubTable = await resolvePublicationTable(
      env.DB,
      "room_type_publications",
      "room_type_publication",
    );
    const roomsQuery = scope.locationId
      ? `SELECT rt.id, rt.mews_room_category_id, rt.short_description, rt.long_description
           FROM room_types rt
           LEFT JOIN ${pubTable} rp ON rp.tenant_id = rt.tenant_id AND rp.room_type_id = rt.id
          WHERE rt.tenant_id = ?1 AND rt.location_id = ?2
            AND (rp.room_type_id IS NULL OR rp.status = 'published')
          ORDER BY rt.sort_order, rt.id`
      : `SELECT rt.id, rt.mews_room_category_id, rt.short_description, rt.long_description
           FROM room_types rt
           LEFT JOIN ${pubTable} rp ON rp.tenant_id = rt.tenant_id AND rp.room_type_id = rt.id
          WHERE rt.tenant_id = ?1
            AND (rt.location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id = rt.location_id AND l.tenant_id = rt.tenant_id))
            AND (rp.room_type_id IS NULL OR rp.status = 'published')
          ORDER BY rt.sort_order, rt.id`;
    const publishedRooms =
      (
        await env.DB.prepare(roomsQuery)
          .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
          .all<{
            id: string;
            mews_room_category_id: string;
            short_description: string | null;
            long_description: string | null;
          }>()
      ).results ?? [];
    if (publishedRooms.length === 0) return fail("d1_content_incomplete");

    const canonicalIds = new Set(publishedRooms.map((room) => room.id));
    const allowedMewsIds = new Set(publishedRooms.map((room) => room.mews_room_category_id));
    const descriptions: Record<
      string,
      { roomTypeId: string; shortDescription: string | null; longDescription: string | null }
    > = {};
    for (const room of publishedRooms) {
      const shortDescription = text(room.short_description) || null;
      const longDescription = text(room.long_description) || null;
      if (shortDescription || longDescription) {
        descriptions[room.mews_room_category_id] = {
          roomTypeId: room.mews_room_category_id,
          shortDescription,
          longDescription,
        };
      }
    }

    const reviewQuery = scope.locationId
      ? `SELECT r.id, r.room_type_id, r.review, r.review_source, r.review_url, r.review_date,
                r.reviewer_name_or_handle, rs.name AS source, rt.mews_room_category_id
           FROM room_type_reviews r
           JOIN room_types rt ON rt.id = r.room_type_id AND rt.tenant_id = r.tenant_id
           LEFT JOIN review_sources rs ON rs.tenant_id = r.tenant_id AND rs.id = r.review_source
          WHERE r.tenant_id = ?1 AND rt.location_id = ?2 AND r.status = 'published'
          ORDER BY r.updated_at DESC, r.created_at DESC, r.id`
      : `SELECT r.id, r.room_type_id, r.review, r.review_source, r.review_url, r.review_date,
                r.reviewer_name_or_handle, rs.name AS source, rt.mews_room_category_id
           FROM room_type_reviews r
           JOIN room_types rt ON rt.id = r.room_type_id AND rt.tenant_id = r.tenant_id
           LEFT JOIN review_sources rs ON rs.tenant_id = r.tenant_id AND rs.id = r.review_source
          WHERE r.tenant_id = ?1 AND r.status = 'published'
          ORDER BY r.updated_at DESC, r.created_at DESC, r.id`;
    const reviewRows =
      (
        await env.DB.prepare(reviewQuery)
          .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
          .all<Record<string, unknown>>()
      ).results ?? [];

    const reviews: Record<
      string,
      {
        roomTypeId: string;
        quote: string;
        reviewer: string | null;
        source: string | null;
        sourceUrl: string | null;
        reviewDate: string | null;
      }
    > = {};
    for (const row of reviewRows) {
      if (typeof row.room_type_id !== "string" || !canonicalIds.has(row.room_type_id)) continue;
      const roomTypeId = text(row.mews_room_category_id);
      const quote = text(row.review);
      if (!roomTypeId || !quote || reviews[roomTypeId]) continue;
      reviews[roomTypeId] = {
        roomTypeId,
        quote,
        reviewer: text(row.reviewer_name_or_handle) || null,
        source: text(row.source) || null,
        sourceUrl: safeUrl(row.review_url),
        reviewDate: text(row.review_date) || null,
      };
    }

    let amenities: Record<string, CmsRoomAmenity[]> = {};
    let galleries: Record<string, { roomTypeId: string; images: string[] }> = {};
    let hotspotsByRoom: CmsPhotoHotspotMapByRoom = {};
    try {
      [amenities, galleries, hotspotsByRoom] = await Promise.all([
        loadPublishedAmenities(env.DB, scope.tenantId),
        loadPublishedGalleries(env.DB, scope.tenantId),
        loadPublishedHotspots(env.DB, scope.tenantId),
      ]);
    } catch (error) {
      return fail(
        error instanceof Error && error.message === "d1_content_incomplete"
          ? "d1_content_incomplete"
          : "d1_read_failed",
      );
    }

    const filteredAmenities = Object.fromEntries(
      Object.entries(amenities).filter(([id]) => allowedMewsIds.has(id)),
    );
    const filteredGalleries = Object.fromEntries(
      Object.entries(galleries).filter(([id]) => allowedMewsIds.has(id)),
    );
    const mewsIdByRoomId = new Map(
      publishedRooms.map((room) => [room.id, room.mews_room_category_id] as const),
    );
    const filteredHotspotsByRoom: CmsPhotoHotspotMapByRoom = {};
    for (const [roomId, byPhoto] of Object.entries(hotspotsByRoom)) {
      const mewsId = mewsIdByRoomId.get(roomId);
      if (mewsId && allowedMewsIds.has(mewsId)) {
        filteredHotspotsByRoom[mewsId] = byPhoto;
      }
    }
    const hotspotSourceCount = Object.values(filteredHotspotsByRoom).reduce(
      (total, byPhoto) =>
        total + Object.values(byPhoto).reduce((count, items) => count + items.length, 0),
      0,
    );

    return new Response(
      JSON.stringify({
        reviews,
        descriptions,
        galleries: filteredGalleries,
        amenities: filteredAmenities,
        hotspots: {},
        hotspotsByRoom: filteredHotspotsByRoom,
        hotspotSourceCount,
        generatedAt: new Date().toISOString(),
        stale: false,
        amenitySource: "d1-published",
      }),
      {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
          "X-Content-Source": "d1",
        },
      },
    );
  } catch (error) {
    return scopeError(error);
  }
}
