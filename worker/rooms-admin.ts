// COW-152 Rooms Editor and Related Records Admin API Endpoints
//
// Manages:
// - Room Types & Details: name, descriptions, building, dimensions, bed counts, flags
// - Mews Room Identity: immutable mews_room_category_id and source metadata
// - Room Type Groups: room_type_groups, room_type_group_memberships
// - Buildings & Locations: property-scoped building assignments
// - Physical Rooms & Components: physical units and component rooms with acyclic hierarchy
// - Bed Configurations & Classes: room_classes, room_type_classes, bed_types, room_type_bed_configurations
// - Room Photos: media_placements with ordering and overrides
// - Amenities: room_type_amenities with display order and exclusion
// - Policies: policy_assignments (room_type level) with order and priority
// - Reviews: room_type_reviews with review_sources validation
// - Recommendation / Matching: room_match_profiles, party scores, interest scores, verified features
// - Publication: room_type_publications (draft, published, archived)

import { json, type Env } from "./mews/_lib.ts";
import {
  authorizeScopedRequest,
  isPropertyAuthorized,
  requestedProperty,
  verifyLocationAuthorized,
  type Principal,
} from "./auth.ts";
import { getDb } from "./d1.ts";
import { validatePolicyAssignment } from "../src/shared/policy-targeting.ts";

