import type {
  BuildingCms,
  BuildingCmsGroups,
  BuildingCmsMap,
  BuildingPolicyCms,
} from "../../src/types/building-cms.ts";
import type { RoomTypeGroupKey } from "../../src/types/accommodations.ts";
import { json, type Env } from "../mews/_lib.ts";
import { routeContentSource } from "../content-source.ts";
import { z } from "zod";

interface WebflowCollectionItem {
  id?: unknown;
  isArchived?: unknown;
  isDraft?: unknown;
  fieldData?: Record<string, unknown>;
}

interface WebflowItemsResponse {
  items?: WebflowCollectionItem[];
}

interface CachedBuildingPayload {
  fetchedAt: number;
  buildings: BuildingCmsMap;
  buildingGroups: BuildingCmsGroups;
}

/** Group the full set of published buildings by guest-facing group key.
 * `buildingGroups` preserves every D02 association; `buildings` keeps the
 * legacy single-building-per-group shape (first by caller order, typically
 * sort_order) for existing consumers. No association is silently dropped. */
function groupBuildings(all: readonly BuildingCms[]): {
  buildings: BuildingCmsMap;
  buildingGroups: BuildingCmsGroups;
} {
  const buildingGroups: BuildingCmsGroups = {};
  for (const building of all) {
    const list = buildingGroups[building.groupKey] ?? [];
    list.push(building);
    buildingGroups[building.groupKey] = list;
  }
  const buildings: BuildingCmsMap = {};
  for (const [groupKey, list] of Object.entries(buildingGroups) as [RoomTypeGroupKey, BuildingCms[]][]) {
    if (!list.length) continue;
    if (list.length > 1) {
      console.warn(`[buildings] group ${groupKey} has ${list.length} buildings; legacy selector keeps ${list[0].id}, all are in buildingGroups`);
    }
    buildings[groupKey] = list[0];
  }
  return { buildings, buildingGroups };
}

const WEBFLOW_CONTENT_API = "https://api-cdn.webflow.com/v2";
const WEBFLOW_TIMEOUT_MS = 8_000;
const CACHE_FRESH_MS = 6 * 60 * 60 * 1000;
const CACHE_TTL_SECONDS = 24 * 60 * 60;
const CACHE_KEY_PREFIX = "webflow:booking-buildings:v1";

const memoryCache = new Map<string, CachedBuildingPayload>();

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

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const referenceIds = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
const imageUrl = (value: unknown): string | null => {
  const candidate = typeof value === "string"
    ? value.trim()
    : value && typeof value === "object"
      ? text((value as { url?: unknown }).url)
      : "";
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" ? candidate : null;
  } catch { return null; }
};
const imageUrls = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.map(imageUrl).filter((url): url is string => Boolean(url)))]
  : [];

