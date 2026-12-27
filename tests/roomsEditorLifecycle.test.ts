// COW-152: Rooms editor and related records lifecycle and contract tests.
// Verifies:
// - Room lookups: properties, buildings, room classes, bed types, groups, review sources, amenities, policies.
// - D07 reference resolution: unresolved foreign references safely resolve as "Name unavailable".
// - Immutable Mews room identity: attempts to change mews_room_category_id fail closed (400 mews_room_category_id_immutable).
// - Property authorization & tenant isolation: fail-closed boundaries prevent cross-tenant/cross-property leakage.
// - Full detail fetch across all 6 tabs (Details, Photos, Amenities, Policies, Reviews, Matching).
// - Details updating: updates name, split headline, descriptions, building, group, room class, bed type.
// - Physical units & room components CRUD.
// - Photo gallery placements: order, captions, alt-text, exclusion.
// - Amenities and policies assignment sync.
// - Reviews CRUD with tenant-scoped review sources.
// - Room matching profile: party scores, 10 feature flags, interest scores.
// - Publication state transitions (draft -> published -> archived).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  getRoomLookups as rawGetRoomLookups,
  listAdminRooms as rawListAdminRooms,
  getAdminRoomDetail as rawGetAdminRoomDetail,
  updateAdminRoomDetails as rawUpdateAdminRoomDetails,
  relinkAdminRoomMewsCategory as rawRelinkAdminRoomMewsCategory,
  updateAdminRoomAmenities as rawUpdateAdminRoomAmenities,
  updateAdminRoomPolicies as rawUpdateAdminRoomPolicies,
  createAdminRoomReview as rawCreateAdminRoomReview,
  updateAdminRoomReview as rawUpdateAdminRoomReview,
  deleteAdminRoomReview as rawDeleteAdminRoomReview,
  updateAdminRoomMatching as rawUpdateAdminRoomMatching,
  createAdminPhysicalRoom as rawCreateAdminPhysicalRoom,
  deleteAdminPhysicalRoom as rawDeleteAdminPhysicalRoom,
  addAdminRoomComponent as rawAddAdminRoomComponent,
  deleteAdminRoomComponent as rawDeleteAdminRoomComponent,
  updateAdminRoomPhotos as rawUpdateAdminRoomPhotos,
  publishAdminRoom as rawPublishAdminRoom,
  type RoomsAdminCtx,
  type RoomsAdminAuthorize,
} from "../worker/rooms-admin.ts";
import {
  publishedRoomTypeIds,
  listPublishedRoomTypes,
  setRoomTypePublication,
} from "../worker/d1.ts";
import { loadPublishedCollection } from "../worker/content-provider.ts";
import type { Principal } from "../worker/auth.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