export interface RoomsAdminCtx {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

export type RoomsAdminAuthorize = (
  request: Request,
  env: Env,
  role: "viewer" | "admin",
) => Promise<Principal | Response>;

export function failClosedTenant(authorization: Principal | Response): string | Response {
  if (authorization instanceof Response) return authorization;
  const tenant = authorization.tenantId?.trim();
  if (!tenant) return json({ error: "tenant_scope_not_configured" }, 503, "no-store");
  return tenant;
}

export const MATCH_FEATURE_KEYS = [
  "indoorTub",
  "outdoorSoak",
  "privateDeck",
  "scenicView",
  "ownPlace",
  "simpleCozy",
  "heatedFloors",
  "fireplace",
  "fullKitchen",
  "separateLivingRoom",
] as const;

export type MatchFeatureKey = (typeof MATCH_FEATURE_KEYS)[number];

const PARTY_TYPES = ["partner", "friends", "family", "solo"] as const;
const DOG_POLICIES = ["allowed", "notAllowed", "unknown"] as const;
const AGE_POLICIES = ["adultsOnly21", "adult21Required", "none"] as const;
const PUBLICATION_STATUSES = ["draft", "published", "archived"] as const;

// ============================================================================
// 1. Lookups Endpoint
// ============================================================================

export async function getRoomLookups(
  ctx: RoomsAdminCtx,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let locationId = requestedProperty(ctx.request);
  if (locationId instanceof Response) return locationId;
  if (!locationId) {
    const url = new URL(ctx.request.url);
    const prop = url.searchParams.get("property");
    if (prop && prop !== "all") {
      locationId = prop;
    }
  }
  if (!(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(authorization, locationId, db);
    if (propertyDenial) return propertyDenial;
  }

  // Fetch properties (locations)
  const locRes = await db
    .prepare("SELECT id, name, slug, slug AS code FROM locations WHERE tenant_id = ?1 ORDER BY name")
    .bind(scope)
    .all();
  let properties = (locRes.results ?? []) as Array<{ id: string; name: string; slug: string; code: string }>;

  if (
    !(authorization instanceof Response) &&
    authorization.authorizedProperties !== "all" &&
    Array.isArray(authorization.authorizedProperties)
  ) {
    properties = properties.filter((loc) => authorization.authorizedProperties.includes(loc.id));
  }

  // Buildings (filtered by location if requested)
  const bldgRes = await db
    .prepare(
      `SELECT id, location_id, name, slug, slug AS code, sort_order FROM buildings WHERE tenant_id = ?1
       ${locationId && locationId !== "all" ? "AND location_id = ?2" : ""}
       ORDER BY sort_order, name`,
    )
    .bind(...(locationId && locationId !== "all" ? [scope, locationId] : [scope]))
    .all();
  let buildings = (bldgRes.results ?? []) as Array<{ id: string; location_id: string; name: string; slug: string; code: string; sort_order: number }>;
  if (
    !(authorization instanceof Response) &&
    authorization.authorizedProperties !== "all" &&
    Array.isArray(authorization.authorizedProperties)
  ) {
    buildings = buildings.filter((b) => authorization.authorizedProperties.includes(b.location_id));
  }

  // Room Classes
  const rcRes = await db
    .prepare("SELECT id, name, sort_order, id AS code FROM room_classes WHERE tenant_id = ?1 ORDER BY sort_order, name")
    .bind(scope)
    .all();
  const roomClasses = rcRes.results ?? [];

  // Bed Types
  const btRes = await db
    .prepare("SELECT id, name, description, sort_order, id AS code FROM bed_types WHERE tenant_id = ?1 ORDER BY sort_order, name")
    .bind(scope)
    .all();
  const bedTypes = btRes.results ?? [];

  // Room Type Groups
  const rtgRes = await db
    .prepare(
      `SELECT id, location_id, name, sort_order, id AS code, section_status, section_status AS description, distance_from_lodge_feet, core_proximity, privacy_level
       FROM room_type_groups WHERE tenant_id = ?1
       ${locationId && locationId !== "all" ? "AND location_id = ?2" : ""}
       ORDER BY sort_order, name`,
    )
    .bind(...(locationId && locationId !== "all" ? [scope, locationId] : [scope]))
    .all();
  let roomTypeGroups = (rtgRes.results ?? []) as Array<{ id: string; location_id: string; name: string; code: string; description: string | null; sort_order: number }>;
  if (
    !(authorization instanceof Response) &&
    authorization.authorizedProperties !== "all" &&
    Array.isArray(authorization.authorizedProperties)
  ) {
    roomTypeGroups = roomTypeGroups.filter((g) => authorization.authorizedProperties.includes(g.location_id));
  }

  // Review Sources
  const rsRes = await db
    .prepare("SELECT id, name, sort_order, id AS code FROM review_sources WHERE tenant_id = ?1 ORDER BY sort_order, name")
    .bind(scope)
    .all();
  const reviewSources = rsRes.results ?? [];

  // Match Interests
  const miRes = await db
    .prepare("SELECT id, name, sort_order, scoring_basis, id AS code FROM match_interests WHERE tenant_id = ?1 ORDER BY sort_order, name")
    .bind(scope)
    .all();
  const matchInterests = miRes.results ?? [];

  // Available Amenities (property-scoped if location requested)
  const amRes = await db
    .prepare(
      `SELECT a.id, a.name, a.image_name, a.image_path, a.icon_id, a.is_global, a.active, a.auto_include_in_rooms,
              a.category_id,
              COALESCE(c.name, a.category_id, 'General') AS category
       FROM amenities_features a
       LEFT JOIN amenity_feature_categories c ON c.tenant_id = a.tenant_id AND c.id = a.category_id
       WHERE a.tenant_id = ?1 AND a.active = 1
       ${
         locationId && locationId !== "all"
           ? `AND (a.is_global = 1 OR EXISTS (
                SELECT 1 FROM amenity_feature_locations f
                WHERE f.tenant_id = a.tenant_id AND f.amenity_feature_id = a.id AND f.location_id = ?2 AND f.enabled = 1
              ))`
           : ""
       }
       ORDER BY a.sort_order, a.name`,
    )
    .bind(...(locationId && locationId !== "all" ? [scope, locationId] : [scope]))
    .all();
  const amenities = amRes.results ?? [];

  // Available Policies
  const polRes = await db
    .prepare(
      `SELECT id, name, type_id, type_id AS policy_type, short_description, short_description AS description, short_description AS summary_text FROM policies WHERE tenant_id = ?1 AND type_id = 'room_type' ORDER BY sort_order, name`,
    )
    .bind(scope)
    .all();
  const policies = polRes.results ?? [];

  // Physical Rooms (property units for space components)
  const physRoomsRes = await db
    .prepare(
      `SELECT r.id, r.location_id, r.room_type_id, r.name, r.inventory_kind, rt.name AS room_type_name
       FROM rooms r
       LEFT JOIN room_types rt ON rt.tenant_id = r.tenant_id AND rt.id = r.room_type_id
       WHERE r.tenant_id = ?1
       ${locationId && locationId !== "all" ? "AND r.location_id = ?2" : ""}
       ORDER BY r.name`,
    )
    .bind(...(locationId && locationId !== "all" ? [scope, locationId] : [scope]))
    .all();
  const physicalRooms = physRoomsRes.results ?? [];

  return json(
    {
      properties,
      buildings,
      roomClasses,
      bedTypes,
      roomTypeGroups,
      reviewSources,
      matchInterests,
      amenities,
      policies,
      physicalRooms,
    },
    200,
    "no-store",
  );
}

// ============================================================================
// 2. Room Types List Endpoint
// ============================================================================

export async function listAdminRooms(
  ctx: RoomsAdminCtx,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  let locationId = requestedProperty(ctx.request);
  if (locationId instanceof Response) return locationId;
  if (!locationId) {
    const url = new URL(ctx.request.url);
    const prop = url.searchParams.get("property");
    if (prop && prop !== "all") {
      locationId = prop;
    }
  }
  if (!(authorization instanceof Response)) {
    const propertyDenial = await verifyLocationAuthorized(authorization, locationId, db);
    if (propertyDenial) return propertyDenial;
  }

  const query = `
    SELECT
      rt.id,
      rt.tenant_id,
      rt.location_id,
      rt.mews_room_category_id,
      rt.name,
      rt.full_name,
      rt.short_name,
      rt.name_split_2,
      rt.slug,
      rt.sort_order,
      rt.short_description,
      rt.long_description,
      rt.benefit_statement,
      rt.building_id,
      b.name AS raw_building_name,
      rt.square_feet,
      rt.number_of_bedrooms,
      rt.number_of_beds,
      rt.is_suite,
      rt.is_room,
      rt.number_of_units,
      rt.component_room,
      rt.active,
      rt.created_at,
      l.name AS location_name,
      rtgm.group_id,
      rtg.name AS group_name,
      rtc.room_class_id,
      rc.name AS room_class_name,
      rtbc.bed_type_id,
      bt.name AS bed_type_name,
      COALESCE(rtp.status, 'draft') AS publication_status,
      rtp.state_source AS publication_state_source,
      rtp.updated_at AS publication_updated_at,
      (SELECT COUNT(*) FROM rooms r WHERE r.tenant_id = rt.tenant_id AND r.room_type_id = rt.id) AS total_units_count,
      (SELECT COUNT(*) FROM rooms r WHERE r.tenant_id = rt.tenant_id AND r.room_type_id = rt.id AND r.inventory_kind = 'physical-room') AS physical_units_count,
      (SELECT COUNT(*) FROM rooms r WHERE r.tenant_id = rt.tenant_id AND r.room_type_id = rt.id AND r.inventory_kind = 'component-room') AS component_units_count,
      (SELECT COUNT(*) FROM media_placements p WHERE p.tenant_id = rt.tenant_id AND p.target_table = 'room_types' AND p.target_id = rt.id) AS photo_count,
      (SELECT COUNT(*) FROM room_type_amenities ra WHERE ra.room_type_id = rt.id AND ra.excluded = 0) AS amenity_count,
      (SELECT COUNT(*) FROM room_type_reviews rtr WHERE rtr.tenant_id = rt.tenant_id AND rtr.room_type_id = rt.id) AS review_count
    FROM room_types rt
    LEFT JOIN locations l ON l.tenant_id = rt.tenant_id AND l.id = rt.location_id
    LEFT JOIN buildings b ON b.tenant_id = rt.tenant_id AND b.id = rt.building_id
    LEFT JOIN room_type_group_memberships rtgm ON rtgm.tenant_id = rt.tenant_id AND rtgm.room_type_id = rt.id
    LEFT JOIN room_type_groups rtg ON rtg.tenant_id = rtgm.tenant_id AND rtg.location_id = rtgm.location_id AND rtg.id = rtgm.group_id
    LEFT JOIN room_type_classes rtc ON rtc.tenant_id = rt.tenant_id AND rtc.room_type_id = rt.id
    LEFT JOIN room_classes rc ON rc.tenant_id = rtc.tenant_id AND rc.id = rtc.room_class_id
    LEFT JOIN room_type_bed_configurations rtbc ON rtbc.tenant_id = rt.tenant_id AND rtbc.room_type_id = rt.id
    LEFT JOIN bed_types bt ON bt.tenant_id = rtbc.tenant_id AND bt.id = rtbc.bed_type_id
    LEFT JOIN room_type_publications rtp ON rtp.tenant_id = rt.tenant_id AND rtp.room_type_id = rt.id
    WHERE rt.tenant_id = ?1
      ${locationId && locationId !== "all" ? "AND rt.location_id = ?2" : ""}
    ORDER BY rt.sort_order, rt.name
  `;

  const rows = await db
    .prepare(query)
    .bind(...(locationId && locationId !== "all" ? [scope, locationId] : [scope]))
    .all();

  let items = (rows.results ?? []) as any[];

  // Filter properties if restricted
  if (
    !(authorization instanceof Response) &&
    authorization.authorizedProperties !== "all" &&
    Array.isArray(authorization.authorizedProperties)
  ) {
    items = items.filter((item) => item.location_id && authorization.authorizedProperties.includes(item.location_id));
  }

  // D07 reference resolution formatting
  const sanitizedItems = items.map((item) => {
    const buildingName = item.raw_building_name || "Name unavailable";
    const roomClassName = item.room_class_name || "Name unavailable";
    const bedTypeName = item.bed_type_name || "Name unavailable";
    const groupName = item.group_name || "Name unavailable";

    return {
      ...item,
      locationId: item.location_id,
      building_name: buildingName,
      building_unavailable: !item.raw_building_name,
      room_class_name: roomClassName,
      bed_type_name: bedTypeName,
      group_name: groupName,
      publication_state: item.publication_status,
      unit_count: item.total_units_count ?? item.physical_units_count,
      physical_unit_count: item.physical_units_count,
      photo_count: item.photo_count,
      amenity_count: item.amenity_count,
      review_count: item.review_count,
      active: item.active === 1,
      is_suite: item.is_suite === 1,
      is_room: item.is_room === 1,
      component_room: item.component_room === 1,
    };
  });

  return json({ items: sanitizedItems }, 200, "no-store");
}

// ============================================================================
// 3. Room Type Detail Endpoint (Full 6 Tabs Data)
// ============================================================================

export async function getAdminRoomDetail(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "viewer");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT * FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as any;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  // Property authorization check
  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  // 1. Building details
  let buildingName: string | null = null;
  let buildingUnavailable = false;
  if (room.building_id) {
    const bRow = (await db
      .prepare("SELECT name FROM buildings WHERE tenant_id = ?1 AND id = ?2")
      .bind(scope, room.building_id)
      .first()) as { name?: string } | null;
    if (bRow?.name) {
      buildingName = bRow.name;
    } else {
      buildingName = "Name unavailable";
      buildingUnavailable = true;
    }
  }

  // 2. Source metadata (immutable Mews/Webflow metadata)
  const metaRes = await db
    .prepare("SELECT * FROM room_type_source_metadata WHERE tenant_id = ?1 AND room_type_id = ?2")
    .bind(scope, roomId)
    .all();
  const sourceMetadata = metaRes.results ?? [];

  // 3. Room Type Group membership
  const groupRow = (await db
    .prepare(
      `SELECT rtgm.*, rtg.name AS group_name, rtg.name AS name, rtg.sort_order AS group_sort_order, rtg.section_status, rtg.distance_from_lodge_feet, rtg.core_proximity, rtg.privacy_level
       FROM room_type_group_memberships rtgm
       LEFT JOIN room_type_groups rtg ON rtg.tenant_id = rtgm.tenant_id AND rtg.location_id = rtgm.location_id AND rtg.id = rtgm.group_id
       WHERE rtgm.tenant_id = ?1 AND rtgm.room_type_id = ?2`,
    )
    .bind(scope, roomId)
    .first()) as any;

  // 4. Room Class
  const classRow = (await db
    .prepare(
      `SELECT rtc.*, rc.name AS room_class_name, rc.name AS name
       FROM room_type_classes rtc
       LEFT JOIN room_classes rc ON rc.tenant_id = rtc.tenant_id AND rc.id = rtc.room_class_id
       WHERE rtc.tenant_id = ?1 AND rtc.room_type_id = ?2`,
    )
    .bind(scope, roomId)
    .first()) as any;

  // 5. Bed configuration & beds
  const bedConfigRow = (await db
    .prepare(
      `SELECT rtbc.*, bt.name AS bed_type_name
       FROM room_type_bed_configurations rtbc
       LEFT JOIN bed_types bt ON bt.tenant_id = rtbc.tenant_id AND bt.id = rtbc.bed_type_id
       WHERE rtbc.tenant_id = ?1 AND rtbc.room_type_id = ?2`,
    )
    .bind(scope, roomId)
    .first()) as any;

  const bedsRes = await db
    .prepare(
      `SELECT rtb.*, bt.name AS bed_type_name
       FROM room_type_beds rtb
       LEFT JOIN bed_types bt ON bt.tenant_id = rtb.tenant_id AND bt.id = rtb.bed_type_id
       WHERE rtb.tenant_id = ?1 AND rtb.room_type_id = ?2
       ORDER BY rtb.sort_order, rtb.bed_type_id`,
    )
    .bind(scope, roomId)
    .all();
  const beds = bedsRes.results ?? [];

  // 6. Physical rooms & components
  const physRes = await db
    .prepare("SELECT * FROM rooms WHERE tenant_id = ?1 AND room_type_id = ?2 ORDER BY name")
    .bind(scope, roomId)
    .all();
  const physicalRooms = physRes.results ?? [];

  const allPropertyRoomsRes = await db
    .prepare(
      `SELECT r.id, r.name, r.inventory_kind, r.room_type_id, rt.name AS room_type_name
       FROM rooms r
       LEFT JOIN room_types rt ON rt.tenant_id = r.tenant_id AND rt.id = r.room_type_id
       WHERE r.tenant_id = ?1 AND r.location_id = ?2
       ORDER BY r.name`,
    )
    .bind(scope, room.location_id)
    .all();
  const propertyRooms = (allPropertyRoomsRes.results ?? []) as Array<any>;

  const compRes = await db
    .prepare(
      `SELECT rc.*, p.name AS room_name, c.name AS component_room_name
       FROM room_components rc
       JOIN rooms p ON p.tenant_id = rc.tenant_id AND p.location_id = rc.location_id AND p.id = rc.room_id
       JOIN rooms c ON c.tenant_id = rc.tenant_id AND c.location_id = rc.location_id AND c.id = rc.component_room_id
       WHERE rc.tenant_id = ?1 AND p.room_type_id = ?2`,
    )
    .bind(scope, roomId)
    .all();
  const roomComponents = compRes.results ?? [];

  // 7. Photos / Media Placements
  const metaRow = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = 'media_assets_metadata'",
    )
    .first();
  const metaTable = metaRow ? "media_assets_metadata" : "media_asset_metadata";

