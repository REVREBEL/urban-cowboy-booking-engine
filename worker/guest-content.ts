/** Canonical D1 readers for guest editorial routes. */
import { z } from "zod";
import type { BookingLocationCms, BookingLocationCmsMap, BookingLocationFeatureCms } from "../src/types/location-cms.ts";
import type { BuildingCms, BuildingCmsGroups, BuildingCmsMap, BuildingPolicyCms } from "../src/types/building-cms.ts";
import type { RoomTypeGroupKey } from "../src/types/accommodations.ts";
import type { GuestRoomContent, RoomTypeCmsDescriptionMap, RoomTypeCmsReviewMap } from "../src/types/room-type-cms.ts";
import { type CmsPhotoHotspotMapByRoom } from "../src/types/photo-hotspot-cms.ts";
import { json, propertiesForEnv, type Env } from "./mews/_lib.ts";
import { loadGuestAppCopyItems, resolvePropertyLocationId } from "./app-copy.ts";
import { engineOptionState } from "./engine-options.ts";
import { ENABLE_FEATURE_SECTION_KEY } from "../src/shared/engine-options.ts";
import { FEATURE_SECTION_SLOTS } from "../src/types/app-copy.ts";
import { guestScopeFailure, resolveGuestScope } from "./guest-scope.ts";
import { loadSiteSettingsFromD1 } from "./property-settings.ts";
import {
  listPublishedRoomTypes,
  listScopedContentItems,
  listScopedLocations,
  publishedLocationIds,
  resolveMediaMetadataTable,
  type TenantScope,
} from "./d1.ts";
import { applyPublishedAmenities } from "./published-amenities.ts";
import { applyPublishedGalleries } from "./published-galleries.ts";
import { applyPublishedHotspots } from "./published-hotspots.ts";

type GuestCtx = { request: Request; env: Env };
const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";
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

function fail(error: string, status = 503): Response {
  return new Response(JSON.stringify({ error }), { status, headers: JSON_HEADERS });
}

function tenantId(env: Env): string {
  return env.TENANT_ID?.trim() || "urban-cowboy";
}

function scopeError(error: unknown): Response {
  const scopeFailure = guestScopeFailure(error);
  if (scopeFailure) return fail(scopeFailure.error, scopeFailure.status);
  console.warn("[guest-content] D1 read failed", error instanceof Error ? error.message : error);
  return fail("d1_read_failed");
}

const GROUP_BY_SLUG: Readonly<Record<string, RoomTypeGroupKey>> = {
  "alpine-haus": "alpine", "walden-haus": "walden", "the-lodge": "lodge",
  "forest-house": "forest-house", "the-cabin": "cabin", chalet: "chalet",
  "opas-cabin": "opas", "slide-mountain-haus": "slide-mountain",
  "mountain-view-haus": "mountain-view",
};
const GROUP_KEYS = new Set<string>(Object.values(GROUP_BY_SLUG));

function groupBuildings(items: BuildingCms[]): { buildings: BuildingCmsMap; buildingGroups: BuildingCmsGroups } {
  const buildingGroups: BuildingCmsGroups = {};
  for (const item of items) (buildingGroups[item.groupKey] ??= []).push(item);
  const buildings: BuildingCmsMap = {};
  for (const [key, list] of Object.entries(buildingGroups) as [RoomTypeGroupKey, BuildingCms[]][]) {
    if (list.length) buildings[key] = list[0];
  }
  return { buildings, buildingGroups };
}