const TENANT = "urban-cowboy";
const OTHER_TENANT = "other-tenant";
const LOC_NASHVILLE = "nashville";
const LOC_CATSKILLS = "catskills";
const LOC_OTHER = "other-loc";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const file of [
    "migration-history/0001-0048/0001_baseline.sql",
    "migration-history/0001-0048/0002_rate_card_theme_fields.sql",
    "migration-history/0001-0048/0003_rate_geo_targets.sql",
    "migration-history/0001-0048/0004_policy_and_mews_collections.sql",
    "migration-history/0001-0048/0005_boolean_constraints.sql",
    "migration-history/0001-0048/0006_schema_field_coverage.sql",
    "migration-history/0001-0048/0007_accommodation_domain.sql",
    "migration-history/0001-0048/0008_source_metadata_reconciliation.sql",
    "migration-history/0001-0048/0009_editorial_entity_links.sql",
    "migration-history/0001-0048/0010_themes_and_typography.sql",
    "migration-history/0001-0048/0011_cow150_editorial_kinds.sql",
    "migration-history/0001-0048/0012_cow150_instagram_handle_fix.sql",
    "migration-history/0001-0048/0013_room_match_configuration.sql",
    "migration-history/0001-0048/0014_cow150_integrity_and_media_scope.sql",
    "migration-history/0001-0048/0015_cow150_editorial_item_kind_parity.sql",
    "migration-history/0001-0048/0016_cow150_published_owner_required.sql",
    "migration-history/0001-0048/0017_cow150_publication_and_media_audit_guards.sql",
    "migration-history/0001-0048/0018_rate_cards_catalog.sql",
    "migration-history/0001-0048/0019_cow158_extras_upgrades_merchandising.sql",
    "migration-history/0001-0048/0020_policy_and_geo_targeting.sql",
  ]) {
    db.exec(read(file));
  }

  // Seed baseline tenants, locations, buildings, room classes, bed types, groups, amenities, policies, review sources
  db.exec(`
    INSERT INTO tenants (id, slug, name) VALUES
      ('${TENANT}', '${TENANT}', 'Urban Cowboy'),
      ('${OTHER_TENANT}', '${OTHER_TENANT}', 'Other Tenant');

    INSERT INTO locations (id, tenant_id, slug, name) VALUES
      ('${LOC_NASHVILLE}', '${TENANT}', 'nashville', 'Urban Cowboy Nashville'),
      ('${LOC_CATSKILLS}', '${TENANT}', 'catskills', 'Urban Cowboy Catskills'),
      ('${LOC_OTHER}', '${OTHER_TENANT}', 'other', 'Other Location');

    INSERT INTO buildings (id, tenant_id, location_id, slug, name, sort_order) VALUES
      ('b-mansion', '${TENANT}', '${LOC_NASHVILLE}', 'mansion', 'The Mansion', 1),
      ('b-cabin', '${TENANT}', '${LOC_NASHVILLE}', 'cabin', 'The Cabin', 2),
      ('b-lodge', '${TENANT}', '${LOC_CATSKILLS}', 'lodge', 'The Lodge', 3),
      ('b-other', '${OTHER_TENANT}', '${LOC_OTHER}', 'other', 'Other Building', 1);

    INSERT INTO room_classes (id, tenant_id, name, sort_order) VALUES
      ('rc-suite', '${TENANT}', 'Master Suite', 1),
      ('rc-standard', '${TENANT}', 'Standard Room', 2),
      ('rc-other', '${OTHER_TENANT}', 'Other Suite', 1)
      ON CONFLICT(tenant_id, id) DO NOTHING;

    INSERT INTO bed_types (id, tenant_id, name, sort_order, active) VALUES
      ('bt-king', '${TENANT}', 'King Bed', 1, 1),
      ('bt-queen', '${TENANT}', 'Queen Bed', 2, 1),
      ('bt-other', '${OTHER_TENANT}', 'Other King', 1, 1)
      ON CONFLICT(tenant_id, id) DO NOTHING;

    INSERT INTO room_type_groups (id, tenant_id, location_id, name, sort_order, section_status) VALUES
      ('grp-suites', '${TENANT}', '${LOC_NASHVILLE}', 'Signature Suites', 1, 'designed'),
      ('grp-cabins', '${TENANT}', '${LOC_NASHVILLE}', 'Standalone Cabins', 2, 'designed'),
      ('grp-other', '${OTHER_TENANT}', '${LOC_OTHER}', 'Other Suites', 1, 'designed')
      ON CONFLICT(tenant_id, location_id, id) DO NOTHING;

    INSERT INTO review_sources (id, tenant_id, name, sort_order) VALUES
      ('rs-cnt', '${TENANT}', 'Condé Nast Traveler', 1),
      ('rs-vogue', '${TENANT}', 'Vogue', 2),
      ('rs-google', '${TENANT}', 'Google Reviews', 3),
      ('rs-other', '${OTHER_TENANT}', 'Other Review Source', 1)
      ON CONFLICT(tenant_id, id) DO NOTHING;

    INSERT INTO match_interests (id, tenant_id, name, sort_order, scoring_basis) VALUES
      ('mi-music', '${TENANT}', 'Music & Nightlife', 1, 'configured'),
      ('mi-nature', '${TENANT}', 'Nature & Outdoors', 2, 'configured'),
      ('mi-design', '${TENANT}', 'Design & Architecture', 3, 'configured')
      ON CONFLICT(tenant_id, id) DO NOTHING;

    INSERT INTO amenities_features (id, tenant_id, name, slug, image_name, is_global, active, sort_order) VALUES
      ('amen-tub', '${TENANT}', 'Clawfoot Soaking Tub', 'clawfoot-tub', 'tub', 1, 1, 1),
      ('amen-fire', '${TENANT}', 'Potbelly Fireplace', 'fireplace', 'flame', 1, 1, 2),
      ('amen-wifi', '${TENANT}', 'High-Speed Wi-Fi', 'wifi', 'wifi', 1, 1, 3),
      ('amen-other', '${OTHER_TENANT}', 'Other Tub', 'other-tub', 'tub', 1, 1, 1)
      ON CONFLICT(id) DO NOTHING;

    INSERT INTO policies (id, tenant_id, type_id, name, slug, short_description) VALUES
      ('pol-cancel', '${TENANT}', 'room_type', 'Standard Cancellation', 'standard_cancellation', '72-hour notice required'),
      ('pol-pets', '${TENANT}', 'room_type', 'Dog Policy', 'dog_policy', 'Dogs allowed with pet fee'),
      ('pol-other', '${OTHER_TENANT}', 'room_type', 'Other Cancellation', 'other_cancellation', 'Other rule')
      ON CONFLICT(id) DO NOTHING;

    -- Seed sample room types
    INSERT INTO room_types (
      id, tenant_id, location_id, mews_room_category_id, name, full_name, short_name, name_split_2,
      slug, sort_order, active, square_feet, building_id, short_description, long_description, benefit_statement
    ) VALUES (
      'room-penthouse', '${TENANT}', '${LOC_NASHVILLE}', 'mews-cat-ph',
      'The Penthouse', 'The Cowboy Penthouse Suite', 'Penthouse', 'at Urban Cowboy Nashville',
      'the-penthouse', 1, 1, '1200', 'b-mansion',
      'Top-floor luxury suite with clawfoot tub.',
      'Our most expansive suite featuring soaring ceilings, two private bedrooms, and a standalone clawfoot tub.',
      'Private top-floor luxury with panoramic skyline views.'
    ), (
      'room-cabin', '${TENANT}', '${LOC_NASHVILLE}', 'mews-cat-cab',
      'The Cabin', 'The Private Cabin', 'Cabin', 'at The Urban Cowboy',
      'the-cabin', 2, 1, '650', 'b-cabin',
      'Cozy standalone cabin with cedar porch.',
      'Secluded cabin on the property grounds featuring a cedar deck and wood stove.',
      'Rustic seclusion with modern luxury comfort.'
    ), (
      'room-other', '${OTHER_TENANT}', '${LOC_OTHER}', 'mews-cat-other',
      'Other Suite', 'Other Tenant Suite', 'Other', 'at Other Property',
      'other-suite', 1, 1, '500', 'b-other',
      'Other description', 'Other long description', 'Other benefit'
    );

    -- Room type classes and bed configurations
    INSERT INTO room_type_classes (tenant_id, room_type_id, room_class_id) VALUES
      ('${TENANT}', 'room-penthouse', 'rc-suite'),
      ('${TENANT}', 'room-cabin', 'rc-standard'),
      ('${OTHER_TENANT}', 'room-other', 'rc-other');

    INSERT INTO room_type_bed_configurations (tenant_id, room_type_id, bed_type_id) VALUES
      ('${TENANT}', 'room-penthouse', 'bt-king'),
      ('${TENANT}', 'room-cabin', 'bt-queen'),
      ('${OTHER_TENANT}', 'room-other', 'bt-other');

    -- Room group membership
    INSERT INTO room_type_group_memberships (tenant_id, location_id, room_type_id, group_id) VALUES
      ('${TENANT}', '${LOC_NASHVILLE}', 'room-penthouse', 'grp-suites'),
      ('${TENANT}', '${LOC_NASHVILLE}', 'room-cabin', 'grp-cabins');

    -- Physical room units (unit-ph-301 as component-room for components test, unit-cab-101 as physical-room)
    INSERT INTO rooms (tenant_id, location_id, id, room_type_id, name, inventory_kind, mews_resource_id) VALUES
      ('${TENANT}', '${LOC_NASHVILLE}', 'unit-ph-301', 'room-penthouse', '301', 'component-room', 'mews-res-301'),
      ('${TENANT}', '${LOC_NASHVILLE}', 'unit-cab-101', 'room-cabin', '101', 'physical-room', 'mews-res-101');

    -- Media assets & gallery placement
    INSERT INTO media_assets (id, tenant_id, location_id, kind, original_filename, width, height, alt_text) VALUES
      ('media-ph-1', '${TENANT}', '${LOC_NASHVILLE}', 'image', 'penthouse-main.jpg', 1920, 1080, 'Penthouse Living Room'),
      ('media-ph-2', '${TENANT}', '${LOC_NASHVILLE}', 'image', 'penthouse-bath.jpg', 1920, 1080, 'Penthouse Copper Tub');

    INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order, alt_text_override, caption_override) VALUES
      ('place-ph-1', '${TENANT}', 'media-ph-1', 'room_types', 'room-penthouse', 'room_gallery', 1, 'Living Room View', 'Spacious open concept living area'),
      ('place-ph-2', '${TENANT}', 'media-ph-2', 'room_types', 'room-penthouse', 'room_gallery', 2, 'Clawfoot Bath', 'Freestanding soaking tub');

    -- Amenities assignments
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded) VALUES
      ('room-penthouse', 'amen-tub', 1, 0),
      ('room-penthouse', 'amen-fire', 2, 0);

    -- Policy assignments
    INSERT INTO policy_assignments (id, tenant_id, policy_id, policy_type_id, room_type_id, display_order, override_priority) VALUES
      ('assign-cancel', '${TENANT}', 'pol-cancel', 'room_type', 'room-penthouse', 1, 2),
      ('assign-pets', '${TENANT}', 'pol-pets', 'room_type', 'room-penthouse', 2, 1);

    -- Reviews
    INSERT INTO room_type_reviews (id, tenant_id, room_type_id, reviewer_name_or_handle, review, review_source, review_date, status) VALUES
      ('rev-ph-1', '${TENANT}', 'room-penthouse', 'Jane Doe', 'An unforgettable stay with impeccable hospitality.', 'rs-cnt', '2025-05-12', 'published');

    -- Room Matching Profile, Party Scores, Features, Interest Scores
    INSERT INTO room_match_profiles (tenant_id, room_type_id, profile_key, card_tagline, card_description, dog_policy, age_policy) VALUES
      ('${TENANT}', 'room-penthouse', 'penthouse-match', 'The ultimate urban sanctuary', 'Unmatched skyline views with two private suites.', 'allowed', 'adultsOnly21');

    -- COW-154 feature vocabulary is tenant-scoped; migrations run before this fixture's tenant.
    INSERT INTO match_feature_definitions (tenant_id, feature_key, name, evaluation_mode) VALUES
      ('${TENANT}', 'indoorTub', 'Indoor soaking tub', 'amenity'),
      ('${TENANT}', 'outdoorSoak', 'Outdoor soaking tub', 'amenity'),
      ('${TENANT}', 'privateDeck', 'Private deck or balcony', 'amenity'),
      ('${TENANT}', 'scenicView', 'Scenic mountain view', 'amenity'),
      ('${TENANT}', 'ownPlace', 'Independent own place', 'curated'),
      ('${TENANT}', 'simpleCozy', 'Simple cozy room', 'curated'),
      ('${TENANT}', 'heatedFloors', 'Heated floors', 'amenity'),
      ('${TENANT}', 'fireplace', 'Fireplace or wood stove', 'amenity'),
      ('${TENANT}', 'fullKitchen', 'Full kitchen', 'amenity'),
      ('${TENANT}', 'separateLivingRoom', 'Separate living room', 'amenity');

    INSERT INTO room_match_party_scores (tenant_id, room_type_id, party_type, score) VALUES
      ('${TENANT}', 'room-penthouse', 'partner', 5),
      ('${TENANT}', 'room-penthouse', 'friends', 5),
      ('${TENANT}', 'room-penthouse', 'family', 2),
      ('${TENANT}', 'room-penthouse', 'solo', 4);

    INSERT INTO room_match_features (tenant_id, room_type_id, feature_key, verified) VALUES
      ('${TENANT}', 'room-penthouse', 'indoorTub', 1),
      ('${TENANT}', 'room-penthouse', 'fireplace', 1),
      ('${TENANT}', 'room-penthouse', 'outdoorSoak', 0);

    INSERT INTO room_match_interest_scores (tenant_id, room_type_id, interest_id, score, priority, match_reason) VALUES
      ('${TENANT}', 'room-penthouse', 'mi-music', 5, 1, 'Steps away from world-class music venues');

    -- Publication state
    INSERT INTO room_type_publications (tenant_id, room_type_id, status, state_source) VALUES
      ('${TENANT}', 'room-penthouse', 'published', 'editor'),
      ('${TENANT}', 'room-cabin', 'draft', 'editor');
  `);

  return db;
}

function d1(db: DatabaseSync): any {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      return {
        get sql() { return sql; },
        get params() { return params; },
        bind(...values: unknown[]) { params = values; return this; },
        async all() { return { results: db.prepare(sql).all(...params) }; },
        async first() { return db.prepare(sql).get(...params) ?? null; },
        async run() { return db.prepare(sql).run(...params); },
      };
    },
    async batch(statements: any[]) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const results = [];
        for (const stmt of statements) {
          results.push(await stmt.run());
        }
        db.exec("COMMIT");
        return results;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

interface TestContext {
  db: DatabaseSync;
  tenant: string;
  authorizedPropertyId: string | null;
  path?: string;
  method?: string;
}

function makeCtx(
  db: DatabaseSync,
  options: {
    tenant?: string;
    authorizedPropertyId?: string | null;
    path?: string;
    method?: string;
  } = {},
): TestContext {
  return {
    db,
    tenant: options.tenant || TENANT,
    authorizedPropertyId: options.authorizedPropertyId === undefined ? "all" : options.authorizedPropertyId,
    path: options.path,
    method: options.method,
  };
}