  const photosRes = await db
    .prepare(
      `SELECT
         p.id,
         p.media_asset_id,
         p.display_order,
         p.placement_type,
         COALESCE(p.alt_text_override, a.alt_text) AS alt_text,
         COALESCE(p.caption_override, md.caption) AS caption,
         COALESCE(p.description_override, md.description) AS description,
         COALESCE(pf.excluded, 0) AS excluded,
         COALESCE(v.squarespace_url, a.squarespace_url) AS squarespace_url,
         vf.cloudinary_public_id,
         vf.cloudinary_version,
         COALESCE(a.original_filename, a.id) AS filename
       FROM media_placements p
       JOIN media_assets a ON a.tenant_id = p.tenant_id AND a.id = p.media_asset_id
       LEFT JOIN media_placement_flags pf ON pf.tenant_id = p.tenant_id AND pf.placement_id = p.id
       LEFT JOIN ${metaTable} md ON md.tenant_id = a.tenant_id AND md.media_asset_id = a.id
       LEFT JOIN media_versions v ON v.id = md.current_version_id
       LEFT JOIN media_version_files vf ON vf.tenant_id = a.tenant_id AND vf.version_id = v.id
       WHERE p.tenant_id = ?1 AND p.target_table = 'room_types' AND p.target_id = ?2
         AND p.placement_type IN ('room_gallery', 'gallery')
       ORDER BY p.display_order, p.id`,
    )
    .bind(scope, roomId)
    .all();
  const photos = photosRes.results ?? [];

  // 8. Amenities
  const amenRes = await db
    .prepare(
      `SELECT
         ra.room_type_id,
         ra.amenity_id,
         ra.display_order,
         ra.excluded,
         af.name,
         af.image_name,
         af.image_path,
         af.icon_id,
         af.auto_include_in_rooms,
         af.category_id,
         COALESCE(c.name, af.category_id, 'General') AS category
       FROM room_type_amenities ra
       JOIN amenities_features af ON af.tenant_id = ?1 AND af.id = ra.amenity_id
       LEFT JOIN amenity_feature_categories c ON c.tenant_id = af.tenant_id AND c.id = af.category_id
       WHERE ra.room_type_id = ?2
       ORDER BY ra.display_order, af.name`,
    )
    .bind(scope, roomId)
    .all();
  const amenities = amenRes.results ?? [];

  // 9. Policies (M4 assignment table; definitions stay in policies)
  const polRes = await db
    .prepare(
      `SELECT
         rp.room_type_id,
         rp.policy_id,
         rp.display_order,
         rp.enabled,
         rp.member_only,
         rp.override_priority,
         rp.booking_start_date,
         rp.booking_start_time,
         rp.booking_end_date,
         rp.booking_end_time,
         rp.stay_start_date,
         rp.stay_start_time,
         rp.stay_end_date,
         rp.stay_end_time,
         p.name,
         p.short_description AS summary_text,
         p.short_description,
         p.type_id
       FROM policy_assignments rp
       JOIN policies p ON p.tenant_id = rp.tenant_id AND p.id = rp.policy_id
       WHERE rp.tenant_id = ?1 AND rp.room_type_id = ?2 AND rp.policy_type_id = 'room_type'
       ORDER BY rp.display_order, p.name`,
    )
    .bind(scope, roomId)
    .all();
  const policies = polRes.results ?? [];

  // 10. Reviews
  const revRes = await db
    .prepare(
      `SELECT
         r.*,
         rs.name AS review_source_name
       FROM room_type_reviews r
       LEFT JOIN review_sources rs ON rs.tenant_id = r.tenant_id AND rs.id = r.review_source
       WHERE r.tenant_id = ?1 AND r.room_type_id = ?2
       ORDER BY r.created_at DESC`,
    )
    .bind(scope, roomId)
    .all();
  const reviews = revRes.results ?? [];

  // 11. Matching Profile & Scores
  const profileRow = (await db
    .prepare("SELECT * FROM room_match_profiles WHERE tenant_id = ?1 AND room_type_id = ?2")
    .bind(scope, roomId)
    .first()) as any;

  const partyRes = await db
    .prepare("SELECT party_type, score FROM room_match_party_scores WHERE tenant_id = ?1 AND room_type_id = ?2")
    .bind(scope, roomId)
    .all();
  const partyScores = partyRes.results ?? [];

  const interestRes = await db
    .prepare(
      `SELECT
         rmis.*,
         mi.name AS interest_name,
         mi.scoring_basis
       FROM room_match_interest_scores rmis
       JOIN match_interests mi ON mi.tenant_id = rmis.tenant_id AND mi.id = rmis.interest_id
       WHERE rmis.tenant_id = ?1 AND rmis.room_type_id = ?2
       ORDER BY mi.sort_order, mi.name`,
    )
    .bind(scope, roomId)
    .all();
  const interestScores = ((interestRes.results ?? []) as any[]).map((is) => ({
    ...is,
    interestId: is.interest_id,
    interest_id: is.interest_id,
    name: is.interest_name,
    interest_name: is.interest_name,
    reason: is.match_reason,
    match_reason: is.match_reason,
    score: is.score,
    priority: is.priority,
    scoring_basis: is.scoring_basis,
  }));

  const featRes = await db
    .prepare("SELECT feature_key, verified FROM room_match_features WHERE tenant_id = ?1 AND room_type_id = ?2")
    .bind(scope, roomId)
    .all();
  const features = featRes.results ?? [];

  // 12. Publication status
  const pubRow = (await db
    .prepare("SELECT * FROM room_type_publications WHERE tenant_id = ?1 AND room_type_id = ?2")
    .bind(scope, roomId)
    .first()) as any;

  // Map items with friendly properties
  const mappedPhotos = (photos as any[]).map((p) => {
    const sourceUrl =
      p.squarespace_url ||
      (p.cloudinary_public_id ? `https://res.cloudinary.com/urban-cowboy/image/upload/${p.cloudinary_public_id}` : null) ||
      null;
    return {
      ...p,
      placementId: p.id,
      mediaAssetId: p.media_asset_id,
      displayOrder: p.display_order,
      altText: p.alt_text ?? "",
      caption: p.caption ?? "",
      description: p.description ?? "",
      sourceUrl,
      excluded: p.excluded ?? 0,
    };
  });

  const mappedAmenities = (amenities as any[]).map((a) => ({
    ...a,
    id: a.amenity_id,
    amenityId: a.amenity_id,
    displayOrder: a.display_order,
    category: a.category || "General",
    categoryId: a.category_id ?? null,
  }));

  const mappedPolicies = (policies as any[]).map((p) => ({
    ...p,
    id: p.policy_id,
    policyId: p.policy_id,
    displayOrder: p.display_order,
  }));

  const mappedReviews = (reviews as any[]).map((r) => ({
    ...r,
    reviewerName: r.reviewer_name_or_handle,
    reviewSourceId: r.review_source,
    reviewSourceName: r.review_source_name,
    quote: r.review,
    reviewDate: r.review_date,
  }));

  const mappedPhysicalRooms = (physicalRooms as any[]).map((r) => ({
    ...r,
    unit_number: r.name,
  }));

  const mappedComponents = (roomComponents as any[]).map((c) => ({
    room_id: c.room_id,
    component_room_id: c.component_room_id,
    room_name: c.room_name,
    component_room_name: c.component_room_name,
    parent_room_id: c.room_id,
  }));

  const partyScoresMap: Record<string, number> = {};
  for (const ps of partyScores as any[]) {
    partyScoresMap[ps.party_type] = ps.score;
  }

  const featuresMap: Record<string, boolean> = {};
  for (const f of features as any[]) {
    featuresMap[f.feature_key] = f.verified === 1;
  }

  const profileData = profileRow
    ? {
        ...profileRow,
        tagline: profileRow.card_tagline,
        description: profileRow.card_description,
        dogPolicy: profileRow.dog_policy,
        agePolicy: profileRow.age_policy,
      }
    : null;