async function webflowGet<T>(env: Env, path: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WEBFLOW_TIMEOUT_MS);

  try {
    const response = await fetch(`${WEBFLOW_CONTENT_API}${path}`, {
      headers: {
        Authorization: `Bearer ${env.WEBFLOW_CMS_API_TOKEN}`,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`webflow_${response.status}`);
    return response.json<T>();
  } finally {
    clearTimeout(timeout);
  }
}

export function normalizePolicyItems(
  items: readonly WebflowCollectionItem[],
): Map<string, BuildingPolicyCms> {
  return new Map(
    items.flatMap((item) => {
      if (item.isArchived === true || item.isDraft === true) return [];
      const id = text(item.id);
      const fields = item.fieldData ?? {};
      const name = text(fields.name);
      if (!id || !name) return [];
      return [[id, { id, name, slug: text(fields.slug) || null }] as const];
    }),
  );
}

export function normalizeBuildingItem(
  item: WebflowCollectionItem,
  policiesById: ReadonlyMap<string, BuildingPolicyCms>,
): BuildingCms | null {
  if (item.isArchived === true || item.isDraft === true) return null;

  const fields = item.fieldData ?? {};
  const id = text(item.id);
  const slug = text(fields.slug);
  const name = text(fields.name);
  const groupKey = GROUP_BY_SLUG[slug];
  if (!id || !name || !slug || !groupKey) return null;

  const shortDescription = text(fields["short-description"]);
  const longDescription = text(fields["long-description"]);
  const featureBenefits = text(fields["feature-benefits"]);
  const fallbackDescription = featureBenefits && longDescription.endsWith(featureBenefits)
    ? longDescription.slice(0, -featureBenefits.length).trim()
    : longDescription;

  return {
    id,
    groupKey,
    name,
    slug,
    subheading: text(fields.subheadline) || null,
    shortDescription: shortDescription || fallbackDescription || null,
    featureBenefits: featureBenefits || null,
    heroImageUrl: imageUrl(fields["exterior-building-image"]),
    galleryImages: imageUrls(fields["multi-image"]),
    iconUrl: imageUrl(fields["svg-icon"]),
    policy: referenceIds(fields["policy-2"])
      .map((policyId) => policiesById.get(policyId))
      .filter((policy): policy is BuildingPolicyCms => Boolean(policy)),
  };
}

export function normalizeBuildings(
  buildingItems: readonly WebflowCollectionItem[],
  policyItems: readonly WebflowCollectionItem[],
): BuildingCmsMap {
  return normalizeBuildingsWithGroups(buildingItems, policyItems).buildings;
}

export function normalizeBuildingsWithGroups(
  buildingItems: readonly WebflowCollectionItem[],
  policyItems: readonly WebflowCollectionItem[],
): { buildings: BuildingCmsMap; buildingGroups: BuildingCmsGroups } {
  const policiesById = normalizePolicyItems(policyItems);
  const all: BuildingCms[] = [];

  for (const item of buildingItems) {
    const building = normalizeBuildingItem(item, policiesById);
    if (building) all.push(building);
  }
  return groupBuildings(all);
}

async function fetchPublishedBuildings(
  env: Env,
  buildingCollectionId: string,
  amenityCollectionId: string,
): Promise<CachedBuildingPayload> {
  const [buildingResponse, policyResponse] = await Promise.all([
    webflowGet<WebflowItemsResponse>(
      env,
      `/collections/${encodeURIComponent(buildingCollectionId)}/items/live?limit=100`,
    ),
    webflowGet<WebflowItemsResponse>(
      env,
      `/collections/${encodeURIComponent(amenityCollectionId)}/items/live?limit=100`,
    ),
  ]);

  const grouped = normalizeBuildingsWithGroups(
    buildingResponse.items ?? [],
    policyResponse.items ?? [],
  );
  return {
    fetchedAt: Date.now(),
    buildings: grouped.buildings,
    buildingGroups: grouped.buildingGroups,
  };
}

const cacheKey = (buildingCollectionId: string, amenityCollectionId: string) =>
  `${CACHE_KEY_PREFIX}:${buildingCollectionId}:${amenityCollectionId}`;

async function readCache(env: Env, key: string): Promise<CachedBuildingPayload | null> {
  if (env.WEBFLOW_CONTENT_CACHE) {
    try {
      const stored = await env.WEBFLOW_CONTENT_CACHE.get<CachedBuildingPayload>(key, "json");
      if (stored) {
        memoryCache.set(key, stored);
        return stored;
      }
    } catch (error) {
      console.warn("[webflow buildings] KV read failed", error instanceof Error ? error.message : "unknown");
    }
  }

  const stored = memoryCache.get(key);
  if (!stored) return null;
  if (stored.fetchedAt + CACHE_TTL_SECONDS * 1000 <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return stored;
}

async function writeCache(env: Env, key: string, payload: CachedBuildingPayload): Promise<void> {
  memoryCache.set(key, payload);
  if (!env.WEBFLOW_CONTENT_CACHE) return;
  try {
    await env.WEBFLOW_CONTENT_CACHE.put(key, JSON.stringify(payload), {
      expirationTtl: CACHE_TTL_SECONDS,
    });
  } catch (error) {
    console.warn("[webflow buildings] KV write failed", error instanceof Error ? error.message : "unknown");
  }
}

async function refresh(
  env: Env,
  buildingCollectionId: string,
  amenityCollectionId: string,
  key: string,
): Promise<CachedBuildingPayload> {
  const payload = await fetchPublishedBuildings(env, buildingCollectionId, amenityCollectionId);
  await writeCache(env, key, payload);
  return payload;
}

function response(payload: CachedBuildingPayload, stale: boolean): Response {
  return json(
    {
      buildings: payload.buildings,
      buildingGroups: payload.buildingGroups ?? {},
      generatedAt: new Date(payload.fetchedAt).toISOString(),
      stale,
    },
    200,
    "public, max-age=300",
  );
}

/** COW-150: D1 adapter for /api/content/buildings behind CONTENT_SOURCE_BUILDINGS=d1.
 * Published-only (`buildings.status='published'`). The guest-facing group key is
 * resolved junction-first from `room_type_group_buildings.group_id` (the
 * `room_type_groups.id` value, validated against the known group keys), falling
 * back to the legacy slug map with a warning — never silently dropped without a
 * log. `policy[]` resolves through room types in the building
 * (`room_types.building_id` → `policy_assignments` → `policies`); building-level
 * policy assignments are never read or written (BUILD-01, exception E-B3).
 * On any error — or when D1 has no published buildings yet — falls back to Webflow.
 */

const GROUP_KEYS = new Set<string>(Object.values(GROUP_BY_SLUG));

const publishedBuildingRowSchema = z.object({
  id: z.string().min(1),
  slug: z.string().nullable(),
  name: z.string(),
  subheadline: z.string().nullable(),
  short_description: z.string().nullable(),
  long_description: z.string().nullable(),
  feature_benefits: z.string().nullable(),
});

const buildingGroupRowSchema = z.object({
  building_id: z.string().min(1),
  group_id: z.string().min(1),
});

const buildingPolicyRowSchema = z.object({
  building_id: z.string().min(1),
  policy_id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().nullable(),
});

async function buildingsD1Handler({
  env,
}: {
  env: Env;
}): Promise<Response | null> {
  if (!env.DB) {
    console.warn("[buildings D1] DB binding missing");
    return null;
  }
  try {
    const tenantId = env.TENANT_ID?.trim() || "urban-cowboy";
    const db = env.DB;

    const buildingsResult = await db.prepare(
      `SELECT id, slug, name, subheadline, short_description, long_description, feature_benefits
         FROM buildings
        WHERE tenant_id = ?1 AND status = 'published'
        ORDER BY sort_order, name, id`,
    ).bind(tenantId).all();
    const publishedBuildings = (buildingsResult.results ?? []).flatMap((row) => {
      const parsed = publishedBuildingRowSchema.safeParse(row);
      if (!parsed.success) {
        console.warn("[buildings D1] skipping malformed building row");
        return [];
      }
      return [parsed.data];
    });
    if (publishedBuildings.length === 0) {
      console.warn("[buildings D1] no published buildings in D1; falling back to Webflow");
      return null;
    }

    const junctionResult = await db.prepare(
      `SELECT building_id, group_id
         FROM room_type_group_buildings
        WHERE tenant_id = ?1
        ORDER BY building_id, group_id`,
    ).bind(tenantId).all();
    // A building may be linked to several groups (D02 multiplicity): keep the
    // full set per building instead of collapsing to one group key.
    const groupKeysByBuilding = new Map<string, Set<RoomTypeGroupKey>>();
    for (const row of junctionResult.results ?? []) {
      const parsed = buildingGroupRowSchema.safeParse(row);
      if (!parsed.success) continue;
      if (GROUP_KEYS.has(parsed.data.group_id)) {
        const keys = groupKeysByBuilding.get(parsed.data.building_id) ?? new Set<RoomTypeGroupKey>();
        keys.add(parsed.data.group_id as RoomTypeGroupKey);
        groupKeysByBuilding.set(parsed.data.building_id, keys);
      } else {
        console.warn(`[buildings D1] unknown group id "${parsed.data.group_id}" for building ${parsed.data.building_id}`);
      }
    }

    const mediaResult = await db.prepare(
      `SELECT p.target_id, p.placement_type, p.display_order,
              COALESCE(v.squarespace_url, a.squarespace_url) AS source_url
         FROM media_placements p
         JOIN media_assets a
           ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
         LEFT JOIN media_assets_metadata md
           ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
         LEFT JOIN media_versions v
           ON v.id = md.current_version_id AND v.media_asset_id = a.id
        WHERE p.tenant_id = ?1 AND p.target_table = 'buildings'
          AND p.placement_type IN ('hero', 'gallery', 'icon')
          AND COALESCE(md.status, 'active') = 'active'
        ORDER BY p.target_id, p.placement_type, p.display_order, p.id`,
    ).bind(tenantId).all();
    const mediaByBuilding = new Map<string, { heroImageUrl: string | null; galleryImages: string[]; iconUrl: string | null }>();
    for (const row of mediaResult.results ?? []) {
      const value = row as { target_id?: unknown; placement_type?: unknown; source_url?: unknown };
      if (typeof value.target_id !== "string") continue;
      const url = imageUrl(value.source_url);
      if (!url) continue;
      const media = mediaByBuilding.get(value.target_id) ?? { heroImageUrl: null, galleryImages: [], iconUrl: null };
      if (value.placement_type === "hero" && !media.heroImageUrl) media.heroImageUrl = url;
      else if (value.placement_type === "gallery" && !media.galleryImages.includes(url)) media.galleryImages.push(url);
      else if (value.placement_type === "icon" && !media.iconUrl) media.iconUrl = url;
      mediaByBuilding.set(value.target_id, media);
    }

    // Context-free building display: there are no booking or stay dates on a
    // building card, so only guest-safe assignments are projected. The booking
    // window is evaluated at display time (date + time boundaries); the stay
    // window is deliberately NOT filtered here — stay applicability is
    // enforced in the booking flow with the guest's actual dates.
    const policiesResult = await db.prepare(
      `SELECT rt.building_id AS building_id, p.id AS policy_id, p.name, p.slug
         FROM room_types rt
         JOIN room_type_publications rpub
           ON rpub.tenant_id = rt.tenant_id AND rpub.room_type_id = rt.id
          AND rpub.status = 'published'
         JOIN policy_assignments rtp
           ON rtp.tenant_id = rt.tenant_id AND rtp.room_type_id = rt.id
          AND rtp.policy_type_id = 'room_type'
         JOIN policies p
           ON p.tenant_id = rtp.tenant_id AND p.id = rtp.policy_id
        WHERE rt.tenant_id = ?1 AND rt.building_id IS NOT NULL AND p.active = 1
          AND rtp.enabled = 1
          AND rtp.member_only = 0
          AND (rtp.booking_start_date IS NULL OR datetime('now') >= datetime(rtp.booking_start_date, COALESCE(rtp.booking_start_time, '00:00')))
          AND (rtp.booking_end_date IS NULL OR datetime('now') <= datetime(rtp.booking_end_date, COALESCE(rtp.booking_end_time, '23:59')))
        ORDER BY rt.building_id, rtp.display_order, p.name, p.id`,
    ).bind(tenantId).all();
    const policiesByBuilding = new Map<string, BuildingPolicyCms[]>();
    for (const row of policiesResult.results ?? []) {
      const parsed = buildingPolicyRowSchema.safeParse(row);
      if (!parsed.success) continue;
      const list = policiesByBuilding.get(parsed.data.building_id) ?? [];
      if (!list.some((policy) => policy.id === parsed.data.policy_id)) {
        list.push({
          id: parsed.data.policy_id,
          name: parsed.data.name,
          slug: parsed.data.slug || null,
        });
        policiesByBuilding.set(parsed.data.building_id, list);
      }
    }

    const allBuildings: BuildingCms[] = [];
    for (const building of publishedBuildings) {
      const slug = text(building.slug);
      const name = text(building.name);
      let groupKeys = groupKeysByBuilding.get(building.id);
      if ((!groupKeys || groupKeys.size === 0) && slug) {
        const slugKey = GROUP_BY_SLUG[slug];
        if (slugKey) {
          console.warn(`[buildings D1] building ${building.id} resolved via slug fallback (no valid junction row)`);
          groupKeys = new Set([slugKey]);
        }
      }
      if (!name || !slug || !groupKeys || groupKeys.size === 0) {
        console.warn(`[buildings D1] skipping building ${building.id}: missing name=${!name} slug=${!slug} groupKey=${!groupKeys || groupKeys.size === 0}`);
        continue;
      }

      const featureBenefits = text(building.feature_benefits);
      const longDescription = text(building.long_description);
      const fallbackDescription = featureBenefits && longDescription.endsWith(featureBenefits)
        ? longDescription.slice(0, -featureBenefits.length).trim()
        : longDescription;

      // A building linked to several groups is emitted under every group key.
      // Grouping below preserves all D02 associations; the legacy `buildings`
      // map keeps the first by sort_order for existing consumers.
      for (const groupKey of [...groupKeys].sort()) {
        allBuildings.push({
          id: building.id,
          groupKey,
          name,
          slug,
          subheading: text(building.subheadline) || null,
          shortDescription: text(building.short_description) || fallbackDescription || null,
          featureBenefits: featureBenefits || null,
          heroImageUrl: mediaByBuilding.get(building.id)?.heroImageUrl ?? null,
          galleryImages: mediaByBuilding.get(building.id)?.galleryImages ?? [],
          iconUrl: mediaByBuilding.get(building.id)?.iconUrl ?? null,
          policy: policiesByBuilding.get(building.id) ?? [],
        });
      }
    }

    const { buildings, buildingGroups } = groupBuildings(allBuildings);
    if (Object.keys(buildings).length === 0) {
      console.warn("[buildings D1] no published buildings resolved to a group key; falling back to Webflow");
      return null;
    }

    return json(
      {
        buildings,
        buildingGroups,
        generatedAt: new Date().toISOString(),
        stale: false,
      },
      200,
      "public, max-age=300",
    );
  } catch (error) {
    console.warn("[buildings D1 read failed]", error instanceof Error ? error.message : "unknown");
    return null; // fall through to Webflow handler
  }
}

export async function onRequestGet({
  env,
  waitUntil,
}: {
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<Response> {
  const buildingCollectionId = env.WEBFLOW_BUILDING_COLLECTION_ID;
  const amenityCollectionId = env.WEBFLOW_AMENITY_COLLECTION_ID;

  // D1 mode is attempted before the Webflow credential guard so a valid D1
  // database serves published buildings even when Webflow credentials are
  // absent; credentials are required only for the Webflow fallback path.
  const source = routeContentSource(env, "buildings");
  if (source === "d1") {
    const d1Result = await buildingsD1Handler({ env });
    if (d1Result) return d1Result;
  }

  if (!env.WEBFLOW_CMS_API_TOKEN || !buildingCollectionId || !amenityCollectionId) {
    return json({ buildings: {}, buildingGroups: {}, generatedAt: null, stale: false }, 200, "no-store");
  }

  const key = cacheKey(buildingCollectionId, amenityCollectionId);
  const cached = await readCache(env, key);

  if (cached) {
    const stale = cached.fetchedAt + CACHE_FRESH_MS <= Date.now();
    if (stale && waitUntil) {
      waitUntil(refresh(env, buildingCollectionId, amenityCollectionId, key).catch((error) => {
        console.warn("[webflow buildings] background refresh failed", error instanceof Error ? error.message : "unknown");
      }));
    }
    if (!stale || waitUntil) return response(cached, stale);
  }

  try {
    return response(await refresh(env, buildingCollectionId, amenityCollectionId, key), false);
  } catch (error) {
    console.warn("[webflow buildings] content fetch failed", error instanceof Error ? error.message : "unknown");

    if (cached) return response(cached, true);
    return json({ buildings: {}, buildingGroups: {}, generatedAt: null, stale: false }, 200, "no-store");
  }
}