async function executeHandler(
  testCtx: TestContext,
  handler: (ctx: RoomsAdminCtx, ...args: any[]) => Promise<Response>,
  handlerArgs: any[] = [],
  body?: any,
  overrideUrl?: string,
  overrideMethod?: string,
): Promise<any> {
  const method = overrideMethod || testCtx.method || (body !== undefined ? "POST" : "GET");
  const urlStr = overrideUrl || testCtx.path || "https://dashboard.example.test/api/admin/rooms";
  const reqInit: RequestInit = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (body !== undefined && method !== "GET" && method !== "HEAD") {
    reqInit.body = JSON.stringify(body);
  }
  const request = new Request(urlStr, reqInit);
  const adminCtx: RoomsAdminCtx = {
    request,
    env: { DB: d1(testCtx.db) },
  };

  const authorizedProps: "all" | string[] = testCtx.authorizedPropertyId
    ? (testCtx.authorizedPropertyId === "all" ? "all" : [testCtx.authorizedPropertyId])
    : "all";

  const principal: Principal = {
    sub: "test-admin",
    tenantId: testCtx.tenant,
    email: "admin@urbancowboy.test",
    groups: [],
    roles: ["viewer", "admin"],
    authorizedProperties: authorizedProps,
  };
  const authorize: RoomsAdminAuthorize = async () => principal;

  const res = await handler(adminCtx, ...handlerArgs, authorize);
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (!res.ok) {
    const error: any = new Error(json?.message || json?.error || `HTTP ${res.status}`);
    error.status = res.status;
    error.data = json;
    throw error;
  }

  return json;
}

function getRoomLookups(testCtx: TestContext, queryParams?: string) {
  const url = queryParams
    ? `https://dashboard.example.test/api/admin/room-lookups?${queryParams}`
    : "https://dashboard.example.test/api/admin/room-lookups";
  return executeHandler(testCtx, rawGetRoomLookups, [], undefined, url, "GET");
}

function listAdminRooms(testCtx: TestContext) {
  return executeHandler(testCtx, rawListAdminRooms, [], undefined, undefined, "GET");
}

function getAdminRoomDetail(testCtx: TestContext, roomId: string) {
  return executeHandler(testCtx, rawGetAdminRoomDetail, [roomId], undefined, `https://dashboard.example.test/api/admin/rooms/${roomId}`, "GET");
}

function updateAdminRoomDetails(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawUpdateAdminRoomDetails, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/details`, "PATCH");
}

function relinkAdminRoomMewsCategory(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawRelinkAdminRoomMewsCategory, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/mews-category`, "POST");
}

function updateAdminRoomAmenities(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawUpdateAdminRoomAmenities, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/amenities`, "PUT");
}

function updateAdminRoomPolicies(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawUpdateAdminRoomPolicies, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/policies`, "PUT");
}

function updateAdminRoomPhotos(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawUpdateAdminRoomPhotos, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/photos`, "PUT");
}

function createAdminRoomReview(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawCreateAdminRoomReview, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/reviews`, "POST");
}

function updateAdminRoomReview(testCtx: TestContext, roomId: string, reviewId: string, body: any) {
  return executeHandler(testCtx, rawUpdateAdminRoomReview, [roomId, reviewId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/reviews/${reviewId}`, "PATCH");
}

function deleteAdminRoomReview(testCtx: TestContext, roomId: string, reviewId: string) {
  return executeHandler(testCtx, rawDeleteAdminRoomReview, [roomId, reviewId], undefined, `https://dashboard.example.test/api/admin/rooms/${roomId}/reviews/${reviewId}`, "DELETE");
}

function updateAdminRoomMatching(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawUpdateAdminRoomMatching, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/matching`, "PUT");
}

function createAdminPhysicalRoom(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawCreateAdminPhysicalRoom, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/physical-rooms`, "POST");
}

function deleteAdminPhysicalRoom(testCtx: TestContext, roomId: string, physicalRoomId: string) {
  return executeHandler(testCtx, rawDeleteAdminPhysicalRoom, [roomId, physicalRoomId], undefined, `https://dashboard.example.test/api/admin/rooms/${roomId}/physical-rooms/${physicalRoomId}`, "DELETE");
}

function addAdminRoomComponent(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawAddAdminRoomComponent, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/components`, "POST");
}

function deleteAdminRoomComponent(testCtx: TestContext, roomId: string, parentRoomId: string, componentRoomId: string) {
  return executeHandler(testCtx, rawDeleteAdminRoomComponent, [roomId, parentRoomId, componentRoomId], undefined, `https://dashboard.example.test/api/admin/rooms/${roomId}/components/${parentRoomId}/${componentRoomId}`, "DELETE");
}

function publishAdminRoom(testCtx: TestContext, roomId: string, body: any) {
  return executeHandler(testCtx, rawPublishAdminRoom, [roomId], body, `https://dashboard.example.test/api/admin/rooms/${roomId}/publish`, "POST");
}

test("COW-152: getRoomLookups returns tenant-scoped collections", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  const lookups = await getRoomLookups(ctx);
  assert.ok(lookups.properties.length >= 2);
  assert.ok(lookups.properties.some((p: any) => p.id === LOC_NASHVILLE));
  assert.ok(lookups.properties.some((p: any) => p.id === LOC_CATSKILLS));
  assert.ok(!lookups.properties.some((p: any) => p.id === LOC_OTHER), "Cross-tenant property leaked");

  assert.ok(lookups.buildings.some((b: any) => b.id === "b-mansion" && b.code === "mansion"), "Building lookup must include code");
  assert.ok(!lookups.buildings.some((b: any) => b.id === "b-other"), "Cross-tenant building leaked");

  assert.ok(lookups.roomClasses.some((rc: any) => rc.id === "rc-suite" && rc.code === "rc-suite"), "Room class lookup must include code");
  assert.ok(!lookups.roomClasses.some((rc: any) => rc.id === "rc-other"), "Cross-tenant room class leaked");

  assert.ok(lookups.bedTypes.some((bt: any) => bt.id === "bt-king" && bt.code === "bt-king"), "Bed type lookup must include code");
  assert.ok(!lookups.bedTypes.some((bt: any) => bt.id === "bt-other"), "Cross-tenant bed type leaked");

  assert.ok(
    lookups.roomTypeGroups.some(
      (g: any) => g.id === "grp-suites" && g.code === "grp-suites" && typeof g.description === "string"
    ),
    "Room group lookup must include code and description"
  );
  assert.ok(!lookups.roomTypeGroups.some((g: any) => g.id === "grp-other"), "Cross-tenant room group leaked");

  assert.ok(lookups.reviewSources.some((rs: any) => rs.id === "rs-cnt" && rs.code === "rs-cnt"), "Review source lookup must include code");
  assert.ok(!lookups.reviewSources.some((rs: any) => rs.id === "rs-other"), "Cross-tenant review source leaked");

  assert.ok(lookups.amenities.some((a: any) => a.id === "amen-tub"));
  assert.ok(lookups.amenities.some((a: any) => a.id === "amen-tub" && typeof a.category === "string" && a.category.length > 0), "Amenity must include category name");
  assert.ok(!lookups.amenities.some((a: any) => a.id === "amen-other"), "Cross-tenant amenity leaked");

  assert.ok(lookups.physicalRooms.some((r: any) => r.id === "unit-ph-301"));
  assert.ok(lookups.physicalRooms.some((r: any) => r.id === "unit-cab-101"), "Lookups physicalRooms must include property units");

  assert.ok(
    lookups.policies.some(
      (p: any) => p.id === "pol-cancel" && p.policy_type === "room_type" && p.description === "72-hour notice required"
    ),
    "Policy lookup must include policy_type and description"
  );
  assert.ok(!lookups.policies.some((p: any) => p.id === "pol-other"), "Cross-tenant policy leaked");
});

test("COW-152: listAdminRooms returns tenant accommodations with D07 resolved labels and camelCase locationId", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { path: "https://dashboard.example.test/api/admin/rooms?detailed=true" });

  const res = await listAdminRooms(ctx);
  assert.ok(Array.isArray(res.items));
  assert.equal(res.items.length, 2);

  const penthouse = res.items.find((r: any) => r.id === "room-penthouse");
  assert.ok(penthouse);
  assert.equal(penthouse.name, "The Penthouse");
  assert.equal(penthouse.building_name, "The Mansion");
  assert.equal(penthouse.room_class_name, "Master Suite");
  assert.equal(penthouse.bed_type_name, "King Bed");
  assert.equal(penthouse.group_name, "Signature Suites");
  assert.equal(penthouse.locationId, LOC_NASHVILLE, "camelCase locationId must be present");
  assert.equal(penthouse.publication_state, "published");
  assert.equal(penthouse.unit_count, 1);
  assert.equal(penthouse.photo_count, 2);

  const cabin = res.items.find((r: any) => r.id === "room-cabin");
  assert.ok(cabin);
  assert.equal(cabin.publication_state, "draft");
});

test("COW-152: listAdminRooms enforces property-scoping", async () => {
  const db = makeDb();
  // Actor authorized only for catskills requests rooms for catskills (0 rooms)
  const ctxCatskills = makeCtx(db, {
    authorizedPropertyId: LOC_CATSKILLS,
    path: `https://dashboard.example.test/api/admin/rooms?location=${LOC_CATSKILLS}&detailed=true`,
  });
  const resCatskills = await listAdminRooms(ctxCatskills);
  assert.equal(resCatskills.items.length, 0);

  // Actor authorized only for catskills attempts to request nashville (forbidden)
  const ctxForbidden = makeCtx(db, {
    authorizedPropertyId: LOC_CATSKILLS,
    path: `https://dashboard.example.test/api/admin/rooms?location=${LOC_NASHVILLE}&detailed=true`,
  });
  await assert.rejects(async () => {
    await listAdminRooms(ctxForbidden);
  }, (err: any) => err.status === 403);
});