export async function locationsRead(ctx: GuestCtx): Promise<Response> {
  if (!ctx.env.DB) return fail("d1_not_configured");
  try {
    const requestScopeResult = await resolveGuestScope(ctx.request, ctx.env);
    const tenant = requestScopeResult.tenantId;
    const url = new URL(ctx.request.url);
    const requestedProperty = url.searchParams.get("property");
    const ids = await publishedLocationIds(ctx.env.DB, { tenantId: tenant });
    const locations = await listScopedLocations(ctx.env.DB, { tenantId: tenant });
    const result: BookingLocationCmsMap = {};
    const properties = propertiesForEnv(ctx.env).filter(
      (property) => requestedProperty === null || property.key === requestedProperty,
    );
    const featureState = await engineOptionState(ctx.env.DB, tenant, ENABLE_FEATURE_SECTION_KEY);
    const featureSectionEnabled = featureState.enabled && featureState.value === true;
    for (const property of properties) {
      const locationId = await resolvePropertyLocationId(ctx.env.DB, ctx.env, tenant, property.key);
      if (!locationId) {
        if (requestScopeResult.locationId) continue;
        return fail("d1_content_incomplete");
      }
      if (requestScopeResult.locationId && requestScopeResult.locationId !== locationId) continue;
      const location = locations.find((row) => row.id === locationId);
      if (!location || !ids.has(location.id)) return fail("d1_content_incomplete");
      const scope = { tenantId: tenant, locationId: location.id };
      const settings = await loadSiteSettingsFromD1(ctx.env.DB, scope);
      if (!settings) return fail("d1_content_incomplete");
      const metadataTable = await resolveMediaMetadataTable(ctx.env.DB);
      const placements = await ctx.env.DB.prepare(
        `SELECT p.placement_type,p.display_order,COALESCE(v.squarespace_url,a.squarespace_url) AS source_url
           FROM media_placements p JOIN media_assets a ON a.id=p.media_asset_id AND a.tenant_id=p.tenant_id AND a.kind='image'
           LEFT JOIN ${metadataTable} md ON md.media_asset_id=a.id AND md.tenant_id=a.tenant_id
           LEFT JOIN media_versions v ON v.id=md.current_version_id AND v.media_asset_id=a.id
          WHERE p.tenant_id=?1 AND p.target_table='locations' AND p.target_id=?2
            AND p.placement_type IN ('icon','hero') AND COALESCE(md.status,'active')='active'
          ORDER BY p.placement_type,p.display_order,p.id`,
      ).bind(tenant, location.id).all<{ placement_type: string; display_order: number; source_url: string | null }>();

      const featuresByPosition = new Map<number, BookingLocationFeatureCms>();
      if (featureSectionEnabled) {
        // Effective Wordsmith copy (system -> tenant -> property overrides) is
        // the canonical feature content for each slot.
        const copyItems = await loadGuestAppCopyItems(ctx.env.DB, tenant, location.id);
        const copyByKey = new Map(copyItems.map((item) => [item.copyKey, item]));
        for (const slot of FEATURE_SECTION_SLOTS) {
          const headline = text(copyByKey.get(slot.headline)?.text);
          const paragraph = text(copyByKey.get(slot.paragraph)?.text);
          if (!headline || !paragraph) continue;
          featuresByPosition.set(slot.index, {
            iconUrl: safeIconUrl(copyByKey.get(slot.icon)?.iconPath),
            headline,
            paragraph,
          });
        }

        if (featuresByPosition.size < FEATURE_SECTION_SLOTS.length) {
          // Legacy COW-150 editorial items fill only the slots Wordsmith did not.
          const linked = await ctx.env.DB.prepare(
            `SELECT csi.content_item_id
               FROM content_sections cs JOIN content_section_items csi
                 ON csi.tenant_id=cs.tenant_id AND csi.location_id=cs.location_id AND csi.section_id=cs.id
              WHERE cs.tenant_id=?1 AND cs.location_id=?2 AND cs.settings_content_id=?3
                AND cs.settings_kind='site_settings'`,
          ).bind(tenant, location.id, settings.itemId).all<{ content_item_id: string }>();
          const linkedIds = new Set((linked.results ?? []).map((row) => row.content_item_id));
          const featureItems = await listScopedContentItems(ctx.env.DB, scope, "location_feature");
          const legacyPositions = new Set<number>();
          for (const item of featureItems.filter((row) => linkedIds.has(row.id)).sort((a, b) => a.slug.localeCompare(b.slug))) {
            const revision = await ctx.env.DB.prepare(
              "SELECT cr.payload_json FROM content_items ci JOIN content_revisions cr ON cr.id=ci.current_revision_id WHERE ci.tenant_id=?1 AND ci.id=?2 AND ci.location_id=?3 AND ci.status='published'",
            ).bind(tenant, item.id, location.id).first<{ payload_json: string }>();
            if (!revision) return fail("d1_content_incomplete");
            const payload = JSON.parse(revision.payload_json) as Record<string, unknown>;
            const slugMatch = /^feature-([1-3])$/.exec(item.slug);
            const slugPosition = slugMatch ? Number(slugMatch[1]) : Number.NaN;
            const position = typeof payload.displayOrder === "number" && Number.isInteger(payload.displayOrder)
              ? payload.displayOrder
              : slugPosition;
            if (!Number.isInteger(position) || position < 1 || position > 3 || legacyPositions.has(position)) {
              return fail("d1_content_incomplete");
            }
            legacyPositions.add(position);
            if (featuresByPosition.has(position)) continue;
            const headline = text(payload.headline);
            const paragraph = text(payload.paragraph);
            if (!headline || !paragraph) return fail("d1_content_incomplete");
            featuresByPosition.set(position, { iconUrl: null, headline, paragraph });
          }
        }

        for (const slot of FEATURE_SECTION_SLOTS) {
          if (!featuresByPosition.has(slot.index)) return fail("d1_content_incomplete");
        }
      }

      let heroImageUrl: string | null = null;
      for (const placement of placements.results ?? []) {
        const url = safeUrl(placement.source_url);
        if (placement.placement_type === "hero" && !heroImageUrl) heroImageUrl = url;
        if (placement.placement_type === "icon" && placement.display_order >= 0 && placement.display_order < 3) {
          const current = featuresByPosition.get(placement.display_order + 1);
          if (current && !current.iconUrl) current.iconUrl = url;
        }
      }
      const full = await ctx.env.DB.prepare(
        "SELECT full_name,city,state,privacy_policy,terms_conditions,accessibility FROM locations WHERE tenant_id=?1 AND id=?2",
      ).bind(tenant, location.id).first<Record<string, unknown>>();
      if (!full) return fail("d1_read_failed");
      result[property.key] = {
        id: location.id,
        fullLocationName: text(full.full_name) || location.name,
        productionLayout: settings.settings.productionLayout,
        demoLayout: settings.settings.demoLayout,
        enableDemoEngine: settings.settings.enableDemoEngine,
        enableEventDatesQuickSelection: settings.settings.enableEventDatesQuickSelection,
        featureSectionEnabled,
        features: [...featuresByPosition.entries()].sort(([a], [b]) => a - b).map(([, value]) => value),
        heroImageUrl,
        city: text(full.city) || null,
        state: text(full.state) || null,
        privacyPolicyUrl: safeUrl(full.privacy_policy),
        termsConditionsUrl: safeUrl(full.terms_conditions),
        accessibilityUrl: safeUrl(full.accessibility),
      };
    }
    if (Object.keys(result).length === 0) return fail(requestScopeResult.locationId ? "property_not_found" : "d1_content_incomplete", requestScopeResult.locationId ? 404 : 503);
    return new Response(JSON.stringify({ locations: result, generatedAt: new Date().toISOString(), stale: false }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60", "X-Content-Source": "d1" },
    });
  } catch (error) {
    return scopeError(error);
  }
}