  return json(
    {
      room: {
        ...room,
        room_class_id: classRow?.room_class_id ?? null,
        room_class_name: classRow?.room_class_name ?? "Name unavailable",
        bed_type_id: bedConfigRow?.bed_type_id ?? null,
        bed_type_name: bedConfigRow?.bed_type_name ?? "Name unavailable",
        group_id: groupRow?.group_id ?? null,
        group_name: groupRow?.group_name ?? "Name unavailable",
        building_name: buildingName,
        building_unavailable: buildingUnavailable,
        active: room.active === 1,
        is_suite: room.is_suite === 1,
        is_room: room.is_room === 1,
        component_room: room.component_room === 1,
      },
      sourceMetadata: {
        mews_room_category_id: room.mews_room_category_id,
        items: sourceMetadata,
        source_last_synced_utc: (sourceMetadata[0] as any)?.source_last_updated ?? null,
        ...((sourceMetadata[0] as any) ?? {}),
      },
      groupMembership: groupRow ?? null,
      group: groupRow ?? null,
      roomClass: classRow ?? null,
      bedConfiguration: bedConfigRow ?? null,
      beds,
      physicalRooms: mappedPhysicalRooms,
      propertyRooms: propertyRooms.map((r) => ({
        id: r.id,
        name: r.name,
        inventory_kind: r.inventory_kind,
        room_type_id: r.room_type_id,
        room_type_name: r.room_type_name,
      })),
      components: mappedComponents,
      roomComponents: mappedComponents,
      photos: mappedPhotos,
      amenities: mappedAmenities,
      policies: mappedPolicies,
      reviews: mappedReviews,
      matching: {
        profile: profileData,
        partyScores: partyScoresMap,
        partyScoresList: partyScores,
        interestScores,
        features: featuresMap,
        featuresList: features,
      },
      publication: pubRow
        ? {
            ...pubRow,
            state: pubRow.status,
            publishedAt: pubRow.updated_at,
          }
        : {
            status: "draft",
            state: "draft",
            state_source: "editor",
            updated_at: null,
            publishedAt: null,
          },
    },
    200,
    "no-store",
  );
}

// ============================================================================
// 4. Update Details Endpoint
// ============================================================================

export async function updateAdminRoomDetails(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const existing = (await db
    .prepare("SELECT * FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as any;

  if (!existing) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, existing.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  // Immutable Mews Identity Check
  if (
    body.mews_room_category_id !== undefined &&
    body.mews_room_category_id !== null &&
    body.mews_room_category_id !== existing.mews_room_category_id
  ) {
    return json(
      {
        code: "mews_room_category_id_immutable",
        error: "mews_room_category_id_immutable",
        message: "Mews room category identity is immutable and source-managed.",
      },
      400,
    );
  }

  // 1. Upfront Name Validation
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) return json({ error: "name_required", message: "Room type name cannot be empty." }, 400);

  // 2. Property and building validation
  const targetLocationId =
    body.location_id !== undefined
      ? (body.location_id ? String(body.location_id).trim() : null)
      : existing.location_id;

  if (!targetLocationId) {
    return json({ error: "location_required", message: "A room type must belong to a property." }, 400);
  }

  const locationChanged = targetLocationId !== existing.location_id;

  if (body.location_id !== undefined) {
    const locationRow = await db
      .prepare("SELECT id FROM locations WHERE tenant_id = ?1 AND id = ?2")
      .bind(scope, targetLocationId)
      .first();
    if (!locationRow) {
      return json({ error: "invalid_location_id", message: "Property does not exist in tenant." }, 400);
    }
    if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, targetLocationId)) {
      return json({ error: "forbidden" }, 403, "no-store");
    }
  }

  if (body.building_id !== undefined) {
    if (body.building_id !== null && body.building_id !== "") {
      const bRow = await db
        .prepare(
          `SELECT id FROM buildings WHERE tenant_id = ?1 AND id = ?2 AND location_id = ?3`,
        )
        .bind(scope, body.building_id, targetLocationId)
        .first();
      if (!bRow) {
        return json(
          {
            code: "invalid_building",
            error: "invalid_building",
            message: "Building does not exist or does not belong to the authorized property.",
          },
          400,
        );
      }
    }
  }

  // 3. Upfront Room Class Validation
  if (body.room_class_id !== undefined) {
    if (body.room_class_id !== null && body.room_class_id !== "") {
      const rcRow = await db
        .prepare("SELECT id FROM room_classes WHERE tenant_id = ?1 AND id = ?2")
        .bind(scope, body.room_class_id)
        .first();
      if (!rcRow) {
        return json({ error: "invalid_room_class_id", message: "Room class does not exist in tenant." }, 400);
      }
    }
  }

  // 4. Upfront Bed Type Validation
  if (body.bed_type_id !== undefined) {
    if (body.bed_type_id !== null && body.bed_type_id !== "") {
      const btRow = await db
        .prepare("SELECT id FROM bed_types WHERE tenant_id = ?1 AND id = ?2")
        .bind(scope, body.bed_type_id)
        .first();
      if (!btRow) {
        return json({ error: "invalid_bed_type_id", message: "Bed type does not exist in tenant." }, 400);
      }
    }
  }

  // 5. Upfront Room Type Group Validation
  if (body.group_id !== undefined) {
    if (body.group_id !== null && body.group_id !== "") {
      const groupRow = (await db
        .prepare(
          `SELECT id, location_id FROM room_type_groups WHERE tenant_id = ?1 AND id = ?2
           AND location_id = ?3`,
        )
        .bind(scope, body.group_id, targetLocationId)
        .first()) as { id: string; location_id: string } | null;

      if (!groupRow) {
        return json(
          {
            error: "invalid_group_id",
            message: "Room type group does not exist in tenant property scope.",
          },
          400,
        );
      }
    }
  }

  if (locationChanged && existing.location_id) {
    const componentLink = await db
      .prepare(
        `SELECT 1
         FROM room_components c
         JOIN rooms r
           ON r.tenant_id = c.tenant_id
          AND r.location_id = c.location_id
          AND (r.id = c.room_id OR r.id = c.component_room_id)
         WHERE c.tenant_id = ?1
           AND c.location_id = ?2
           AND r.room_type_id = ?3
         LIMIT 1`,
      )
      .bind(scope, existing.location_id, roomId)
      .first();

    if (componentLink) {
      return json(
        {
          error: "room_has_location_bound_components",
          message: "Remove room component relationships before moving this room type to another property.",
        },
        409,
      );
    }
  }

  // All validations succeeded. Build batch statements for atomic execution.
  const statements: any[] = [];
  if (locationChanged) {
    statements.push(db.prepare("PRAGMA defer_foreign_keys = ON"));
  }

  if (body.room_class_id !== undefined) {
    if (body.room_class_id !== null && body.room_class_id !== "") {
      statements.push(
        db
          .prepare(
            `INSERT INTO room_type_classes(tenant_id, room_type_id, room_class_id)
             VALUES(?1, ?2, ?3)
             ON CONFLICT(tenant_id, room_type_id) DO UPDATE SET room_class_id = ?3`,
          )
          .bind(scope, roomId, body.room_class_id),
      );
    } else {
      statements.push(
        db
          .prepare("DELETE FROM room_type_classes WHERE tenant_id = ?1 AND room_type_id = ?2")
          .bind(scope, roomId),
      );
    }
  }

  if (body.bed_type_id !== undefined) {
    if (body.bed_type_id !== null && body.bed_type_id !== "") {
      statements.push(
        db
          .prepare(
            `INSERT INTO room_type_bed_configurations(tenant_id, room_type_id, bed_type_id)
             VALUES(?1, ?2, ?3)
             ON CONFLICT(tenant_id, room_type_id) DO UPDATE SET bed_type_id = ?3`,
          )
          .bind(scope, roomId, body.bed_type_id),
      );
    } else {
      statements.push(
        db
          .prepare("DELETE FROM room_type_bed_configurations WHERE tenant_id = ?1 AND room_type_id = ?2")
          .bind(scope, roomId),
      );
    }
  }

  if (body.group_id !== undefined) {
    if (body.group_id !== null && body.group_id !== "") {
      statements.push(
        db
          .prepare(
            `INSERT INTO room_type_group_memberships(tenant_id, location_id, room_type_id, group_id)
             VALUES(?1, ?2, ?3, ?4)
             ON CONFLICT(tenant_id, location_id, room_type_id) DO UPDATE SET group_id = ?4`,
          )
          .bind(scope, targetLocationId, roomId, body.group_id),
      );
    } else {
      statements.push(
        db
          .prepare(
            "DELETE FROM room_type_group_memberships WHERE tenant_id = ?1 AND room_type_id = ?2",
          )
          .bind(scope, roomId),
      );
    }
  }

  const fullName = body.full_name !== undefined ? (body.full_name ? String(body.full_name).trim() : null) : existing.full_name;
  const shortName = body.short_name !== undefined ? (body.short_name ? String(body.short_name).trim() : null) : existing.short_name;
  const nameSplit2 = body.name_split_2 !== undefined ? (body.name_split_2 ? String(body.name_split_2).trim() : null) : existing.name_split_2;
  const slug = body.slug !== undefined ? (body.slug ? String(body.slug).trim() : null) : existing.slug;
  const shortDesc = body.short_description !== undefined ? (body.short_description ? String(body.short_description).trim() : null) : existing.short_description;
  const longDesc = body.long_description !== undefined ? (body.long_description ? String(body.long_description).trim() : null) : existing.long_description;
  const benefitStmt = body.benefit_statement !== undefined ? (body.benefit_statement ? String(body.benefit_statement).trim() : null) : existing.benefit_statement;
  const buildingId = body.building_id !== undefined ? (body.building_id ? String(body.building_id).trim() : null) : existing.building_id;
  const locationId = targetLocationId;
  const sqft = body.square_feet !== undefined ? (body.square_feet ? String(body.square_feet).trim() : null) : existing.square_feet;
  const numBedrooms = body.number_of_bedrooms !== undefined ? (body.number_of_bedrooms != null ? Number(body.number_of_bedrooms) : null) : existing.number_of_bedrooms;
  const numBeds = body.number_of_beds !== undefined ? (body.number_of_beds != null ? Number(body.number_of_beds) : null) : existing.number_of_beds;
  const isSuite = body.is_suite !== undefined ? (body.is_suite ? 1 : 0) : existing.is_suite;
  const isRoom = body.is_room !== undefined ? (body.is_room ? 1 : 0) : existing.is_room;
  const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active;
  const compRoom = body.component_room !== undefined ? (body.component_room ? 1 : 0) : existing.component_room;
  const sortOrder = body.sort_order !== undefined ? Number(body.sort_order) : existing.sort_order;

  statements.push(
    db
      .prepare(
        `UPDATE room_types SET
           name = ?1,
           full_name = ?2,
           short_name = ?3,
           name_split_2 = ?4,
           slug = ?5,
           short_description = ?6,
           long_description = ?7,
           benefit_statement = ?8,
           location_id = ?9,
           building_id = ?10,
           square_feet = ?11,
           number_of_bedrooms = ?12,
           number_of_beds = ?13,
           is_suite = ?14,
           is_room = ?15,
           active = ?16,
           component_room = ?17,
           sort_order = ?18
         WHERE tenant_id = ?19 AND id = ?20`,
      )
      .bind(
        name,
        fullName,
        shortName,
        nameSplit2,
        slug,
        shortDesc,
        longDesc,
        benefitStmt,
        locationId,
        buildingId,
        sqft,
        numBedrooms,
        numBeds,
        isSuite,
        isRoom,
        active,
        compRoom,
        sortOrder,
        scope,
        roomId,
      ),
  );

  if (locationChanged && existing.location_id) {
    statements.push(
      db
        .prepare(
          `UPDATE rooms
           SET location_id = ?1
           WHERE tenant_id = ?2
             AND location_id = ?3
             AND room_type_id = ?4`,
        )
        .bind(targetLocationId, scope, existing.location_id, roomId),
    );
  }

  await db.batch(statements);

  return json({ success: true, id: roomId }, 200);
}