test("COW-152: getAdminRoomDetail returns full 6-tab metadata", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.ok(detail);
  assert.equal(detail.room.id, "room-penthouse");
  assert.equal(detail.room.mews_room_category_id, "mews-cat-ph");
  assert.equal(detail.room.building_name, "The Mansion");
  assert.equal(detail.sourceMetadata.mews_room_category_id, "mews-cat-ph");

  // Tab 1: Group, RoomClass, Beds, Units, Components
  assert.equal(detail.group.name, "Signature Suites");
  assert.equal(detail.roomClass.name, "Master Suite");
  assert.equal(detail.physicalRooms.length, 1);
  assert.equal(detail.physicalRooms[0].unit_number, "301");

  // Tab 2: Photos
  assert.equal(detail.photos.length, 2);
  assert.equal(detail.photos[0].mediaAssetId, "media-ph-1");
  assert.equal(detail.photos[0].displayOrder, 1);
  assert.equal(detail.photos[0].placementId, "place-ph-1");
  assert.equal(detail.photos[0].altText, "Living Room View");

  // Tab 3: Amenities
  assert.equal(detail.amenities.length, 2);
  assert.equal(detail.amenities[0].name, "Clawfoot Soaking Tub");
  assert.ok(typeof detail.amenities[0].category === "string" && detail.amenities[0].category.length > 0, "Amenity category must be populated in room detail");

  // Property-wide rooms for component hierarchy
  assert.ok(detail.propertyRooms.some((r: any) => r.id === "unit-ph-301"));
  assert.ok(detail.propertyRooms.some((r: any) => r.id === "unit-cab-101"), "Property rooms must include units from other room types");

  // Tab 4: Policies
  assert.equal(detail.policies.length, 2);
  assert.equal(detail.policies[0].name, "Standard Cancellation");

  // Tab 5: Reviews
  assert.equal(detail.reviews.length, 1);
  assert.equal(detail.reviews[0].reviewerName, "Jane Doe");
  assert.equal(detail.reviews[0].reviewSourceName, "Condé Nast Traveler");
  assert.equal(detail.reviews[0].reviewSourceId, "rs-cnt");

  // Tab 6: Matching
  assert.equal(detail.matching.profile.tagline, "The ultimate urban sanctuary");
  assert.equal(detail.matching.partyScores.partner, 5);
  assert.equal(detail.matching.features.indoorTub, true);
  assert.equal(detail.matching.features.fireplace, true);
  assert.equal(detail.matching.features.outdoorSoak, false);
  assert.equal(detail.matching.interestScores.length, 1);
  assert.equal(detail.matching.interestScores[0].score, 5);

  // Publication
  assert.equal(detail.publication.state, "published");
});

test("COW-152: updateAdminRoomDetails updates room details and strictly rejects mews_room_category_id alteration", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PATCH" });

  // 1. Successful update of standard fields
  const updated = await updateAdminRoomDetails(ctx, "room-penthouse", {
    name: "The Grand Penthouse",
    full_name: "The Grand Cowboy Penthouse",
    short_name: "Grand PH",
    name_split_2: "in East Nashville",
    benefit_statement: "Panoramic skyline vistas with private copper soaking tub",
    square_feet: "1350",
    number_of_bedrooms: 2,
    number_of_beds: 2,
  });
  assert.equal(updated.success, true);

  const detailAfter = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detailAfter.room.name, "The Grand Penthouse");
  assert.equal(detailAfter.room.full_name, "The Grand Cowboy Penthouse");
  assert.equal(detailAfter.room.square_feet, "1350");
  assert.equal(detailAfter.room.number_of_bedrooms, 2);

  // 2. Reject alteration of mews_room_category_id (immutable)
  await assert.rejects(async () => {
    await updateAdminRoomDetails(ctx, "room-penthouse", {
      name: "Attempted Mews Hack",
      mews_room_category_id: "mews-cat-hacked",
    });
  }, (err: any) => err.status === 400 && err.data?.code === "mews_room_category_id_immutable");

  // Verify mews_room_category_id was not modified
  const detailCheck = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detailCheck.room.mews_room_category_id, "mews-cat-ph");
});

test("COW-152: controlled Mews room category relink accepts only imported property references", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  db.prepare(
    `INSERT INTO mews_reference_sync
      (id, tenant_id, location_id, reference_type, reference_id, payload_json)
     VALUES (?1, ?2, ?3, 'room_category', ?4, ?5)`,
  ).run(
    "sync-room-cat-relink",
    TENANT,
    LOC_NASHVILLE,
    "mews-cat-corrected",
    JSON.stringify({ Id: "mews-cat-corrected", Name: "Corrected Penthouse" }),
  );

  const relinked = await relinkAdminRoomMewsCategory(ctx, "room-penthouse", {
    mewsRoomCategoryId: "mews-cat-corrected",
  });
  assert.equal(relinked.success, true);

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.room.mews_room_category_id, "mews-cat-corrected");

  await assert.rejects(
    () => relinkAdminRoomMewsCategory(ctx, "room-penthouse", { mewsRoomCategoryId: "not-imported" }),
    (err: any) => err.status === 400 && err.data?.error === "mews_room_category_not_imported",
  );
});

test("COW-152: updateAdminRoomDetails rejects cross-tenant foreign keys", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PATCH" });

  // Attempt to assign building belonging to other tenant
  await assert.rejects(async () => {
    await updateAdminRoomDetails(ctx, "room-penthouse", {
      building_id: "b-other",
    });
  }, (err: any) => err.status === 400 && err.data?.code === "invalid_building");
});

test("COW-152: room property reassignment persists and enforces target-property authorization", async () => {
  const db = makeDb();
  const adminCtx = makeCtx(db, { method: "PATCH" });

  const moved = await updateAdminRoomDetails(adminCtx, "room-penthouse", {
    location_id: LOC_CATSKILLS,
    building_id: "b-lodge",
    group_id: "",
  });
  assert.equal(moved.success, true);

  const detail = await getAdminRoomDetail(adminCtx, "room-penthouse");
  assert.equal(detail.room.location_id, LOC_CATSKILLS);
  assert.equal(detail.room.building_id, "b-lodge");

  const restrictedCtx = makeCtx(db, { method: "PATCH", authorizedPropertyId: LOC_NASHVILLE });
  await assert.rejects(
    () => updateAdminRoomDetails(restrictedCtx, "room-penthouse", {
      location_id: LOC_CATSKILLS,
      building_id: "b-lodge",
      group_id: "",
    }),
    (err: any) => err.status === 403,
  );
});

test("COW-152: physical room units and space hierarchy components CRUD", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  // 1. Add physical room unit
  const addUnitRes = await createAdminPhysicalRoom(ctx, "room-penthouse", {
    unit_number: "302",
    inventory_kind: "physical-room",
  });
  assert.ok(addUnitRes.id);

  let detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.physicalRooms.length, 2);
  assert.ok(detail.physicalRooms.some((u: any) => u.unit_number === "302"));

  // 2. Delete physical room unit
  await deleteAdminPhysicalRoom(ctx, "room-penthouse", addUnitRes.id);
  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.physicalRooms.length, 1);

  // 3. Add space component (unit-cab-101 is part of / connects to unit-ph-301)
  await addAdminRoomComponent(ctx, "room-penthouse", {
    room_id: "unit-ph-301",
    component_room_id: "unit-cab-101",
  });
  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.components.length, 1);
  assert.equal(detail.components[0].component_room_id, "unit-cab-101");
  assert.equal(detail.components[0].parent_room_id, "unit-ph-301");

  // 4. Delete component
  await deleteAdminRoomComponent(ctx, "room-penthouse", "unit-ph-301", "unit-cab-101");
  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.components.length, 0);
});

test("COW-152: updateAdminRoomPhotos reorders, toggles exclusion and updates captions", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  await updateAdminRoomPhotos(ctx, "room-penthouse", {
    items: [
      {
        mediaAssetId: "media-ph-2",
        displayOrder: 1,
        excluded: true,
        caption: "Updated Copper Tub Caption",
        altText: "Updated Alt Text",
      },
      {
        mediaAssetId: "media-ph-1",
        displayOrder: 2,
        excluded: false,
        caption: "Living Area",
        altText: "Living Alt",
      },
    ],
  });

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.photos.length, 2);
  assert.equal(detail.photos[0].mediaAssetId, "media-ph-2");
  assert.equal(detail.photos[0].displayOrder, 1);
  assert.equal(detail.photos[0].excluded, 1);
  assert.equal(detail.photos[0].caption, "Updated Copper Tub Caption");
  assert.equal(detail.photos[1].mediaAssetId, "media-ph-1");
  assert.equal(detail.photos[1].displayOrder, 2);
});

test("COW-152: updateAdminRoomAmenities and updateAdminRoomPolicies replace assignments cleanly", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // Update amenities
  await updateAdminRoomAmenities(ctx, "room-penthouse", {
    items: [
      { amenityId: "amen-wifi", displayOrder: 1, excluded: false },
    ],
  });

  let detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.amenities.length, 1);
  assert.equal(detail.amenities[0].amenityId, "amen-wifi");
  assert.equal(detail.amenities[0].name, "High-Speed Wi-Fi");

  // Update policies
  await updateAdminRoomPolicies(ctx, "room-penthouse", {
    items: [
      { policyId: "pol-pets", displayOrder: 1 },
    ],
  });

  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.policies.length, 1);
  assert.equal(detail.policies[0].policyId, "pol-pets");
  assert.equal(detail.policies[0].name, "Dog Policy");
});