const buildingRowSchema = z.object({
  id: z.string().min(1), slug: z.string().nullable(), name: z.string(),
  subheadline: z.string().nullable(), short_description: z.string().nullable(),
  long_description: z.string().nullable(), feature_benefits: z.string().nullable(),
});

export async function buildingsRead(ctx: GuestCtx): Promise<Response> {
  if (!ctx.env.DB) return fail("d1_not_configured");
  try {
    const scope = await resolveGuestScope(ctx.request, ctx.env);
    const buildingQuery = scope.locationId
      ? `SELECT id,slug,name,subheadline,short_description,long_description,feature_benefits
           FROM buildings WHERE tenant_id=?1 AND status='published' AND (location_id=?2 OR location_id IS NULL)
          ORDER BY sort_order,name,id`
      : `SELECT id,slug,name,subheadline,short_description,long_description,feature_benefits
           FROM buildings WHERE tenant_id=?1 AND status='published' ORDER BY sort_order,name,id`;
    const query = ctx.env.DB.prepare(buildingQuery).bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]));
    const buildingRows = (await query.all()).results ?? [];
    if (buildingRows.length === 0) return fail("d1_content_incomplete");
    const rows = buildingRows.map((row) => buildingRowSchema.safeParse(row));
    const junctionQuery = scope.locationId
      ? `SELECT rtb.building_id,rtb.group_id FROM room_type_group_buildings rtb
           JOIN buildings b ON b.id=rtb.building_id AND b.tenant_id=rtb.tenant_id
          WHERE rtb.tenant_id=?1 AND (b.location_id=?2 OR b.location_id IS NULL) ORDER BY rtb.building_id,rtb.group_id`
      : "SELECT building_id,group_id FROM room_type_group_buildings WHERE tenant_id=?1 ORDER BY building_id,group_id";
    const junctions = (await ctx.env.DB.prepare(junctionQuery).bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId])).all<{ building_id: string; group_id: string }>()).results ?? [];
    const groupsByBuilding = new Map<string, Set<RoomTypeGroupKey>>();
    for (const row of junctions) {
      if (!GROUP_KEYS.has(row.group_id)) continue;
      const values = groupsByBuilding.get(row.building_id) ?? new Set<RoomTypeGroupKey>();
      values.add(row.group_id as RoomTypeGroupKey);
      groupsByBuilding.set(row.building_id, values);
    }
    const metadataTable = await resolveMediaMetadataTable(ctx.env.DB);
    const mediaQuery = scope.locationId
      ? `SELECT p.target_id,p.placement_type,p.display_order,COALESCE(v.squarespace_url,a.squarespace_url) AS source_url
           FROM media_placements p JOIN media_assets a ON a.id=p.media_asset_id AND a.tenant_id=p.tenant_id AND a.kind='image'
           LEFT JOIN ${metadataTable} md ON md.media_asset_id=a.id AND md.tenant_id=a.tenant_id
           LEFT JOIN media_versions v ON v.id=md.current_version_id AND v.media_asset_id=a.id
          WHERE p.tenant_id=?1 AND p.target_table='buildings' AND p.placement_type IN ('hero','gallery','icon')
            AND COALESCE(md.status,'active')='active' AND (a.location_id=?2 OR a.location_id IS NULL)
          ORDER BY p.target_id,p.placement_type,p.display_order,p.id`
      : `SELECT p.target_id,p.placement_type,p.display_order,COALESCE(v.squarespace_url,a.squarespace_url) AS source_url
           FROM media_placements p JOIN media_assets a ON a.id=p.media_asset_id AND a.tenant_id=p.tenant_id AND a.kind='image'
           LEFT JOIN ${metadataTable} md ON md.media_asset_id=a.id AND md.tenant_id=a.tenant_id
           LEFT JOIN media_versions v ON v.id=md.current_version_id AND v.media_asset_id=a.id
          WHERE p.tenant_id=?1 AND p.target_table='buildings' AND p.placement_type IN ('hero','gallery','icon')
            AND COALESCE(md.status,'active')='active'
          ORDER BY p.target_id,p.placement_type,p.display_order,p.id`;
    const mediaRows = (await ctx.env.DB.prepare(mediaQuery).bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId])).all<{ target_id: string; placement_type: string; source_url: string | null }>()).results ?? [];
    const media = new Map<string, { hero: string | null; gallery: string[]; icon: string | null }>();
    for (const row of mediaRows) {
      const url = safeUrl(row.source_url);
      if (!url) continue;
      const entry = media.get(row.target_id) ?? { hero: null, gallery: [], icon: null };
      if (row.placement_type === "hero" && !entry.hero) entry.hero = url;
      else if (row.placement_type === "gallery" && !entry.gallery.includes(url)) entry.gallery.push(url);
      else if (row.placement_type === "icon" && !entry.icon) entry.icon = url;
      media.set(row.target_id, entry);
    }
    const policyQuery = scope.locationId
      ? `SELECT rt.building_id,p.id AS policy_id,p.name,p.slug FROM room_types rt
            LEFT JOIN room_type_publications rp ON rp.tenant_id=rt.tenant_id AND rp.room_type_id=rt.id
           JOIN policy_assignments pa ON pa.tenant_id=rt.tenant_id AND pa.room_type_id=rt.id AND pa.policy_type_id='room_type'
           JOIN policies p ON p.tenant_id=pa.tenant_id AND p.id=pa.policy_id
           WHERE rt.tenant_id=?1 AND rt.location_id=?2 AND rt.building_id IS NOT NULL
             AND (rp.room_type_id IS NULL OR rp.status='published') AND p.active=1
             AND pa.enabled=1 AND pa.member_only=0
             AND (pa.booking_start_date IS NULL OR pa.booking_start_date<date('now')
               OR (pa.booking_start_date=date('now') AND (pa.booking_start_time IS NULL OR pa.booking_start_time<=time('now'))))
             AND (pa.booking_end_date IS NULL OR pa.booking_end_date>date('now')
               OR (pa.booking_end_date=date('now') AND (pa.booking_end_time IS NULL OR pa.booking_end_time>=time('now'))))
           ORDER BY rt.building_id,pa.display_order,p.name,p.id`
      : `SELECT rt.building_id,p.id AS policy_id,p.name,p.slug FROM room_types rt
            LEFT JOIN room_type_publications rp ON rp.tenant_id=rt.tenant_id AND rp.room_type_id=rt.id
           JOIN policy_assignments pa ON pa.tenant_id=rt.tenant_id AND pa.room_type_id=rt.id AND pa.policy_type_id='room_type'
           JOIN policies p ON p.tenant_id=pa.tenant_id AND p.id=pa.policy_id
           WHERE rt.tenant_id=?1 AND rt.building_id IS NOT NULL
             AND (rp.room_type_id IS NULL OR rp.status='published') AND p.active=1 AND pa.enabled=1 AND pa.member_only=0
             AND (pa.booking_start_date IS NULL OR pa.booking_start_date<date('now')
               OR (pa.booking_start_date=date('now') AND (pa.booking_start_time IS NULL OR pa.booking_start_time<=time('now'))))
             AND (pa.booking_end_date IS NULL OR pa.booking_end_date>date('now')
               OR (pa.booking_end_date=date('now') AND (pa.booking_end_time IS NULL OR pa.booking_end_time>=time('now'))))
           ORDER BY rt.building_id,pa.display_order,p.name,p.id`;
    const policyRows = (await ctx.env.DB.prepare(policyQuery).bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId])).all<{ building_id: string; policy_id: string; name: string; slug: string | null }>()).results ?? [];
    const policies = new Map<string, BuildingPolicyCms[]>();
    for (const row of policyRows) {
      const list = policies.get(row.building_id) ?? [];
      if (!list.some((item) => item.id === row.policy_id)) list.push({ id: row.policy_id, name: row.name, slug: row.slug });
      policies.set(row.building_id, list);
    }
    const all: BuildingCms[] = [];
    for (const parsed of rows) {
      if (!parsed.success) return fail("d1_content_incomplete");
      const row = parsed.data;
      const slug = text(row.slug);
      const name = text(row.name);
      const keys = groupsByBuilding.get(row.id);
      const groupKeys = keys?.size ? [...keys] : GROUP_BY_SLUG[slug] ? [GROUP_BY_SLUG[slug]] : [];
      if (!slug || !name || !groupKeys.length) return fail("d1_content_incomplete");
      const benefits = text(row.feature_benefits);
      const longDescription = text(row.long_description);
      const shortDescription = text(row.short_description) || (
        benefits && longDescription.endsWith(benefits) ? longDescription.slice(0, -benefits.length).trim() : longDescription
      );
      const pictures = media.get(row.id) ?? { hero: null, gallery: [], icon: null };
      for (const groupKey of groupKeys) all.push({
        id: row.id, groupKey, name, slug,
        subheading: text(row.subheadline) || null,
        shortDescription: shortDescription || null,
        featureBenefits: benefits || null,
        heroImageUrl: pictures.hero,
        galleryImages: pictures.gallery,
        iconUrl: pictures.icon,
        policy: policies.get(row.id) ?? [],
      });
    }
    const grouped = groupBuildings(all);
    return new Response(JSON.stringify({ ...grouped, generatedAt: new Date().toISOString(), stale: false }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300", "X-Content-Source": "d1" },
    });
  } catch (error) {
    return scopeError(error);
  }
}