export async function relinkAdminRoomMewsCategory(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT id, location_id, mews_room_category_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { id: string; location_id?: string | null; mews_room_category_id?: string | null } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");
  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const mewsRoomCategoryId = String(body?.mewsRoomCategoryId ?? "").trim();
  if (!mewsRoomCategoryId) {
    return json({ error: "mews_room_category_required", message: "Select an imported Mews room category." }, 400);
  }

  const imported = await db
    .prepare(
      `SELECT reference_id, location_id
       FROM mews_reference_sync
       WHERE tenant_id = ?1
         AND reference_type = 'room_category'
         AND reference_id = ?2
         AND (location_id = ?3 OR location_id IS NULL)
       LIMIT 1`,
    )
    .bind(scope, mewsRoomCategoryId, room.location_id ?? null)
    .first();

  if (!imported) {
    return json(
      {
        error: "mews_room_category_not_imported",
        message: "That Mews room category is not present in the imported reference catalog for this property.",
      },
      400,
    );
  }

  const conflict = await db
    .prepare(
      "SELECT id, name FROM room_types WHERE tenant_id = ?1 AND mews_room_category_id = ?2 AND id <> ?3 LIMIT 1",
    )
    .bind(scope, mewsRoomCategoryId, roomId)
    .first();

  if (conflict) {
    return json(
      {
        error: "mews_room_category_already_linked",
        message: "That Mews room category is already linked to another room type.",
      },
      409,
    );
  }

  await db
    .prepare(
      "UPDATE room_types SET mews_room_category_id = ?1 WHERE tenant_id = ?2 AND id = ?3",
    )
    .bind(mewsRoomCategoryId, scope, roomId)
    .run();

  return json({ success: true, id: roomId, mewsRoomCategoryId }, 200);
}

// ============================================================================
// 5. Amenities Management
// ============================================================================

export async function updateAdminRoomAmenities(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const rawItems = body && typeof body === "object"
    ? Array.isArray(body.amenities)
      ? body.amenities
      : Array.isArray(body.items)
        ? body.items
        : null
    : null;
  // A replacement must name its collection explicitly. Treating missing or
  // malformed input as [] would silently wipe every assignment.
  if (!rawItems || rawItems.some((item: any) => !item || typeof item !== "object")) {
    return json({ error: "invalid_input", message: "Provide amenities or items as an array of objects." }, 400);
  }

  const items = rawItems.map((item: any) => ({
    amenity_id: item.amenity_id || item.amenityId,
    display_order: item.display_order ?? item.displayOrder,
    excluded: item.excluded,
  }));

  if (items.some((item: any) => !item.amenity_id)) {
    return json({ error: "invalid_input", message: "Every amenity item needs amenityId or amenity_id." }, 400);
  }

  // Disallow duplicate amenities in replacement set
  const seenAmenityIds = new Set<string>();
  for (const item of items) {
    if (seenAmenityIds.has(item.amenity_id)) {
      return json({ error: "duplicate_amenity", message: `Duplicate amenity ${item.amenity_id} in list.` }, 400);
    }
    seenAmenityIds.add(item.amenity_id);
  }

  // Validate each amenity exists in tenant's amenities_features
  for (const item of items) {
    const exists = await db
      .prepare("SELECT id FROM amenities_features WHERE tenant_id = ?1 AND id = ?2")
      .bind(scope, item.amenity_id)
      .first();
    if (!exists) {
      return json(
        {
          error: "invalid_amenity_id",
          message: `Amenity ${item.amenity_id} does not exist in tenant catalog.`,
        },
        400,
      );
    }
  }

  // Atomically replace room amenities
  const statements: any[] = [
    db.prepare("DELETE FROM room_type_amenities WHERE room_type_id = ?1").bind(roomId),
  ];

  let order = 0;
  for (const item of items) {
    if (!item.amenity_id) continue;
    const displayOrder = item.display_order !== undefined ? Number(item.display_order) : order;
    const excluded = item.excluded ? 1 : 0;
    statements.push(
      db
        .prepare(
          `INSERT INTO room_type_amenities(room_type_id, amenity_id, display_order, excluded)
           VALUES(?1, ?2, ?3, ?4)`,
        )
        .bind(roomId, item.amenity_id, displayOrder, excluded),
    );
    order++;
  }

  await db.batch(statements);

  return json({ success: true, count: items.length }, 200);
}

// ============================================================================
// 6. Policies Management
// ============================================================================