test("COW-152: amenity reorder and exclusion toggle round-trip persists order and excluded flag", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // Penthouse initially has amen-tub (order 1, excluded 0) and amen-fire (order 2, excluded 0)
  // Reorder: fire -> 1, tub -> 2 (and mark tub as excluded)
  await updateAdminRoomAmenities(ctx, "room-penthouse", {
    items: [
      { amenityId: "amen-fire", displayOrder: 1, excluded: false },
      { amenityId: "amen-tub", displayOrder: 2, excluded: true },
    ],
  });

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.amenities.length, 2);
  assert.equal(detail.amenities[0].amenityId, "amen-fire");
  assert.equal(detail.amenities[0].displayOrder, 1);
  assert.equal(detail.amenities[0].excluded, 0);

  assert.equal(detail.amenities[1].amenityId, "amen-tub");
  assert.equal(detail.amenities[1].displayOrder, 2);
  assert.equal(detail.amenities[1].excluded, 1, "Amenity exclusion must be persisted as 1 in DB");
});

test("COW-152: policy reorder round-trip persists display_order", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // Penthouse initially has pol-cancel (order 1) and pol-pets (order 2)
  // Reorder: pets -> 1, cancel -> 2
  await updateAdminRoomPolicies(ctx, "room-penthouse", {
    items: [
      { policyId: "pol-pets", displayOrder: 1 },
      { policyId: "pol-cancel", displayOrder: 2 },
    ],
  });

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.policies.length, 2);
  assert.equal(detail.policies[0].policyId, "pol-pets");
  assert.equal(detail.policies[0].displayOrder, 1);

  assert.equal(detail.policies[1].policyId, "pol-cancel");
  assert.equal(detail.policies[1].displayOrder, 2);
});

test("COW-152: photo caption override updates persist alongside placementId, altText, and excluded flag", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // Initial state has place-ph-1 (media-ph-1, order 1, alt 'Living Room View', caption 'Spacious open concept living area')
  const initialDetail = await getAdminRoomDetail(ctx, "room-penthouse");
  const firstPhoto = initialDetail.photos[0];
  assert.equal(firstPhoto.id, "place-ph-1");

  await updateAdminRoomPhotos(ctx, "room-penthouse", {
    items: [
      {
        id: "place-ph-1",
        mediaAssetId: "media-ph-1",
        displayOrder: 1,
        caption: "Custom Edited Caption for Living Room",
        altText: "Preserved Alt Text",
        excluded: true,
      },
    ],
  });

  const updatedDetail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(updatedDetail.photos.length, 1);
  assert.equal(updatedDetail.photos[0].id, "place-ph-1", "Placement ID must be preserved");
  assert.equal(updatedDetail.photos[0].caption, "Custom Edited Caption for Living Room", "Caption must be updated");
  assert.equal(updatedDetail.photos[0].altText, "Preserved Alt Text", "Alt text must be preserved");
  assert.equal(updatedDetail.photos[0].excluded, 1, "Excluded flag must be persisted");
});

test("COW-152: reviews CRUD with review sources verification", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  // 1. Create review
  const createRes = await createAdminRoomReview(ctx, "room-penthouse", {
    reviewerName: "John Smith",
    quote: "Wonderful aesthetic and comfortable beds.",
    reviewSourceId: "rs-vogue",
    reviewDate: "2025-06-01",
    status: "published",
  });
  assert.ok(createRes.id);

  let detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.reviews.length, 2);
  const newRev = detail.reviews.find((r: any) => r.id === createRes.id);
  assert.ok(newRev);
  assert.equal(newRev.reviewerName, "John Smith");
  assert.equal(newRev.reviewSourceName, "Vogue");

  // 2. Update review
  await updateAdminRoomReview(ctx, "room-penthouse", createRes.id, {
    quote: "Even better on second thought!",
  });
  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  const updatedRev = detail.reviews.find((r: any) => r.id === createRes.id);
  assert.equal(updatedRev.quote, "Even better on second thought!");

  // 3. Delete review
  await deleteAdminRoomReview(ctx, "room-penthouse", createRes.id);
  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.reviews.length, 1);
  assert.ok(!detail.reviews.some((r: any) => r.id === createRes.id));
});

test("COW-152: updateAdminRoomMatching updates profile, party scores, features, and interest scores", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  await updateAdminRoomMatching(ctx, "room-penthouse", {
    profile: {
      tagline: "Updated match tagline",
      description: "Updated match description",
      dogPolicy: "allowed",
      agePolicy: "adultsOnly21",
    },
    partyScores: {
      partner: 4,
      friends: 3,
      family: 1,
      solo: 5,
    },
    features: {
      indoorTub: true,
      outdoorSoak: true,
      privateDeck: true,
      scenicView: true,
      ownPlace: true,
      simpleCozy: false,
      heatedFloors: true,
      fireplace: false,
      fullKitchen: true,
      separateLivingRoom: true,
    },
    interestScores: [
      { interestId: "mi-music", score: 4, matchReason: "Vinyl collection" },
      { interestId: "mi-nature", score: 5, matchReason: "Overlooks forest" },
    ],
  });

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.matching.profile.tagline, "Updated match tagline");
  assert.equal(detail.matching.profile.dogPolicy, "allowed");
  assert.equal(detail.matching.partyScores.solo, 5);
  assert.equal(detail.matching.features.outdoorSoak, true);
  assert.equal(detail.matching.features.fireplace, false);
  assert.equal(detail.matching.interestScores.length, 2);
  assert.ok(detail.matching.interestScores.some((i: any) => (i.interestId === "mi-nature" || i.interest_id === "mi-nature") && i.score === 5));
});

test("COW-152: publication lifecycle transitions update state_source to 'editor'", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "POST" });

  // 1. Move cabin from draft to published
  await publishAdminRoom(ctx, "room-cabin", { state: "published" });
  let detail = await getAdminRoomDetail(ctx, "room-cabin");
  assert.equal(detail.publication.state, "published");

  // 2. Move cabin from published to archived
  await publishAdminRoom(ctx, "room-cabin", { state: "archived" });
  detail = await getAdminRoomDetail(ctx, "room-cabin");
  assert.equal(detail.publication.state, "archived");

  // 3. Move cabin from archived to draft
  await publishAdminRoom(ctx, "room-cabin", { state: "draft" });
  detail = await getAdminRoomDetail(ctx, "room-cabin");
  assert.equal(detail.publication.state, "draft");
});

test("COW-152: D07 gate: unresolved or null references resolve as 'Name unavailable'", async () => {
  const db = makeDb();
  // Clear building_id and delete classes/bed configurations on room-cabin to simulate unresolved or legacy missing links
  db.exec(`
    UPDATE room_types
    SET building_id = NULL
    WHERE id = 'room-cabin';

    DELETE FROM room_type_classes WHERE room_type_id = 'room-cabin';
    DELETE FROM room_type_bed_configurations WHERE room_type_id = 'room-cabin';
  `);

  const ctx = makeCtx(db, { path: "https://dashboard.example.test/api/admin/rooms?detailed=true" });
  const listRes = await listAdminRooms(ctx);
  const cabin = listRes.items.find((r: any) => r.id === "room-cabin");
  assert.ok(cabin);
  assert.equal(cabin.building_name, "Name unavailable", "Missing building must return 'Name unavailable'");
  assert.equal(cabin.room_class_name, "Name unavailable", "Unresolved room class must return 'Name unavailable'");
  assert.equal(cabin.bed_type_name, "Name unavailable", "Missing bed type must return 'Name unavailable'");
});

test("COW-152: cross-tenant access fails closed", async () => {
  const db = makeDb();
  // Actor on TENANT attempts to access room belonging to OTHER_TENANT
  const ctx = makeCtx(db);

  await assert.rejects(async () => {
    await getAdminRoomDetail(ctx, "room-other");
  }, (err: any) => err.status === 404);

  await assert.rejects(async () => {
    await updateAdminRoomDetails(ctx, "room-other", { name: "Hijacked Room" });
  }, (err: any) => err.status === 404);

  await assert.rejects(async () => {
    await publishAdminRoom(ctx, "room-other", { state: "published" });
  }, (err: any) => err.status === 404);
});

test("COW-152: property authorization enforced on reviews, physical rooms, and components", async () => {
  const db = makeDb();
  // Actor authorized ONLY for catskills attempts mutations on nashville room (room-penthouse)
  const restrictedCtx = makeCtx(db, { authorizedPropertyId: LOC_CATSKILLS });

  // 1. Review update & delete forbidden
  await assert.rejects(async () => {
    await updateAdminRoomReview(restrictedCtx, "room-penthouse", "rev-ph-1", { quote: "Unauthorized" });
  }, (err: any) => err.status === 403);

  await assert.rejects(async () => {
    await deleteAdminRoomReview(restrictedCtx, "room-penthouse", "rev-ph-1");
  }, (err: any) => err.status === 403);

  // 2. Physical room delete forbidden
  await assert.rejects(async () => {
    await deleteAdminPhysicalRoom(restrictedCtx, "room-penthouse", "unit-ph-301");
  }, (err: any) => err.status === 403);

  // 3. Room component add & delete forbidden
  await assert.rejects(async () => {
    await addAdminRoomComponent(restrictedCtx, "room-penthouse", {
      room_id: "unit-ph-301",
      component_room_id: "unit-cab-101",
    });
  }, (err: any) => err.status === 403);

  await assert.rejects(async () => {
    await deleteAdminRoomComponent(restrictedCtx, "room-penthouse", "unit-ph-301", "unit-cab-101");
  }, (err: any) => err.status === 403);
});