export async function roomTypeReviewsRead(ctx: GuestCtx): Promise<Response> {
  if (!ctx.env.DB) return fail("d1_not_configured");
  try {
    const scope = await resolveGuestScope(ctx.request, ctx.env);
    const publishedRooms = await listPublishedRoomTypes(ctx.env.DB, scope);
    if (publishedRooms.length === 0) return fail("d1_content_incomplete");
    const canonicalIds = new Set(publishedRooms.map((room) => room.id));
    const roomIds = publishedRooms.map((room) => room.id);
    const descriptionRows = (await ctx.env.DB.prepare(
      `SELECT id,short_description,long_description FROM room_types
        WHERE tenant_id=?1 AND id IN (${roomIds.map((_, index) => `?${index + 2}`).join(",")})`,
    ).bind(scope.tenantId, ...roomIds).all<{
      id: string; short_description: string | null; long_description: string | null;
    }>()).results ?? [];
    const descriptionsById = new Map(descriptionRows.map((row) => [row.id, row]));
    const descriptions: RoomTypeCmsDescriptionMap = {};
    for (const room of publishedRooms) {
      const row = descriptionsById.get(room.id);
      if (!row) return fail("d1_content_incomplete");
      const shortDescription = text(row.short_description) || null;
      const longDescription = text(row.long_description) || null;
      if (shortDescription || longDescription) {
        descriptions[room.mewsRoomCategoryId] = { roomTypeId: room.mewsRoomCategoryId, shortDescription, longDescription };
      }
    }
    const reviewQuery = scope.locationId
      ? `SELECT r.id,r.room_type_id,r.review,r.review_source,r.review_url,r.review_date,r.reviewer_name_or_handle,
                rs.name AS source,rt.mews_room_category_id
           FROM room_type_reviews r
           JOIN room_types rt ON rt.id=r.room_type_id AND rt.tenant_id=r.tenant_id
            LEFT JOIN review_sources rs ON rs.tenant_id=r.tenant_id AND rs.id=r.review_source
          WHERE r.tenant_id=?1 AND rt.location_id=?2 AND r.status='published'
          ORDER BY r.updated_at DESC,r.created_at DESC,r.id`
      : `SELECT r.id,r.room_type_id,r.review,r.review_source,r.review_url,r.review_date,r.reviewer_name_or_handle,
                rs.name AS source,rt.mews_room_category_id
           FROM room_type_reviews r
           JOIN room_types rt ON rt.id=r.room_type_id AND rt.tenant_id=r.tenant_id
            LEFT JOIN review_sources rs ON rs.tenant_id=r.tenant_id AND rs.id=r.review_source
          WHERE r.tenant_id=?1 AND r.status='published'
          ORDER BY r.updated_at DESC,r.created_at DESC,r.id`;
    const reviewRows = (await ctx.env.DB.prepare(reviewQuery).bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId])).all<Record<string, unknown>>()).results ?? [];
    const reviews: RoomTypeCmsReviewMap = {};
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

    let payload: GuestRoomContent = {
      fetchedAt: Date.now(), reviews, descriptions, galleries: {}, amenities: {}, hotspots: {},
    };
    let overlayError: "d1_content_incomplete" | "d1_read_failed" | null = null;
    const onReadError = (error: unknown) => {
      overlayError = error instanceof Error && error.message === "d1_content_incomplete"
        ? "d1_content_incomplete"
        : "d1_read_failed";
    };
    payload = await applyPublishedAmenities(ctx.env, scope.tenantId, payload, onReadError);
    payload = await applyPublishedGalleries(ctx.env, scope.tenantId, payload, onReadError);
    payload = await applyPublishedHotspots(ctx.env, scope.tenantId, payload, onReadError);
    if (overlayError) return fail(overlayError);
    const allowedMewsIds = new Set(publishedRooms.map((room) => room.mewsRoomCategoryId));
    const allowedRoomIds = new Set(publishedRooms.map((room) => room.id));
    payload = {
      ...payload,
      reviews: Object.fromEntries(Object.entries(payload.reviews).filter(([id]) => allowedMewsIds.has(id))),
      descriptions: Object.fromEntries(Object.entries(payload.descriptions).filter(([id]) => allowedMewsIds.has(id))),
      galleries: Object.fromEntries(Object.entries(payload.galleries).filter(([id]) => allowedMewsIds.has(id))),
      amenities: Object.fromEntries(Object.entries(payload.amenities).filter(([id]) => allowedMewsIds.has(id))),
      hotspots: {},
      hotspotsByRoom: Object.fromEntries(
        Object.entries(payload.hotspotsByRoom ?? {}).filter(([roomId]) => allowedRoomIds.has(roomId)),
      ),
    };
    const hotspotsByRoom: CmsPhotoHotspotMapByRoom = payload.hotspotsByRoom ?? {};
    const hotspotSourceCount = Object.values(hotspotsByRoom).reduce(
      (total, byPhoto) => total + Object.values(byPhoto).reduce((count, items) => count + items.length, 0), 0,
    );
    return new Response(JSON.stringify({
      reviews: payload.reviews,
      descriptions: payload.descriptions,
      galleries: payload.galleries,
      amenities: payload.amenities,
      hotspots: payload.hotspots,
      hotspotsByRoom: payload.hotspotsByRoom ?? null,
      hotspotSourceCount,
      generatedAt: new Date(payload.fetchedAt).toISOString(),
      stale: false,
      amenitySource: "d1-published",
    }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300", "X-Content-Source": "d1" },
    });
  } catch (error) {
    return scopeError(error);
  }
}

export async function studioConfigRead(ctx: GuestCtx): Promise<Response> {
  const url = new URL(ctx.request.url);
  if (!ctx.env.DB) return fail("d1_not_configured");
  if (!url.searchParams.has("property")) url.searchParams.set("property", "hotel");
  const property = url.searchParams.get("property")?.trim() ?? "";
  try {
    const scope = await resolveGuestScope(new Request(url, ctx.request), ctx.env);
    const settings = await loadSiteSettingsFromD1(ctx.env.DB, scope);
    if (!settings) return fail("d1_content_incomplete");
    return json({
      enabled: settings.settings.enableDemoEngine,
      property,
      demoLayout: settings.settings.demoLayout,
    }, 200, "no-store");
  } catch (error) {
    const scopeFailure = guestScopeFailure(error);
    if (scopeFailure) return fail(scopeFailure.error, scopeFailure.status);
    return fail("d1_read_failed");
  }
}