export async function updateAdminRoomPolicies(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const rawItems = body && typeof body === "object"
    ? Array.isArray(body.policies)
      ? body.policies
      : Array.isArray(body.items)
        ? body.items
        : null
    : null;
  // A replacement must name its collection explicitly. Treating missing or
  // malformed input as [] would silently wipe every policy assignment.
  if (!rawItems || rawItems.some((item: any) => !item || typeof item !== "object")) {
    return json({ error: "invalid_input", message: "Provide policies or items as an array of objects." }, 400);
  }

  const items = rawItems.map((item: any) => ({
    policy_id: item.policy_id || item.policyId,
    display_order: item.display_order ?? item.displayOrder,
    enabled: item.enabled === undefined || item.enabled === null ? undefined : item.enabled ? 1 : 0,
    member_only: item.member_only ?? item.memberOnly,
    override_priority: item.override_priority ?? item.overridePriority,
    booking_start_date: item.booking_start_date ?? item.bookingStartDate,
    booking_start_time: item.booking_start_time ?? item.bookingStartTime,
    booking_end_date: item.booking_end_date ?? item.bookingEndDate,
    booking_end_time: item.booking_end_time ?? item.bookingEndTime,
    stay_start_date: item.stay_start_date ?? item.stayStartDate,
    stay_start_time: item.stay_start_time ?? item.stayStartTime,
    stay_end_date: item.stay_end_date ?? item.stayEndDate,
    stay_end_time: item.stay_end_time ?? item.stayEndTime,
  }));

  if (items.some((item: any) => !item.policy_id)) {
    return json({ error: "invalid_input", message: "Every policy item needs policyId or policy_id." }, 400);
  }

  // The simple editor sends only policy id and order. Keep every other stored
  // assignment field instead of silently resetting it to a default.
  const existingAssignments = (await db
    .prepare("SELECT * FROM policy_assignments WHERE tenant_id=?1 AND room_type_id=?2 AND policy_type_id='room_type'")
    .bind(scope, roomId)
    .all()) as { results?: any[] };
  const existingByPolicy = new Map((existingAssignments.results ?? []).map((row: any) => [row.policy_id, row]));
  items.forEach((item: any, index: number) => {
    const previous = existingByPolicy.get(item.policy_id);
    item.display_order = item.display_order ?? previous?.display_order ?? index;
    item.enabled = item.enabled ?? previous?.enabled ?? 1;
    item.member_only = item.member_only ?? previous?.member_only ?? 0;
    item.override_priority = item.override_priority ?? previous?.override_priority ?? 0;
    item.booking_start_date = item.booking_start_date ?? previous?.booking_start_date ?? null;
    item.booking_start_time = item.booking_start_time ?? previous?.booking_start_time ?? null;
    item.booking_end_date = item.booking_end_date ?? previous?.booking_end_date ?? null;
    item.booking_end_time = item.booking_end_time ?? previous?.booking_end_time ?? null;
    item.stay_start_date = item.stay_start_date ?? previous?.stay_start_date ?? null;
    item.stay_start_time = item.stay_start_time ?? previous?.stay_start_time ?? null;
    item.stay_end_date = item.stay_end_date ?? previous?.stay_end_date ?? null;
    item.stay_end_time = item.stay_end_time ?? previous?.stay_end_time ?? null;
  });

  // Disallow duplicate policies in replacement set
  const seenPolicyIds = new Set<string>();
  for (const item of items) {
    if (!item.policy_id) continue;
    if (seenPolicyIds.has(item.policy_id)) {
      return json({ error: "duplicate_policy", message: `Duplicate policy ${item.policy_id} in list.` }, 400);
    }
    seenPolicyIds.add(item.policy_id);
  }

  for (const item of items) {
    if (!item.policy_id) continue;
    const issues = validatePolicyAssignment("room_type", {
      targetType: "room_type",
      targetId: roomId,
      enabled: item.enabled === 1,
      memberOnly: item.member_only === 1,
      displayOrder: item.display_order,
      overridePriority: item.override_priority,
      bookingStartDate: item.booking_start_date,
      bookingStartTime: item.booking_start_time,
      bookingEndDate: item.booking_end_date,
      bookingEndTime: item.booking_end_time,
      stayStartDate: item.stay_start_date,
      stayStartTime: item.stay_start_time,
      stayEndDate: item.stay_end_date,
      stayEndTime: item.stay_end_time,
    });
    if (issues.length) return json({ error: "invalid_policy_assignment", policyId: item.policy_id, issues }, 400);
  }

  // Reject ambiguous equal-priority windows inside the replacement set.
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      if (!a.policy_id || !b.policy_id || a.override_priority !== b.override_priority) continue;
      const overlap =
        (!a.booking_start_date || !b.booking_end_date || a.booking_start_date <= b.booking_end_date) &&
        (!b.booking_start_date || !a.booking_end_date || b.booking_start_date <= a.booking_end_date) &&
        (!a.stay_start_date || !b.stay_end_date || a.stay_start_date <= b.stay_end_date) &&
        (!b.stay_start_date || !a.stay_end_date || b.stay_start_date <= a.stay_end_date);
      if (overlap) {
        return json({ error: "ambiguous_policy_priority", policyIds: [a.policy_id, b.policy_id] }, 409);
      }
    }
  }

  for (const item of items) {
    if (!item.policy_id) continue;
    const definition = (await db
      .prepare("SELECT id,type_id,availability_scope FROM policies WHERE tenant_id = ?1 AND id = ?2 AND type_id = 'room_type'")
      .bind(scope, item.policy_id)
      .first()) as { id: string; type_id: string; availability_scope: string } | null;
    if (!definition) {
      return json(
        {
          error: "invalid_policy_id",
          message: `Policy ${item.policy_id} does not exist in tenant catalog.`,
        },
        400,
      );
    }
    if (definition.availability_scope === "location") {
      const available = await db
        .prepare("SELECT 1 AS n FROM policy_availability_locations WHERE tenant_id=?1 AND policy_id=?2 AND location_id=?3 AND enabled=1")
        .bind(scope, item.policy_id, room.location_id)
        .first();
      if (!available) {
        return json({ error: "policy_not_available_at_target_property", policyId: item.policy_id }, 409);
      }
    }
  }

  const existingByPolicyId = new Map((existingAssignments.results ?? []).map((row: any) => [row.policy_id, row.id]));

  const statements: any[] = [
    db
      .prepare("DELETE FROM policy_assignments WHERE tenant_id = ?1 AND room_type_id = ?2 AND policy_type_id = 'room_type'")
      .bind(scope, roomId),
  ];

  for (const item of items) {
    if (!item.policy_id) continue;
    statements.push(
      db
        .prepare(
          `INSERT INTO policy_assignments
            (id,tenant_id,policy_id,policy_type_id,room_type_id,is_global,enabled,member_only,display_order,override_priority,
             booking_start_date,booking_start_time,booking_end_date,booking_end_time,
             stay_start_date,stay_start_time,stay_end_date,stay_end_time)
           VALUES(?1,?2,?3,'room_type',?4,0,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)`,
        )
        .bind(
          existingByPolicyId.get(item.policy_id) ?? crypto.randomUUID(),
          scope, item.policy_id, roomId, item.enabled, item.member_only,
          item.display_order, item.override_priority,
          item.booking_start_date, item.booking_start_time,
          item.booking_end_date, item.booking_end_time,
          item.stay_start_date, item.stay_start_time,
          item.stay_end_date, item.stay_end_time,
        ),
    );
  }

  try {
    await db.batch(statements);
  } catch (error) {
    const message = String(error);
    if (/ambiguous_policy_priority|policy_not_available_at_target_property|invalid_policy_assignment_window/.test(message)) {
      return json({ error: message.replace(/.*: */, "") }, 409);
    }
    throw error;
  }

  return json({ success: true, count: items.length }, 200);
}

// ============================================================================
// 7. Reviews Management
// ============================================================================

export async function createAdminRoomReview(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const rawReview = body.review !== undefined ? body.review : body.quote;
  const reviewText = rawReview ? String(rawReview).trim() : "";
  if (!reviewText) return json({ error: "review_required", message: "Review text is required." }, 400);

  const reviewSourceId = body.review_source !== undefined ? body.review_source : body.reviewSourceId;

  // Validate review_source if provided
  if (reviewSourceId) {
    const rs = await db
      .prepare("SELECT id FROM review_sources WHERE tenant_id = ?1 AND id = ?2")
      .bind(scope, reviewSourceId)
      .first();
    if (!rs) {
      return json({ error: "invalid_review_source", message: "Review source does not exist in tenant." }, 400);
    }
  }

  const status = body.status && ["draft", "published", "archived"].includes(body.status) ? body.status : "published";
  const id = crypto.randomUUID();
  const rawReviewer = body.reviewer_name_or_handle !== undefined ? body.reviewer_name_or_handle : body.reviewerName;
  const reviewer = rawReviewer ? String(rawReviewer).trim() : null;
  const reviewSource = reviewSourceId ? String(reviewSourceId).trim() : null;
  const rawUrl = body.review_url !== undefined ? body.review_url : body.reviewUrl;
  const reviewUrl = rawUrl ? String(rawUrl).trim() : null;
  const rawDate = body.review_date !== undefined ? body.review_date : body.reviewDate;
  const reviewDate = rawDate ? String(rawDate).trim() : null;

  await db
    .prepare(
      `INSERT INTO room_type_reviews(
         id, tenant_id, room_type_id, review, review_source, review_url, review_date, reviewer_name_or_handle, status, created_at, updated_at
       ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'), datetime('now'))`,
    )
    .bind(id, scope, roomId, reviewText, reviewSource, reviewUrl, reviewDate, reviewer, status)
    .run();

  return json({ success: true, id }, 201);
}

export async function updateAdminRoomReview(
  ctx: RoomsAdminCtx,
  roomId: string,
  reviewId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  const existing = (await db
    .prepare("SELECT * FROM room_type_reviews WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3")
    .bind(scope, roomId, reviewId)
    .first()) as any;

  if (!existing) return json({ error: "review_not_found" }, 404, "no-store");

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const rawReviewSource = body.review_source !== undefined ? body.review_source : body.reviewSourceId;
  if (rawReviewSource) {
    const rs = await db
      .prepare("SELECT id FROM review_sources WHERE tenant_id = ?1 AND id = ?2")
      .bind(scope, rawReviewSource)
      .first();
    if (!rs) {
      return json({ error: "invalid_review_source", message: "Review source does not exist in tenant." }, 400);
    }
  }

  const rawReview = body.review !== undefined ? body.review : body.quote;
  const reviewText = rawReview !== undefined ? String(rawReview).trim() : existing.review;
  const rawReviewer = body.reviewer_name_or_handle !== undefined ? body.reviewer_name_or_handle : body.reviewerName;
  const reviewer = rawReviewer !== undefined ? (rawReviewer ? String(rawReviewer).trim() : null) : existing.reviewer_name_or_handle;
  const reviewSource = rawReviewSource !== undefined ? (rawReviewSource ? String(rawReviewSource).trim() : null) : existing.review_source;
  const rawUrl = body.review_url !== undefined ? body.review_url : body.reviewUrl;
  const reviewUrl = rawUrl !== undefined ? (rawUrl ? String(rawUrl).trim() : null) : existing.review_url;
  const rawDate = body.review_date !== undefined ? body.review_date : body.reviewDate;
  const reviewDate = rawDate !== undefined ? (rawDate ? String(rawDate).trim() : null) : existing.review_date;
  const status = body.status !== undefined && ["draft", "published", "archived"].includes(body.status) ? body.status : existing.status;

  await db
    .prepare(
      `UPDATE room_type_reviews SET
         review = ?1,
         reviewer_name_or_handle = ?2,
         review_source = ?3,
         review_url = ?4,
         review_date = ?5,
         status = ?6,
         updated_at = datetime('now')
       WHERE tenant_id = ?7 AND room_type_id = ?8 AND id = ?9`,
    )
    .bind(reviewText, reviewer, reviewSource, reviewUrl, reviewDate, status, scope, roomId, reviewId)
    .run();

  return json({ success: true, id: reviewId }, 200);
}

export async function deleteAdminRoomReview(
  ctx: RoomsAdminCtx,
  roomId: string,
  reviewId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  const existing = (await db
    .prepare("SELECT id FROM room_type_reviews WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3")
    .bind(scope, roomId, reviewId)
    .first()) as { id?: string } | null;

  if (!existing) return json({ error: "review_not_found" }, 404, "no-store");

  await db
    .prepare("DELETE FROM room_type_reviews WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3")
    .bind(scope, roomId, reviewId)
    .run();

  return json({ success: true }, 200);
}