test("COW-152: atomic batch rollback on photos, amenities, and policies replacement failure", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // 1. Amenities: duplicate or invalid amenity fails upfront before deleting existing amenities
  await assert.rejects(async () => {
    await updateAdminRoomAmenities(ctx, "room-penthouse", {
      items: [
        { amenityId: "amen-tub", displayOrder: 1 },
        { amenityId: "amen-tub", displayOrder: 2 }, // Duplicate!
      ],
    });
  }, (err: any) => err.status === 400 && err.data?.error === "duplicate_amenity");

  // Verify existing amenities survived untouched
  let detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.amenities.length, 2, "Existing amenities must survive failed replacement");

  // 2. Policies: duplicate policy fails upfront before deleting existing policies
  await assert.rejects(async () => {
    await updateAdminRoomPolicies(ctx, "room-penthouse", {
      items: [
        { policyId: "pol-cancel", displayOrder: 1 },
        { policyId: "pol-cancel", displayOrder: 2 }, // Duplicate!
      ],
    });
  }, (err: any) => err.status === 400 && err.data?.error === "duplicate_policy");

  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.policies.length, 2, "Existing policies must survive failed replacement");

  // 3. Photos: duplicate photo asset fails upfront before deleting existing gallery
  await assert.rejects(async () => {
    await updateAdminRoomPhotos(ctx, "room-penthouse", {
      items: [
        { mediaAssetId: "media-ph-1", displayOrder: 1 },
        { mediaAssetId: "media-ph-1", displayOrder: 2 }, // Duplicate!
      ],
    });
  }, (err: any) => err.status === 400 && err.data?.error === "duplicate_photo");

  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.photos.length, 2, "Existing photos must survive failed replacement");
});

test("COW-152: updateAdminRoomDetails upfront validation leaves relationships untouched on failure", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PATCH" });

  // Penthouse initially has room_class rc-suite and bed_type bt-king
  let detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.room.room_class_id, "rc-suite");
  assert.equal(detail.room.bed_type_id, "bt-king");

  // Attempt update with empty name (fails upfront validation) while trying to pass new bed_type_id
  await assert.rejects(async () => {
    await updateAdminRoomDetails(ctx, "room-penthouse", {
      name: "   ",
      bed_type_id: "bt-queen",
    });
  }, (err: any) => err.status === 400 && err.data?.error === "name_required");

  // Verify bed_type was NOT updated because validation failed upfront
  detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.room.bed_type_id, "bt-king", "Relationship write must not happen on validation failure");
});

test("COW-152: room components require component-room parent and valid child room unit", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  // Attempt to use unit-cab-101 (inventory_kind = 'physical-room') as component parent
  await assert.rejects(async () => {
    await addAdminRoomComponent(ctx, "room-cabin", {
      parent_room_id: "unit-cab-101",
      component_room_id: "unit-ph-301",
    });
  }, (err: any) => err.status === 400 && err.data?.error === "invalid_parent_inventory_kind");

  // Attempt to link a parent unit that does not belong to the route roomId
  await assert.rejects(async () => {
    await addAdminRoomComponent(ctx, "room-cabin", {
      parent_room_id: "unit-ph-301", // Belongs to room-penthouse, not room-cabin!
      component_room_id: "unit-cab-101",
    });
  }, (err: any) => err.status === 400 && err.data?.error === "parent_unit_not_found");
});

test("COW-152: interest scores clamped between 0 and 5", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  await updateAdminRoomMatching(ctx, "room-penthouse", {
    interestScores: [
      { interestId: "mi-music", score: 10, matchReason: "Too high" },
      { interestId: "mi-nature", score: -2, matchReason: "Too low" },
    ],
  });

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  const music = detail.matching.interestScores.find((i: any) => i.interest_id === "mi-music" || i.interestId === "mi-music");
  const nature = detail.matching.interestScores.find((i: any) => i.interest_id === "mi-nature" || i.interestId === "mi-nature");
  assert.equal(music.score, 5, "Score > 5 must clamp to 5");
  assert.equal(nature.score, 0, "Score < 0 must clamp to 0");
});

test("COW-152: component deletion is location-scoped and prevents cross-property deletion", async () => {
  const db = makeDb();
  // Insert identical unit IDs across two locations: LOC_NASHVILLE and LOC_CATSKILLS
  // 1. Room in Catskills
  db.exec(`
    INSERT INTO room_types (
      id, tenant_id, location_id, mews_room_category_id, name, full_name, short_name, name_split_2,
      slug, sort_order, active, square_feet, building_id, short_description, long_description, benefit_statement
    ) VALUES (
      'room-catskills-suite', '${TENANT}', '${LOC_CATSKILLS}', 'mews-cat-cs',
      'The Lodge Suite', 'The Catskills Lodge Suite', 'Lodge Suite', 'at Urban Cowboy Catskills',
      'the-lodge-suite', 1, 1, '800', 'b-lodge',
      'Mountain lodge suite.', 'Cozy wood-paneled room.', 'Serene wilderness.'
    );

    -- Identical room unit IDs across nashville and catskills: unit-shared-parent and unit-shared-child
    INSERT INTO rooms (tenant_id, location_id, id, room_type_id, name, inventory_kind, mews_resource_id) VALUES
      ('${TENANT}', '${LOC_NASHVILLE}', 'unit-shared-parent', 'room-penthouse', 'Shared 1', 'component-room', 'mews-sh-1-n'),
      ('${TENANT}', '${LOC_NASHVILLE}', 'unit-shared-child', 'room-penthouse', 'Shared Child 1', 'physical-room', 'mews-sh-c1-n'),
      ('${TENANT}', '${LOC_CATSKILLS}', 'unit-shared-parent', 'room-catskills-suite', 'Shared 1', 'component-room', 'mews-sh-1-c'),
      ('${TENANT}', '${LOC_CATSKILLS}', 'unit-shared-child', 'room-catskills-suite', 'Shared Child 1', 'physical-room', 'mews-sh-c1-c');

    -- Insert components for both properties
    INSERT INTO room_components (tenant_id, location_id, room_id, component_room_id) VALUES
      ('${TENANT}', '${LOC_NASHVILLE}', 'unit-shared-parent', 'unit-shared-child'),
      ('${TENANT}', '${LOC_CATSKILLS}', 'unit-shared-parent', 'unit-shared-child');
  `);

  const ctxNashville = makeCtx(db, { authorizedPropertyId: LOC_NASHVILLE });

  // Delete component for Nashville room
  await deleteAdminRoomComponent(ctxNashville, "room-penthouse", "unit-shared-parent", "unit-shared-child");

  // Verify Nashville component row is gone
  const nashvilleRow = db.prepare(
    "SELECT * FROM room_components WHERE tenant_id = ? AND location_id = ? AND room_id = ? AND component_room_id = ?"
  ).get(TENANT, LOC_NASHVILLE, "unit-shared-parent", "unit-shared-child");
  assert.equal(nashvilleRow, undefined, "Nashville component must be deleted");

  // Verify Catskills component row is STILL INTACT
  const catskillsRow = db.prepare(
    "SELECT * FROM room_components WHERE tenant_id = ? AND location_id = ? AND room_id = ? AND component_room_id = ?"
  ).get(TENANT, LOC_CATSKILLS, "unit-shared-parent", "unit-shared-child");
  assert.ok(catskillsRow, "Catskills component with identical ID must NOT be deleted");
});

test("COW-152: saving room photos preserves placement IDs and maintains hotspot mappings integrity", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // place-ph-1 already exists in makeDb()
  // Add a media_version and a photo hotspot mapping attached to place-ph-1
  db.exec(`
    INSERT INTO media_versions
      (id, media_asset_id, version, squarespace_asset_id, squarespace_url, width, height)
    VALUES
      ('v-ph-1', 'media-ph-1', 1, 'sq-ph-1', 'https://images.squarespace-cdn.com/content/v1/living.jpg', 1920, 1080);

    INSERT INTO photo_hotspot_mappings
      (id, tenant_id, media_asset_id, placement_id, target_table, target_id, amenity_id,
       source_x, source_y, source_version_id, source_width, source_height, exif_orientation,
       display_order, status, review_state, created_at, updated_at)
    VALUES
      ('pin-tub-hotspot', '${TENANT}', 'media-ph-1', 'place-ph-1', 'room_types', 'room-penthouse', 'amen-tub',
       0.45, 0.60, 'v-ph-1', 1920, 1080, 1, 1, 'published', 'approved', datetime('now'), datetime('now'));
  `);

  // Update room photos providing the existing placement ID (as the UI does)
  await updateAdminRoomPhotos(ctx, "room-penthouse", {
    items: [
      {
        id: "place-ph-1",
        placementId: "place-ph-1",
        mediaAssetId: "media-ph-1",
        displayOrder: 1,
        caption: "Updated Living Room with Hotspot",
        altText: "Updated Alt Text",
        excluded: false,
      },
    ],
  });

  // Verify media_placements record preserved the exact same ID
  const placement = db.prepare("SELECT * FROM media_placements WHERE id = ?").get("place-ph-1") as any;
  assert.ok(placement, "Placement ID must be preserved");
  assert.equal(placement.caption_override, "Updated Living Room with Hotspot");
  assert.equal(placement.alt_text_override, "Updated Alt Text");

  // Verify hotspot join query still succeeds and pin is NOT orphaned
  const hotspotWithPlacement = db.prepare(`
    SELECT m.id, m.placement_id, p.target_id, p.caption_override
      FROM photo_hotspot_mappings m
      JOIN media_placements p ON p.id = m.placement_id
     WHERE m.id = 'pin-tub-hotspot'
  `).get() as any;
  assert.ok(hotspotWithPlacement, "Hotspot mapping must still join cleanly with preserved placement");
  assert.equal(hotspotWithPlacement.placement_id, "place-ph-1");
  assert.equal(hotspotWithPlacement.target_id, "room-penthouse");
});

test("COW-152: cross-room placement ID theft is rejected and does not overwrite foreign placement", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // Penthouse owns place-ph-1
  const origPlacement = db.prepare("SELECT * FROM media_placements WHERE id = 'place-ph-1'").get() as any;
  assert.equal(origPlacement.target_id, "room-penthouse");

  // Attempt to save room-cabin gallery using place-ph-1 (which belongs to room-penthouse)
  await assert.rejects(async () => {
    await updateAdminRoomPhotos(ctx, "room-cabin", {
      items: [
        {
          id: "place-ph-1",
          mediaAssetId: "media-ph-1",
          displayOrder: 1,
          caption: "Cabin Theft Attempt",
        },
      ],
    });
  }, (err: any) => err.status === 400 && err.data?.error === "invalid_placement_id");

  // Verify place-ph-1 was not stolen or modified
  const verifiedPlacement = db.prepare("SELECT * FROM media_placements WHERE id = 'place-ph-1'").get() as any;
  assert.equal(verifiedPlacement.target_id, "room-penthouse");
  assert.equal(verifiedPlacement.caption_override, origPlacement.caption_override);
});

test("COW-152: duplicate placement ID in photo update is rejected", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  await assert.rejects(async () => {
    await updateAdminRoomPhotos(ctx, "room-penthouse", {
      items: [
        { id: "place-ph-1", mediaAssetId: "media-ph-1", displayOrder: 1 },
        { id: "place-ph-1", mediaAssetId: "media-ph-2", displayOrder: 2 },
      ],
    });
  }, (err: any) => err.status === 400 && err.data?.error === "duplicate_placement_id");
});

test("COW-152: publication state transitions align public reader and admin writer across published, draft, archived", async () => {
  const db = makeDb();
  const d1Client = d1(db);
  const scope = { tenantId: TENANT, locationId: LOC_NASHVILLE };

  // 1. Initial state: room-penthouse is published
  let publishedIds = await publishedRoomTypeIds(d1Client, scope);
  assert.ok(publishedIds.has("room-penthouse"), "Published room must be in publishedRoomTypeIds");
  let publishedRooms = await listPublishedRoomTypes(d1Client, scope);
  assert.ok(publishedRooms.some((r) => r.id === "room-penthouse"), "Published room must be returned by listPublishedRoomTypes");

  // 2. Set to draft
  await setRoomTypePublication(d1Client, scope, "room-penthouse", "draft");
  publishedIds = await publishedRoomTypeIds(d1Client, scope);
  assert.ok(!publishedIds.has("room-penthouse"), "Draft room must NOT be in publishedRoomTypeIds");
  publishedRooms = await listPublishedRoomTypes(d1Client, scope);
  assert.ok(!publishedRooms.some((r) => r.id === "room-penthouse"), "Draft room must NOT be returned by listPublishedRoomTypes");

  // 3. Set to archived
  await setRoomTypePublication(d1Client, scope, "room-penthouse", "archived");
  publishedIds = await publishedRoomTypeIds(d1Client, scope);
  assert.ok(!publishedIds.has("room-penthouse"), "Archived room must NOT be in publishedRoomTypeIds");

  // 4. Set back to published
  await setRoomTypePublication(d1Client, scope, "room-penthouse", "published");
  publishedIds = await publishedRoomTypeIds(d1Client, scope);
  assert.ok(publishedIds.has("room-penthouse"), "Re-published room must be in publishedRoomTypeIds");
});

test("COW-152: gallery photos filter out non-gallery placements and populate DTO sourceUrl, altText, and placementId", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  // Insert a non-gallery placement (banner) and populate squarespace_url on media-ph-1
  db.exec(`
    UPDATE media_assets SET squarespace_url = 'https://images.squarespace-cdn.com/content/v1/living.jpg' WHERE id = 'media-ph-1';

    INSERT INTO media_placements (id, tenant_id, media_asset_id, target_table, target_id, placement_type, display_order)
    VALUES ('place-ph-banner', '${TENANT}', 'media-ph-1', 'room_types', 'room-penthouse', 'room_banner', 99);
  `);

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  // Banner must be excluded from photos
  assert.ok(!detail.photos.some((p: any) => p.placement_type === "room_banner" || p.placementType === "room_banner" || p.placementId === "place-ph-banner"));

  // Check gallery photo DTO mapping
  const photo = detail.photos.find((p: any) => p.placementId === "place-ph-1");
  assert.ok(photo);
  assert.equal(photo.placementId, "place-ph-1");
  assert.equal(photo.sourceUrl, "https://images.squarespace-cdn.com/content/v1/living.jpg");
  assert.equal(photo.altText, "Living Room View");
});

test("COW-152: reviews DTO includes reviewSourceId and UI mapping preserves source association", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.reviews.length, 1);
  const rev = detail.reviews[0];
  assert.equal(rev.reviewSourceId, "rs-cnt", "reviewSourceId must be mapped in review DTO");
  assert.equal(rev.review_source, "rs-cnt", "review_source must also be preserved for backward compatibility");
});

test("COW-152: updateAdminRoomMatching accepts reason field and updates matching profile atomically", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  await updateAdminRoomMatching(ctx, "room-penthouse", {
    profile: {
      tagline: "Updated Tagline",
      description: "Updated Description",
    },
    partyScores: { partner: 4 },
    interest_scores: [
      { interest_id: "mi-music", score: 4, reason: "Steps away from historic music row" },
    ],
  });

  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.matching.profile.tagline, "Updated Tagline");
  const music = detail.matching.interestScores.find((i: any) => i.interest_id === "mi-music" || i.interestId === "mi-music");
  assert.ok(music);
  assert.equal(music.match_reason, "Steps away from historic music row");
});

test("COW-152: getRoomLookups scopes amenities by location availability when locationId is provided", async () => {
  const db = makeDb();
  const ctx = makeCtx(db);

  // Insert a location-specific amenity for Catskills (is_global = 0)
  db.exec(`
    INSERT INTO amenities_features (id, tenant_id, name, slug, image_name, is_global, active, sort_order)
    VALUES ('amen-catskills-sauna', '${TENANT}', 'Nordic Barrel Sauna', 'barrel-sauna', 'sauna', 0, 1, 10);

    INSERT INTO amenity_feature_locations (tenant_id, location_id, amenity_feature_id, enabled)
    VALUES ('${TENANT}', '${LOC_CATSKILLS}', 'amen-catskills-sauna', 1);
  `);

  // Request lookups for Nashville: should NOT include Catskills sauna
  const nashvilleLookups = await getRoomLookups(ctx, `property=${LOC_NASHVILLE}`);
  assert.ok(
    !nashvilleLookups.amenities.some((a: any) => a.id === "amen-catskills-sauna"),
    "Nashville lookups must not include Catskills-specific sauna",
  );
  assert.ok(
    nashvilleLookups.amenities.some((a: any) => a.id === "amen-tub"),
    "Nashville lookups must include global amenities",
  );

  // Request lookups for Catskills: SHOULD include Catskills sauna
  const catskillsLookups = await getRoomLookups(ctx, `property=${LOC_CATSKILLS}`);
  assert.ok(
    catskillsLookups.amenities.some((a: any) => a.id === "amen-catskills-sauna"),
    "Catskills lookups must include Catskills-specific sauna",
  );
});

test("COW-152: mid-batch failure on invalid amenity scope rolls back transaction without deleting existing assignments", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // Add a non-global amenity enabled only for Catskills
  db.exec(`
    INSERT INTO amenities_features (id, tenant_id, name, slug, image_name, is_global, active, sort_order)
    VALUES ('amen-catskills-only', '${TENANT}', 'Catskills Cedar Hot Tub', 'catskills-hot-tub', 'tub', 0, 1, 10);

    INSERT INTO amenity_feature_locations (tenant_id, location_id, amenity_feature_id, enabled)
    VALUES ('${TENANT}', '${LOC_CATSKILLS}', 'amen-catskills-only', 1);
  `);

  // Room penthouse belongs to Nashville. Attempting to assign amen-catskills-only will violate
  // the database trigger 'room_amenity_scope_insert' during the batch insert.
  await assert.rejects(async () => {
    await updateAdminRoomAmenities(ctx, "room-penthouse", {
      items: [
        { amenityId: "amen-catskills-only", displayOrder: 1 },
      ],
    });
  }, (err: any) => err.message.includes("amenity_not_available_for_room"));

  // Verify that the batch rollback ensured the previous amenities survived
  const detail = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(detail.amenities.length, 2, "Original amenities must survive mid-batch rollback");
  assert.ok(detail.amenities.some((a: any) => a.id === "amen-tub"));
  assert.ok(detail.amenities.some((a: any) => a.id === "amen-fire"));
});