// ============================================================================
// 8. Recommendation / Matching Management
// ============================================================================

export async function updateAdminRoomMatching(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const statements: any[] = [];

  // 1. Profile upsert
  if (body.profile) {
    const rawDog = body.profile.dog_policy !== undefined ? body.profile.dog_policy : body.profile.dogPolicy;
    const rawAge = body.profile.age_policy !== undefined ? body.profile.age_policy : body.profile.agePolicy;
    const dogPolicy = DOG_POLICIES.includes(rawDog) ? rawDog : "unknown";
    const agePolicy = AGE_POLICIES.includes(rawAge) ? rawAge : "none";
    const profileKey = body.profile.profile_key || `match-${roomId}`;
    const rawTagline = body.profile.card_tagline !== undefined ? body.profile.card_tagline : body.profile.tagline;
    const tagline = rawTagline ? String(rawTagline).trim() : null;
    const rawDesc = body.profile.card_description !== undefined ? body.profile.card_description : body.profile.description;
    const desc = rawDesc ? String(rawDesc).trim() : null;

    statements.push(
      db
        .prepare(
          `INSERT INTO room_match_profiles(tenant_id, room_type_id, profile_key, card_tagline, card_description, dog_policy, age_policy)
           VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(tenant_id, room_type_id) DO UPDATE SET
             card_tagline = ?4,
             card_description = ?5,
             dog_policy = ?6,
             age_policy = ?7`,
        )
        .bind(scope, roomId, profileKey, tagline, desc, dogPolicy, agePolicy),
    );
  } else {
    // Ensure profile row exists if we're setting scores/features
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO room_match_profiles(tenant_id, room_type_id, profile_key, dog_policy, age_policy)
           VALUES(?1, ?2, ?3, 'unknown', 'none')`,
        )
        .bind(scope, roomId, `match-${roomId}`),
    );
  }

  // 2. Party scores (support array or object map)
  const rawPartyScores = body.party_scores !== undefined ? body.party_scores : body.partyScores;
  if (Array.isArray(rawPartyScores)) {
    for (const ps of rawPartyScores) {
      if (!PARTY_TYPES.includes(ps.party_type)) continue;
      const score = Math.max(0, Math.min(5, Number(ps.score) || 0));
      statements.push(
        db
          .prepare(
            `INSERT INTO room_match_party_scores(tenant_id, room_type_id, party_type, score)
             VALUES(?1, ?2, ?3, ?4)
             ON CONFLICT(tenant_id, room_type_id, party_type) DO UPDATE SET score = ?4`,
          )
          .bind(scope, roomId, ps.party_type, score),
      );
    }
  } else if (rawPartyScores && typeof rawPartyScores === "object") {
    for (const partyType of PARTY_TYPES) {
      if (rawPartyScores[partyType] !== undefined) {
        const score = Math.max(0, Math.min(5, Number(rawPartyScores[partyType]) || 0));
        statements.push(
          db
            .prepare(
              `INSERT INTO room_match_party_scores(tenant_id, room_type_id, party_type, score)
               VALUES(?1, ?2, ?3, ?4)
               ON CONFLICT(tenant_id, room_type_id, party_type) DO UPDATE SET score = ?4`,
            )
            .bind(scope, roomId, partyType, score),
        );
      }
    }
  }

  // 3. Interest scores
  const rawInterestScores = body.interest_scores !== undefined ? body.interest_scores : body.interestScores;
  if (Array.isArray(rawInterestScores)) {
    for (const is of rawInterestScores) {
      const interestId = is.interest_id || is.interestId;
      if (!interestId) continue;
      // Validate interest exists in match_interests for tenant
      const exists = await db
        .prepare("SELECT id FROM match_interests WHERE tenant_id = ?1 AND id = ?2")
        .bind(scope, interestId)
        .first();
      if (!exists) continue;

      const score = is.score != null ? Math.max(0, Math.min(5, Number(is.score))) : null;
      const priority = is.priority != null ? Math.max(0, Number(is.priority)) : null;
      const matchReason = is.match_reason !== undefined ? is.match_reason : (is.matchReason !== undefined ? is.matchReason : is.reason);
      const reason = matchReason ? String(matchReason).trim() : null;

      statements.push(
        db
          .prepare(
            `INSERT INTO room_match_interest_scores(tenant_id, room_type_id, interest_id, score, priority, match_reason)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(tenant_id, room_type_id, interest_id) DO UPDATE SET
               score = ?4, priority = ?5, match_reason = ?6`,
          )
          .bind(scope, roomId, interestId, score, priority, reason),
      );
    }
  }

  // 4. Verified features
  if (body.features && typeof body.features === "object") {
    for (const key of MATCH_FEATURE_KEYS) {
      if (body.features[key] !== undefined) {
        const verified = body.features[key] ? 1 : 0;
        statements.push(
          db
            .prepare(
              `INSERT INTO room_match_features(tenant_id, room_type_id, feature_key, verified)
               VALUES(?1, ?2, ?3, ?4)
               ON CONFLICT(tenant_id, room_type_id, feature_key) DO UPDATE SET verified = ?4`,
            )
            .bind(scope, roomId, key, verified),
        );
      }
    }
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }

  return json({ success: true }, 200);
}

// ============================================================================
// 9. Physical Rooms & Components Management
// ============================================================================

export async function createAdminPhysicalRoom(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const rawName = body.name !== undefined ? body.name : body.unit_number;
  const name = rawName ? String(rawName).trim() : "";
  if (!name) return json({ error: "name_required", message: "Unit name is required." }, 400);

  const inventoryKind = body.inventory_kind === "component-room" ? "component-room" : "physical-room";
  const id = body.id ? String(body.id).trim() : `unit-${crypto.randomUUID()}`;
  const mewsResourceId = body.mews_resource_id ? String(body.mews_resource_id).trim() : null;

  await db
    .prepare(
      `INSERT INTO rooms(tenant_id, location_id, id, room_type_id, name, inventory_kind, mews_resource_id)
       VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(scope, room.location_id, id, roomId, name, inventoryKind, mewsResourceId)
    .run();

  return json({ success: true, id }, 201);
}

export async function deleteAdminPhysicalRoom(
  ctx: RoomsAdminCtx,
  roomId: string,
  physicalRoomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  const existing = (await db
    .prepare("SELECT id FROM rooms WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3")
    .bind(scope, roomId, physicalRoomId)
    .first()) as { id?: string } | null;

  if (!existing) return json({ error: "physical_room_not_found" }, 404, "no-store");

  await db
    .prepare("DELETE FROM rooms WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3")
    .bind(scope, roomId, physicalRoomId)
    .run();

  return json({ success: true }, 200);
}

export async function addAdminRoomComponent(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const parentRoomIdParam = body.parent_room_id || body.parentRoomId || body.room_id || body.roomId;
  const componentRoomIdParam = body.component_room_id || body.component_room_type_id || body.componentRoomId;
  if (!parentRoomIdParam || !componentRoomIdParam) {
    return json({ error: "missing_ids", message: "parent_room_id and component_room_id are required." }, 400);
  }

  if (parentRoomIdParam === componentRoomIdParam) {
    return json({ error: "cyclic_relationship", message: "A room cannot be a component of itself." }, 400);
  }

  // Verify parent unit belongs to this room_type_id and has inventory_kind = 'component-room'
  const parentUnit = (await db
    .prepare(
      "SELECT id, location_id, inventory_kind FROM rooms WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3",
    )
    .bind(scope, roomId, parentRoomIdParam)
    .first()) as { id: string; location_id: string; inventory_kind: string } | null;

  if (!parentUnit) {
    return json({ error: "parent_unit_not_found", message: "Parent unit does not exist for this room type." }, 400);
  }

  if (parentUnit.inventory_kind !== "component-room") {
    return json({ error: "invalid_parent_inventory_kind", message: "Parent unit must have inventory_kind 'component-room'." }, 400);
  }

  // Verify component unit exists in rooms for the same location
  const componentUnit = (await db
    .prepare("SELECT id FROM rooms WHERE tenant_id = ?1 AND location_id = ?2 AND id = ?3")
    .bind(scope, parentUnit.location_id, componentRoomIdParam)
    .first()) as { id: string } | null;

  if (!componentUnit) {
    return json({ error: "component_unit_not_found", message: "Component unit does not exist in location." }, 400);
  }

  try {
    await db
      .prepare(
        `INSERT INTO room_components(tenant_id, location_id, room_id, component_room_id)
         VALUES(?1, ?2, ?3, ?4)`,
      )
      .bind(scope, parentUnit.location_id, parentRoomIdParam, componentRoomIdParam)
      .run();
  } catch (err: any) {
    return json({ error: "invalid_component", message: err.message || "Failed to add room component." }, 400);
  }

  return json({ success: true }, 201);
}

export async function deleteAdminRoomComponent(
  ctx: RoomsAdminCtx,
  roomId: string,
  parentRoomId: string,
  componentRoomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  // Ensure parent room belongs to this roomId (room_type_id)
  const parentUnit = (await db
    .prepare("SELECT id, location_id FROM rooms WHERE tenant_id = ?1 AND room_type_id = ?2 AND id = ?3")
    .bind(scope, roomId, parentRoomId)
    .first()) as { id: string; location_id: string } | null;

  if (!parentUnit) {
    return json({ error: "parent_unit_not_found", message: "Parent unit does not belong to this room type." }, 404);
  }

  const existingLink = (await db
    .prepare(
      "SELECT 1 FROM room_components WHERE tenant_id = ?1 AND location_id = ?2 AND room_id = ?3 AND component_room_id = ?4",
    )
    .bind(scope, parentUnit.location_id, parentRoomId, componentRoomId)
    .first()) as any;

  if (!existingLink) {
    return json({ error: "component_not_found", message: "Component link does not exist." }, 404);
  }

  await db
    .prepare(
      "DELETE FROM room_components WHERE tenant_id = ?1 AND location_id = ?2 AND room_id = ?3 AND component_room_id = ?4",
    )
    .bind(scope, parentUnit.location_id, parentRoomId, componentRoomId)
    .run();

  return json({ success: true }, 200);
}

// ============================================================================
// 10. Photos Placement Management
// ============================================================================

export async function updateAdminRoomPhotos(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const rawItems = Array.isArray(body.photos)
    ? body.photos
    : Array.isArray(body.items)
      ? body.items
      : [];

  const items = rawItems.map((item: any) => ({
    id: item.id || item.placementId || item.placement_id || null,
    media_asset_id: item.media_asset_id || item.mediaAssetId,
    display_order: item.display_order ?? item.displayOrder,
    alt_text_override: item.alt_text_override !== undefined ? item.alt_text_override : (item.altText !== undefined ? item.altText : null),
    caption_override: item.caption_override !== undefined ? item.caption_override : (item.caption !== undefined ? item.caption : null),
    description_override: item.description_override !== undefined ? item.description_override : (item.description !== undefined ? item.description : null),
    excluded: item.excluded,
  }));

  // Disallow duplicate media assets
  const seenMediaAssetIds = new Set<string>();
  for (const item of items) {
    if (!item.media_asset_id) continue;
    if (seenMediaAssetIds.has(item.media_asset_id)) {
      return json({ error: "duplicate_photo", message: `Duplicate photo ${item.media_asset_id} in list.` }, 400);
    }
    seenMediaAssetIds.add(item.media_asset_id);
  }

  // Validate each media_asset_id exists for tenant
  for (const item of items) {
    if (!item.media_asset_id) continue;
    const exists = await db
      .prepare("SELECT id FROM media_assets WHERE tenant_id = ?1 AND id = ?2")
      .bind(scope, item.media_asset_id)
      .first();
    if (!exists) {
      return json({ error: "invalid_media_asset", message: `Media asset ${item.media_asset_id} not found.` }, 400);
    }
  }

  // Fetch existing placements to preserve existing placement IDs and determine which ones are removed
  const existingPlacementsRes = await db
    .prepare(
      `SELECT id, media_asset_id FROM media_placements WHERE tenant_id = ?1 AND target_table = 'room_types' AND target_id = ?2 AND placement_type IN ('room_gallery', 'gallery')`,
    )
    .bind(scope, roomId)
    .all();
  const existingPlacements = (existingPlacementsRes.results ?? []) as Array<{ id: string; media_asset_id: string }>;
  const validPlacementIds = new Set(existingPlacements.map((p) => p.id));

  // Validate incoming placement IDs:
  // If an ID is provided and is not a client-temporary ID, it must belong to this room's existing placements.
  const seenPlacementIds = new Set<string>();
  for (const item of items) {
    if (!item.media_asset_id) continue;
    if (item.id) {
      if (typeof item.id === "string" && (item.id.startsWith("temp-") || item.id.startsWith("new-"))) {
        const match = existingPlacements.find((p) => p.media_asset_id === item.media_asset_id);
        item.id = match ? match.id : null;
      } else if (!validPlacementIds.has(item.id)) {
        return json(
          {
            error: "invalid_placement_id",
            message: `Placement ${item.id} does not belong to room ${roomId}.`,
          },
          400,
        );
      }
      if (item.id) {
        if (seenPlacementIds.has(item.id)) {
          return json(
            {
              error: "duplicate_placement_id",
              message: `Duplicate placement ID ${item.id} in list.`,
            },
            400,
          );
        }
        seenPlacementIds.add(item.id);
      }
    } else {
      const match = existingPlacements.find((p) => p.media_asset_id === item.media_asset_id);
      if (match) {
        item.id = match.id;
        if (seenPlacementIds.has(item.id)) {
          return json(
            {
              error: "duplicate_placement_id",
              message: `Duplicate placement ID ${item.id} in list.`,
            },
            400,
          );
        }
        seenPlacementIds.add(item.id);
      }
    }
  }

  const incomingIds = new Set(items.map((it: any) => it.id).filter(Boolean));
  const removedPlacementIds = existingPlacements.map((p) => p.id).filter((id) => !incomingIds.has(id));

  const statements: any[] = [];

  // Remove placements and flags that are no longer in the gallery list
  for (const removedId of removedPlacementIds) {
    statements.push(
      db
        .prepare("DELETE FROM media_placement_flags WHERE tenant_id = ?1 AND placement_id = ?2")
        .bind(scope, removedId),
      db
        .prepare("DELETE FROM media_placements WHERE tenant_id = ?1 AND id = ?2")
        .bind(scope, removedId),
    );
  }

  // Offset remaining existing placements' display_order to avoid UNIQUE constraint conflicts during reordering
  if (existingPlacements.length > 0) {
    statements.push(
      db
        .prepare(
          `UPDATE media_placements SET display_order = display_order + 10000
            WHERE tenant_id = ?1 AND target_table = 'room_types' AND target_id = ?2 AND placement_type IN ('room_gallery', 'gallery')`,
        )
        .bind(scope, roomId),
    );
  }

  let order = 0;
  for (const item of items) {
    if (!item.media_asset_id) continue;
    const id = item.id || crypto.randomUUID();
    const displayOrder = item.display_order !== undefined ? Number(item.display_order) : order;
    const alt = item.alt_text_override ? String(item.alt_text_override).trim() : null;
    const caption = item.caption_override ? String(item.caption_override).trim() : null;
    const desc = item.description_override ? String(item.description_override).trim() : null;

    statements.push(
      db
        .prepare(
          `INSERT INTO media_placements(
             id, tenant_id, media_asset_id, target_table, target_id, placement_type,
             alt_text_override, caption_override, description_override, display_order, created_at, updated_at
           ) VALUES(?1, ?2, ?3, 'room_types', ?4, 'room_gallery', ?5, ?6, ?7, ?8, datetime('now'), datetime('now'))
           ON CONFLICT(id) DO UPDATE SET
             media_asset_id = excluded.media_asset_id,
             placement_type = 'room_gallery',
             alt_text_override = excluded.alt_text_override,
             caption_override = excluded.caption_override,
             description_override = excluded.description_override,
             display_order = excluded.display_order,
             updated_at = datetime('now')`,
        )
        .bind(id, scope, item.media_asset_id, roomId, alt, caption, desc, displayOrder),
    );

    if (item.excluded !== undefined) {
      const exc = item.excluded ? 1 : 0;
      statements.push(
        db
          .prepare(
            `INSERT INTO media_placement_flags(placement_id, tenant_id, excluded, updated_at)
             VALUES(?1, ?2, ?3, datetime('now'))
             ON CONFLICT(placement_id) DO UPDATE SET excluded = ?3, updated_at = datetime('now')`,
          )
          .bind(id, scope, exc),
      );
    }
    order++;
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }

  return json({ success: true, count: items.length }, 200);
}

// ============================================================================
// 11. Publication Status Management
// ============================================================================

export async function publishAdminRoom(
  ctx: RoomsAdminCtx,
  roomId: string,
  authorize: RoomsAdminAuthorize = authorizeScopedRequest,
): Promise<Response> {
  const authorization = await authorize(ctx.request, ctx.env, "admin");
  const scope = failClosedTenant(authorization);
  if (scope instanceof Response) return scope;

  const db = getDb(ctx.env);
  if (!db) return json({ error: "D1 not configured" }, 503, "no-store");

  const room = (await db
    .prepare("SELECT location_id FROM room_types WHERE tenant_id = ?1 AND id = ?2")
    .bind(scope, roomId)
    .first()) as { location_id?: string } | null;

  if (!room) return json({ error: "room_not_found" }, 404, "no-store");

  if (!(authorization instanceof Response) && !isPropertyAuthorized(authorization, room.location_id)) {
    return json({ error: "forbidden" }, 403, "no-store");
  }

  let body: any;
  try {
    body = await ctx.request.json();
  } catch {
    return json({ error: "invalid_json_body" }, 400);
  }

  const status = body.status || body.state;
  if (!status || !PUBLICATION_STATUSES.includes(status)) {
    return json({ error: "invalid_status", message: "Status must be 'draft', 'published', or 'archived'." }, 400);
  }

  await db
    .prepare(
      `INSERT INTO room_type_publications(tenant_id, room_type_id, status, state_source, updated_at)
       VALUES(?1, ?2, ?3, 'editor', datetime('now'))
       ON CONFLICT(tenant_id, room_type_id) DO UPDATE SET
         status = ?3,
         state_source = 'editor',
         updated_at = datetime('now')`,
    )
    .bind(scope, roomId, status)
    .run();

  return json({ success: true, status }, 200);
}