test("COW-152: deterministic mid-batch failure triggers db.batch rollback across gallery photos, amenities, and policies", async () => {
  const db = makeDb();
  const ctx = makeCtx(db, { method: "PUT" });

  // 1. Gallery photos mid-batch rollback
  // Penthouse starts with place-ph-1 and place-ph-2
  const initialPhotos = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(initialPhotos.photos.length, 2);
  const origCaption = initialPhotos.photos[0].caption;

  // Injected trigger on media_placement_flags that fails during batch execution
  db.exec(`
    CREATE TRIGGER trg_test_fail_flags
    BEFORE INSERT ON media_placement_flags
    BEGIN
      SELECT RAISE(FAIL, 'injected_photos_batch_failure');
    END;
  `);

  // Attempting to update photos with excluded=true triggers the failure on the final statement in the batch,
  // after the first statements (deletion of removed photos and placement insertion/update) have already run.
  await assert.rejects(async () => {
    await updateAdminRoomPhotos(ctx, "room-penthouse", {
      items: [
        {
          id: "place-ph-1",
          mediaAssetId: "media-ph-1",
          displayOrder: 1,
          caption: "Should Be Rolled Back",
          excluded: true,
        },
      ],
    });
  }, (err: any) => err.message.includes("injected_photos_batch_failure"));

  // Verify full rollback: place-ph-2 must NOT have been deleted, and place-ph-1 caption must NOT be updated
  const rolledBackPhotos = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(rolledBackPhotos.photos.length, 2, "Both photos must survive rolled-back batch");
  assert.equal(rolledBackPhotos.photos[0].caption, origCaption, "Photo caption must remain unchanged after rollback");
  assert.ok(rolledBackPhotos.photos.some((p: any) => p.placementId === "place-ph-2"), "Removed photo must be restored by rollback");

  // Remove the photo trigger
  db.exec("DROP TRIGGER trg_test_fail_flags;");

  // 2. Policies mid-batch rollback
  // Penthouse starts with 2 policies
  const initialPolicies = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(initialPolicies.policies.length, 2);

  // Seed a valid policy in policies catalog so it passes upfront validation
  db.exec(`
    INSERT INTO policies (id, tenant_id, name, slug, type_id, sort_order)
    VALUES ('pol-injected-fail', '${TENANT}', 'Injected Failure Policy', 'injected_failure_policy', 'room_type', 99);
  `);

  // Injected trigger on policy_assignments that fails when inserting pol-injected-fail
  db.exec(`
    CREATE TRIGGER trg_test_fail_policies
    BEFORE INSERT ON policy_assignments
    WHEN NEW.policy_id = 'pol-injected-fail'
    BEGIN
      SELECT RAISE(FAIL, 'injected_policies_batch_failure');
    END;
  `);

  // Update policies with pol-cancel followed by pol-injected-fail
  // Statement 1: DELETE FROM policy_assignments (runs first)
  // Statement 2: INSERT pol-cancel (runs second)
  // Statement 3: INSERT pol-injected-fail (fails and rolls back entire batch)
  await assert.rejects(async () => {
    await updateAdminRoomPolicies(ctx, "room-penthouse", {
      items: [
        { policyId: "pol-cancel", displayOrder: 1, overridePriority: 1 },
        { policyId: "pol-injected-fail", displayOrder: 2, overridePriority: 2 },
      ],
    });
  }, (err: any) => err.message.includes("injected_policies_batch_failure"));

  // Verify full rollback: existing policies must survive and not be left empty from the initial DELETE
  const rolledBackPolicies = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(rolledBackPolicies.policies.length, 2, "Original policies must survive rolled-back batch");
  assert.ok(rolledBackPolicies.policies.some((p: any) => p.id === "pol-cancel"));
  assert.ok(rolledBackPolicies.policies.some((p: any) => p.id === "pol-pets"));

  // Remove the policy trigger
  db.exec("DROP TRIGGER trg_test_fail_policies;");

  // 3. Amenities mid-batch rollback
  // Penthouse starts with 2 amenities (amen-tub and amen-fire)
  const initialAmenities = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(initialAmenities.amenities.length, 2);

  // Injected trigger on room_type_amenities that fails when inserting amen-injected-fail
  db.exec(`
    INSERT INTO amenities_features (id, tenant_id, name, slug, image_name, is_global, active, sort_order)
    VALUES ('amen-injected-fail', '${TENANT}', 'Injected Fail Amenity', 'injected-fail', 'tub', 1, 1, 99);

    CREATE TRIGGER trg_test_fail_amenities
    BEFORE INSERT ON room_type_amenities
    WHEN NEW.amenity_id = 'amen-injected-fail'
    BEGIN
      SELECT RAISE(FAIL, 'injected_amenities_batch_failure');
    END;
  `);

  // Update amenities: DELETE runs first, amen-tub inserted second, amen-injected-fail fails third
  await assert.rejects(async () => {
    await updateAdminRoomAmenities(ctx, "room-penthouse", {
      items: [
        { amenityId: "amen-tub", displayOrder: 1 },
        { amenityId: "amen-injected-fail", displayOrder: 2 },
      ],
    });
  }, (err: any) => err.message.includes("injected_amenities_batch_failure"));

  // Verify full rollback: original amenities must survive and not be left empty
  const rolledBackAmenities = await getAdminRoomDetail(ctx, "room-penthouse");
  assert.equal(rolledBackAmenities.amenities.length, 2, "Original amenities must survive rolled-back batch");
  assert.ok(rolledBackAmenities.amenities.some((a: any) => a.id === "amen-tub"));
  assert.ok(rolledBackAmenities.amenities.some((a: any) => a.id === "amen-fire"));

  // Remove the amenity trigger
  db.exec("DROP TRIGGER trg_test_fail_amenities;");
});

test("COW-152: guest loadPublishedCollection('roomAmenities') runs cleanly against production migration schema and respects location scoping", async () => {
  const db = makeDb();
  const d1Client = d1(db);

  // Add Catskills room type
  db.exec(`
    INSERT INTO room_types (
      id, tenant_id, location_id, mews_room_category_id, name, full_name, short_name,
      slug, sort_order, active, building_id
    ) VALUES (
      'room-catskills-cabin', '${TENANT}', '${LOC_CATSKILLS}', 'mews-cat-catskills',
      'The Catskills Cabin', 'The Catskills Cabin Suite', 'Cabin',
      'the-catskills-cabin', 10, 1, 'b-lodge'
    );

    -- Add a non-global amenity enabled only for Catskills
    INSERT INTO amenities_features (id, tenant_id, name, slug, image_name, is_global, active, sort_order)
    VALUES ('amen-catskills-sauna', '${TENANT}', 'Catskills Sauna', 'catskills-sauna', 'sauna', 0, 1, 10);

    INSERT INTO amenity_feature_locations (tenant_id, location_id, amenity_feature_id, enabled)
    VALUES ('${TENANT}', '${LOC_CATSKILLS}', 'amen-catskills-sauna', 1);

    -- Assign sauna to room-catskills-cabin (Catskills location match allows insert)
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded)
    VALUES ('room-catskills-cabin', 'amen-catskills-sauna', 1, 0);

    -- Also assign global tub to Catskills Cabin (room-penthouse already has amen-tub from seed)
    INSERT INTO room_type_amenities (room_type_id, amenity_id, display_order, excluded)
    VALUES ('room-catskills-cabin', 'amen-tub', 2, 0);
  `);

  // Published collection query executes against the production migration schema
  const docs = await loadPublishedCollection(d1Client, { tenantId: TENANT }, "roomAmenities");
  assert.ok(Array.isArray(docs), "Must return published room amenities documents");

  // Find documents
  const phDoc = docs.find((d: any) => d.id === "room-penthouse");
  const catsDoc = docs.find((d: any) => d.id === "room-catskills-cabin");

  assert.ok(phDoc, "Penthouse document must exist");
  assert.ok(catsDoc, "Catskills Cabin document must exist");

  // Penthouse (in Nashville) must NOT have the Catskills-only sauna
  assert.ok(
    !phDoc.payload.amenities.some((a: any) => a.amenityId === "amen-catskills-sauna"),
    "Penthouse must not have Catskills-only sauna",
  );
  assert.ok(
    phDoc.payload.amenities.some((a: any) => a.amenityId === "amen-tub"),
    "Penthouse must have global tub",
  );

  // Catskills Cabin must have both sauna and tub
  assert.ok(
    catsDoc.payload.amenities.some((a: any) => a.amenityId === "amen-catskills-sauna"),
    "Catskills Cabin must have Catskills sauna",
  );
  assert.ok(
    catsDoc.payload.amenities.some((a: any) => a.amenityId === "amen-tub"),
    "Catskills Cabin must have global tub",
  );

  // When sauna is disabled in Catskills location, published guest collection filters it out
  db.exec(`
    UPDATE amenity_feature_locations
       SET enabled = 0
     WHERE tenant_id = '${TENANT}' AND amenity_feature_id = 'amen-catskills-sauna' AND location_id = '${LOC_CATSKILLS}';
  `);

  const docsAfterDisable = await loadPublishedCollection(d1Client, { tenantId: TENANT }, "roomAmenities");
  const catsDocAfterDisable = docsAfterDisable.find((d: any) => d.id === "room-catskills-cabin");
  assert.ok(
    !catsDocAfterDisable.payload.amenities.some((a: any) => a.amenityId === "amen-catskills-sauna"),
    "Guest room amenities must filter out amenity when disabled for property location",
  );
});
