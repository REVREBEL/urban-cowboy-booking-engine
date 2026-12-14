import type {
  BookingLocationCms,
  BookingLocationCmsMap,
  BookingLocationFeatureCms,
} from "../../src/types/location-cms.ts";
import { json, propertiesForEnv, type Env } from "../mews/_lib.ts";
import {
  DEFAULT_SITE_SETTINGS, SITE_SETTINGS_SLUG, parseSiteSettings, siteSettingsFromWebflow, type SiteSettings,
} from "../../src/types/site-settings.ts";
import { z } from "zod";
import { listScopedContentItems, publishedRevisionPayload } from "../d1.ts";
import { routeContentSource } from "../content-source.ts";

interface WebflowCollectionItem {
  id?: unknown;
  isArchived?: unknown;
  isDraft?: unknown;
  lastPublished?: unknown;
  lastUpdated?: unknown;
  cmsLocaleId?: unknown;
  fieldData?: Record<string, unknown>;
}

interface WebflowItemsResponse {
  items?: WebflowCollectionItem[];
}

interface CachedLocationPayload {
  fetchedAt: number;
  locations: BookingLocationCmsMap;
}

const WEBFLOW_CONTENT_API = "https://api-cdn.webflow.com/v2";
// Authorization checks must read the published record directly, not a CDN cache.
const WEBFLOW_DATA_API = "https://api.webflow.com/v2";
const WEBFLOW_TIMEOUT_MS = 8_000;

// Published location settings should propagate quickly, including layout choices.
const CACHE_FRESH_MS = 60 * 1000;
const CACHE_TTL_SECONDS = 24 * 60 * 60;
const CACHE_KEY_PREFIX = "webflow:booking-locations:v7";

const memoryCache = new Map<string, CachedLocationPayload>();

const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const safeUrl = (value: unknown): string | null => {
  const candidate = text(value);
  return /^https?:\/\//i.test(candidate) ? candidate : null;
};

const imageUrl = (value: unknown): string | null => {
  if (typeof value === "string") return safeUrl(value);
  if (!value || typeof value !== "object") return null;
  return safeUrl((value as { url?: unknown }).url);
};

const featureStory = (
  fields: Record<string, unknown>,
  index: 1 | 2 | 3,
): BookingLocationFeatureCms | null => {
  const headline = text(fields[`feature-headline-${index}`]);
  const paragraph = text(fields[`feature-paragraph-${index}`]);
  const iconUrl = imageUrl(fields[`feature-icon-${index}`]);
  if (!headline && !paragraph && !iconUrl) return null;
  return { iconUrl, headline, paragraph };
};

const cacheKey = (
  collectionId: string,
  bindings: readonly { key: string; locationCmsItemId: string | null }[],
) => {
  const signature = bindings
    .map((binding) => `${binding.key}:${binding.locationCmsItemId ?? ""}`)
    .sort()
    .join("|");
  return `${CACHE_KEY_PREFIX}:${collectionId}:${signature}`;
};

async function webflowGet<T>(env: Env, path: string, baseUrl = WEBFLOW_CONTENT_API): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WEBFLOW_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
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

const LOCATION_SETTING_FIELDS = [
  "enable-demo-engine",
  "enable-event-dates-quick-selection",
  "production-layout",
  "demo-layout",
] as const;

const FEATURE_FIELDS = [
  "enable-feature-section",
  "feature-icon-1",
  "feature-headline-1",
  "feature-paragraph-1",
  "feature-icon-2",
  "feature-headline-2",
  "feature-paragraph-2",
  "feature-icon-3",
  "feature-headline-3",
  "feature-paragraph-3",
] as const;

const CONTENT_FIELDS = [...LOCATION_SETTING_FIELDS, ...FEATURE_FIELDS] as const;

/**
 * A live item can omit newer CMS schema fields even after the item was published.
 * Only fill missing live fields from staged data when the *same publication*
 * can be verified and no unpublished edit exists.
 */
export function mergeVerifiedPublishedFields(
  live: WebflowCollectionItem,
  staged: WebflowCollectionItem,
  fieldNames: readonly string[] = LOCATION_SETTING_FIELDS,
): WebflowCollectionItem {
  const livePublished = text(live.lastPublished);
  const stagedPublished = text(staged.lastPublished);
  const stagedUpdated = text(staged.lastUpdated);
  const publishedAt = Date.parse(livePublished);
  const updatedAt = Date.parse(stagedUpdated);
  const sameLocale = !text(live.cmsLocaleId) || !text(staged.cmsLocaleId) ||
    live.cmsLocaleId === staged.cmsLocaleId;
  if (
    !text(live.id) ||
    live.id !== staged.id ||
    live.isDraft === true ||
    live.isArchived === true ||
    staged.isDraft === true ||
    staged.isArchived === true ||
    !sameLocale ||
    !livePublished ||
    livePublished !== stagedPublished ||
    !Number.isFinite(publishedAt) ||
    !Number.isFinite(updatedAt) ||
    updatedAt > publishedAt
  ) return live;

  const fields = { ...live.fieldData };
  for (const key of fieldNames) {
    if (fields[key] === undefined && staged.fieldData?.[key] !== undefined) {
      fields[key] = staged.fieldData[key];
    }
  }
  return { ...live, fieldData: fields };
}

async function fetchPublishedLocationItem(
  env: Env,
  collection: string,
  itemId: string,
  fieldNames: readonly string[] = LOCATION_SETTING_FIELDS,
): Promise<WebflowCollectionItem> {
  const basePath = `/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(itemId)}`;
  const live = await webflowGet<WebflowCollectionItem>(env, `${basePath}/live`, WEBFLOW_DATA_API);
  if (
    live.id !== itemId ||
    live.isDraft === true ||
    live.isArchived === true ||
    !fieldNames.some(key => live.fieldData?.[key] === undefined)
  ) return live;
  try {
    const staged = await webflowGet<WebflowCollectionItem>(env, basePath, WEBFLOW_DATA_API);
    return mergeVerifiedPublishedFields(live, staged, fieldNames);
  } catch {
    // Missing staged data never overrides or enables the live setting.
    return live;
  }
}

export function normalizeLocationItem(
  item: WebflowCollectionItem,
): BookingLocationCms | null {
  if (item.isArchived === true || item.isDraft === true) return null;

  const id = text(item.id);
  const fields = item.fieldData ?? {};
  const fullLocationName = text(fields["full-location-name"]);

  if (!id || !fullLocationName) return null;

  const features = ([1, 2, 3] as const)
    .map((index) => featureStory(fields, index))
    .filter((feature): feature is BookingLocationFeatureCms => feature !== null);

  return {
    id,
    fullLocationName,
    productionLayout: fields["production-layout"] === "f4859a16a8556038b0f026679aaa6a02" ? "photo" : "card",
    demoLayout: fields["demo-layout"] === "2142905a00c88401810632b026107cf2" ? "photo" : "card",
    enableDemoEngine: fields["enable-demo-engine"] === true,
    enableEventDatesQuickSelection: fields["enable-event-dates-quick-selection"] === true,
    featureSectionEnabled: fields["enable-feature-section"] === true,
    features,
    heroImageUrl: imageUrl(fields["hero-image"]),
    city: text(fields.city) || null,
    state: text(fields.state) || null,
    privacyPolicyUrl: safeUrl(fields["privacy-policy"]),
    termsConditionsUrl: safeUrl(fields["terms-conditions"]),
    accessibilityUrl: safeUrl(fields.accessibility),
  };
}

export function normalizeConfiguredLocations(
  items: readonly WebflowCollectionItem[],
  bindings: readonly { key: string; locationCmsItemId: string | null }[],
): BookingLocationCmsMap {
  const byItemId = new Map(
    items
      .map(normalizeLocationItem)
      .filter((location): location is BookingLocationCms => location !== null)
      .map((location) => [location.id, location] as const),
  );

  const locations: BookingLocationCmsMap = {};
  for (const binding of bindings) {
    if (!binding.locationCmsItemId) continue;
    const location = byItemId.get(binding.locationCmsItemId);
    if (location) locations[binding.key] = location;
  }

  return locations;
}

async function fetchPublishedLocations(
  env: Env,
  collectionId: string,
  bindings: readonly { key: string; locationCmsItemId: string | null }[],
): Promise<CachedLocationPayload> {
  const encoded = encodeURIComponent(collectionId);
  const items = await webflowGet<WebflowItemsResponse>(
    env,
    `/collections/${encoded}/items/live?limit=100`,
  );

  const resolvedItems = await Promise.all((items.items ?? []).map(async (item) => {
    const itemId = text(item.id);
    if (
      !itemId ||
      !bindings.some(binding => binding.locationCmsItemId === itemId) ||
      !CONTENT_FIELDS.some(key => item.fieldData?.[key] === undefined)
    ) return item;
    try {
      const verified = await fetchPublishedLocationItem(env, collectionId, itemId, CONTENT_FIELDS);
      const fields = { ...item.fieldData };
      for (const key of CONTENT_FIELDS) {
        if (fields[key] === undefined && verified.fieldData?.[key] !== undefined) {
          fields[key] = verified.fieldData[key];
        }
      }
      return { ...item, fieldData: fields };
    } catch {
      return item;
    }
  }));

  return {
    fetchedAt: Date.now(),
    locations: normalizeConfiguredLocations(resolvedItems, bindings),
  };
}

async function refreshLocations(
  env: Env,
  collectionId: string,
  bindings: readonly { key: string; locationCmsItemId: string | null }[],
  key: string,
): Promise<CachedLocationPayload> {
  const payload = await fetchPublishedLocations(env, collectionId, bindings);
  await writeCachedLocations(env, key, payload);
  return payload;
}

async function readCachedLocations(
  env: Env,
  key: string,
): Promise<CachedLocationPayload | null> {
  if (env.WEBFLOW_CONTENT_CACHE) {
    try {
      const stored = await env.WEBFLOW_CONTENT_CACHE.get<CachedLocationPayload>(
        key,
        "json",
      );
      if (stored) {
        memoryCache.set(key, stored);
        return stored;
      }
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "webflow_kv_read_unknown";
      console.warn("[webflow locations] KV read failed", reason);
    }
  }

  const memory = memoryCache.get(key);
  if (!memory) return null;

  if (memory.fetchedAt + CACHE_TTL_SECONDS * 1000 <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }

  return memory;
}

async function writeCachedLocations(
  env: Env,
  key: string,
  payload: CachedLocationPayload,
): Promise<void> {
  memoryCache.set(key, payload);

  if (!env.WEBFLOW_CONTENT_CACHE) return;

  try {
    await env.WEBFLOW_CONTENT_CACHE.put(key, JSON.stringify(payload), {
      expirationTtl: CACHE_TTL_SECONDS,
    });
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "webflow_kv_write_unknown";
    console.warn("[webflow locations] KV write failed", reason);
  }
}

function response(payload: CachedLocationPayload, stale: boolean): Response {
  return json(
    {
      locations: payload.locations,
      generatedAt: new Date(payload.fetchedAt).toISOString(),
      stale,
    },
    200,
    "public, max-age=60",
  );
}

/** COW-150: D1 adapter for /api/content/locations behind CONTENT_SOURCE_LOCATIONS=d1.
 * Published-only: `locations` joined to `location_publications(status='published')`.
 * Settings come from each property's published `site_settings` revision
 * (guest-safe defaults when absent/incomplete, mirroring the Webflow normalizer).
 * Feature copy comes from published `location_feature` items; feature icons from
 * ordered `icon` media placements with URLs preserved verbatim from the current
 * media version. The Webflow guest contract has no hero field, so hero placements
 * are not exposed here (parity with `normalizeLocationItem`). On any error — or
 * when D1 has no published locations yet — falls back to the Webflow path.
 */

const publishedLocationRowSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string(),
  full_name: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  privacy_policy: z.string().nullable(),
  terms_conditions: z.string().nullable(),
  accessibility: z.string().nullable(),
});

const iconPlacementRowSchema = z.object({
  target_id: z.string().min(1),
  display_order: z.number().int().nonnegative(),
  source_url: z.string().nullable(),
});

async function locationsD1Handler({
  env,
}: {
  env: Env;
}): Promise<Response | null> {
  if (!env.DB) {
    console.warn("[locations D1] DB binding missing");
    return null;
  }
  try {
    const tenantId = env.TENANT_ID?.trim() || "urban-cowboy";
    const db = env.DB;

    const locResult = await db.prepare(
      `SELECT l.id, l.slug, l.name, l.full_name, l.city, l.state,
              l.privacy_policy, l.terms_conditions, l.accessibility
         FROM locations l
         JOIN location_publications lp
           ON lp.tenant_id = l.tenant_id AND lp.location_id = l.id
        WHERE l.tenant_id = ?1 AND lp.status = 'published'
        ORDER BY l.slug, l.id`,
    ).bind(tenantId).all();
    const publishedLocations = (locResult.results ?? []).flatMap((row) => {
      const parsed = publishedLocationRowSchema.safeParse(row);
      if (!parsed.success) {
        console.warn("[locations D1] skipping malformed location row");
        return [];
      }
      return [parsed.data];
    });
    if (publishedLocations.length === 0) {
      console.warn("[locations D1] no published locations in D1; falling back to Webflow");
      return null;
    }

    // Feature-icon placements retain their explicit 0-based order so a
    // missing middle story never shifts a later icon into the wrong slot.
    const placementsResult = await db.prepare(
      `SELECT p.target_id, p.display_order,
              COALESCE(v.squarespace_url, a.squarespace_url) AS source_url
         FROM media_placements p
         JOIN media_assets a
           ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
         LEFT JOIN media_assets_metadata md
           ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
         LEFT JOIN media_versions v
           ON v.id = md.current_version_id AND v.media_asset_id = a.id
        WHERE p.tenant_id = ?1 AND p.target_table = 'locations' AND p.placement_type = 'icon'
          AND COALESCE(md.status, 'active') = 'active'
        ORDER BY p.target_id, p.display_order`,
    ).bind(tenantId).all();
    const iconsByLocation = new Map<string, Map<number, string>>();
    for (const row of placementsResult.results ?? []) {
      const parsed = iconPlacementRowSchema.safeParse(row);
      if (!parsed.success) continue;
      const url = safeUrl(parsed.data.source_url);
      if (!url) continue;
      const byPosition = iconsByLocation.get(parsed.data.target_id) ?? new Map<number, string>();
      byPosition.set(parsed.data.display_order + 1, url);
      iconsByLocation.set(parsed.data.target_id, byPosition);
    }

    const heroResult = await db.prepare(
      `SELECT p.target_id,
              COALESCE(v.squarespace_url, a.squarespace_url) AS source_url
         FROM media_placements p
         JOIN media_assets a
           ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
         LEFT JOIN media_assets_metadata md
           ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
         LEFT JOIN media_versions v
           ON v.id = md.current_version_id AND v.media_asset_id = a.id
        WHERE p.tenant_id = ?1 AND p.target_table = 'locations'
          AND p.placement_type = 'hero' AND COALESCE(md.status, 'active') = 'active'
        ORDER BY p.target_id, p.display_order`,
    ).bind(tenantId).all();
    const heroByLocation = new Map<string, string>();
    for (const row of heroResult.results ?? []) {
      const targetId = (row as { target_id?: unknown }).target_id;
      const sourceUrl = safeUrl((row as { source_url?: unknown }).source_url);
      if (typeof targetId === "string" && sourceUrl && !heroByLocation.has(targetId)) {
        heroByLocation.set(targetId, sourceUrl);
      }
    }

    const bindings = propertiesForEnv(env);
    const locationsMap: BookingLocationCmsMap = {};

    for (const loc of publishedLocations) {
      const fullLocationName = text(loc.full_name) || text(loc.name);
      if (!fullLocationName) continue;

      // Parity with the Webflow path (normalizeConfiguredLocations): only
      // property-bound locations are emitted, keyed by the binding key.
      // An unbound published location under its raw slug could collide with
      // a binding key and silently overwrite that property's entry.
      const binding = bindings.find((candidate) => candidate.locationCmsItemId === loc.id);
      if (!binding) {
        console.warn(`[locations D1] skipping published location ${loc.id} with no property binding`);
        continue;
      }

      const scope = { tenantId, locationId: loc.id };

      let settings: SiteSettings = DEFAULT_SITE_SETTINGS;
      let settingsItemId: string | null = null;
      try {
        const settingItems = await listScopedContentItems(db, scope, "site_settings");
        const settingItem = settingItems.find((candidate) => candidate.slug === SITE_SETTINGS_SLUG);
        if (settingItem) {
          settingsItemId = settingItem.id;
          const payload = await publishedRevisionPayload(db, scope, settingItem.id);
          const parsed = payload ? parseSiteSettings(JSON.parse(payload)) : null;
          if (parsed) settings = parsed;
        }
      } catch {
        // Guest-safe defaults stand; settings failures never block locations.
      }

      const featuresByPosition = new Map<number, BookingLocationFeatureCms>();
      try {
        // COPY-03: feature items are not selected by kind alone. The property's
        // site_settings item owns a content_sections row via settings_content_id,
        // and only items explicitly linked through content_section_items belong
        // to that section. Unlinked location_feature items must stay hidden.
        const linkedIds = new Set<string>();
        if (settingsItemId) {
          const linkedResult = await db.prepare(
            `SELECT csi.content_item_id
               FROM content_sections cs
               JOIN content_section_items csi
                 ON csi.tenant_id = cs.tenant_id
                AND csi.location_id = cs.location_id
                AND csi.section_id = cs.id
              WHERE cs.tenant_id = ?1 AND cs.location_id = ?2
                AND cs.settings_content_id = ?3
                AND cs.settings_kind = 'site_settings'`,
          ).bind(tenantId, loc.id, settingsItemId).all();
          for (const row of linkedResult.results ?? []) {
            const id = (row as { content_item_id?: unknown }).content_item_id;
            if (typeof id === "string" && id) linkedIds.add(id);
          }
        }
        const featureItems = await listScopedContentItems(db, scope, "location_feature");
        const publishedFeatures = featureItems
          .filter((item) => item.status === "published" && linkedIds.has(item.id))
          .sort((a, b) => a.slug.localeCompare(b.slug));
        for (const item of publishedFeatures) {
          // Parse per item: one malformed revision must not abort feature
          // loading for the rest of the location.
          try {
            const payload = await publishedRevisionPayload(db, scope, item.id);
            if (!payload) continue;
            const data = JSON.parse(payload) as Record<string, unknown> | null;
            if (!data || typeof data !== "object") continue;
            const slugPosition = Number(item.slug.replace("feature-", ""));
            const declared = typeof data.displayOrder === "number" && Number.isInteger(data.displayOrder)
              ? data.displayOrder
              : null;
            const position = declared !== null
              ? declared
              : Number.isInteger(slugPosition) && slugPosition >= 1 && slugPosition <= 3
                ? slugPosition
                : featuresByPosition.size + 1;
            if (position < 1 || position > 3 || featuresByPosition.has(position)) continue;
            featuresByPosition.set(position, {
              iconUrl: null,
              headline: text(data.headline),
              paragraph: text(data.paragraph),
            });
          } catch (featureError) {
            console.warn(
              "[locations D1] skipping malformed location_feature revision",
              featureError instanceof Error ? featureError.message : "unknown",
            );
            continue;
          }
        }
      } catch {
        // Feature copy is additive; icon-only slots below still apply.
      }

      const iconUrls = iconsByLocation.get(loc.id) ?? new Map<number, string>();
      for (let position = 1; position <= 3; position += 1) {
        const iconUrl = iconUrls.get(position);
        if (!iconUrl) continue;
        const existing = featuresByPosition.get(position);
        if (existing) {
          existing.iconUrl = iconUrl;
        } else {
          // Icon-only slot: parity with the Webflow featureStory (an icon alone
          // yields a feature entry with empty copy fields).
          featuresByPosition.set(position, { iconUrl, headline: "", paragraph: "" });
        }
      }

      const features = [...featuresByPosition.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, feature]) => feature);

      const cms: BookingLocationCms = {
        id: loc.id,
        fullLocationName,
        productionLayout: settings.productionLayout,
        demoLayout: settings.demoLayout,
        enableDemoEngine: settings.enableDemoEngine,
        enableEventDatesQuickSelection: settings.enableEventDatesQuickSelection,
        featureSectionEnabled: settings.enableFeatureSection,
        features,
        heroImageUrl: heroByLocation.get(loc.id) ?? null,
        city: text(loc.city) || null,
        state: text(loc.state) || null,
        privacyPolicyUrl: safeUrl(loc.privacy_policy),
        termsConditionsUrl: safeUrl(loc.terms_conditions),
        accessibilityUrl: safeUrl(loc.accessibility),
      };

      locationsMap[binding.key] = cms;
    }

    if (Object.keys(locationsMap).length === 0) {
      console.warn("[locations D1] no published locations resolved to a property binding; falling back to Webflow");
      return null;
    }

    return json(
      {
        locations: locationsMap,
        generatedAt: new Date().toISOString(),
        stale: false,
      },
      200,
      "public, max-age=60",
    );
  } catch (error) {
    console.warn("[locations D1 read failed]", error instanceof Error ? error.message : "unknown");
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
  const collectionId = env.WEBFLOW_LOCATION_COLLECTION_ID;
  const bindings = propertiesForEnv(env).map((property) => ({
    key: property.key,
    locationCmsItemId: property.locationCmsItemId,
  }));

  // D1 mode is attempted before the Webflow credential guard so a valid D1
  // database serves published locations even when Webflow credentials are
  // absent; credentials are required only for the Webflow fallback path.
  const source = routeContentSource(env, "locations");
  if (source === "d1") {
    const d1Result = await locationsD1Handler({ env });
    if (d1Result) return d1Result;
  }

  if (!env.WEBFLOW_CMS_API_TOKEN || !collectionId) {
    return json({ locations: {}, generatedAt: null, stale: false }, 200, "no-store");
  }

  const key = cacheKey(collectionId, bindings);
  const cached = await readCachedLocations(env, key);

  if (cached) {
    const stale = cached.fetchedAt + CACHE_FRESH_MS <= Date.now();

    if (stale && waitUntil) {
      waitUntil(
        refreshLocations(env, collectionId, bindings, key).catch((error) => {
          const reason =
            error instanceof Error ? error.message : "webflow_unknown";
          console.warn("[webflow locations] background refresh failed", reason);
        }),
      );
    }

    if (!stale || waitUntil) return response(cached, stale);
  }

  try {
    return response(
      await refreshLocations(env, collectionId, bindings, key),
      false,
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : "webflow_unknown";
    console.warn("[webflow locations] content fetch failed", reason);

    if (cached) return response(cached, true);

    return json(
      { locations: {}, generatedAt: null, stale: false },
      200,
      "no-store",
    );
  }
}

/** Published Webflow property settings for the configured location binding. */
export async function loadPublishedSiteSettings(
  env: Env,
  propertyKey = "hotel",
): Promise<SiteSettings | null> {
  const binding = propertiesForEnv(env).find((property) => property.key === propertyKey);
  if (!binding?.locationCmsItemId || !env.WEBFLOW_LOCATION_COLLECTION_ID) return null;
  try {
    const item = await fetchPublishedLocationItem(
      env,
      env.WEBFLOW_LOCATION_COLLECTION_ID,
      binding.locationCmsItemId,
      CONTENT_FIELDS,
    );
    if (!item || item.isDraft === true || item.isArchived === true) return null;
    return siteSettingsFromWebflow(item.fieldData ?? {});
  } catch {
    return null;
  }
}

/** COW-68: stub – the React admin is a separate Vite entry (dashboard.html). */
export async function onRequestStudioConfig({ env, request }: { env: Env; request: Request }): Promise<Response> {
  const url = new URL(request.url);
  const key = url.searchParams.get("property") || "hotel";
  // Local-only debugging, never expose authorization internals on deployed hosts.
  const localDiagnostics = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  const denied = (reason: string) => {
    console.warn("[booking studio] access check denied", { property: key, reason });
    return json({
      enabled: false,
      property: key,
      demoLayout: "card",
      ...(localDiagnostics ? { diagnostic: reason } : {}),
    }, 200, "no-store");
  };
  // COW-68: d1 mode uses the published site-settings revision for Studio
  // enablement and default layout. Webflow remains the default/fallback so
  // the legacy response contract and Studio availability are unchanged.
  if (routeContentSource(env, "siteSettings") === "d1" && env.DB) {
    try {
      const scope = { tenantId: env.TENANT_ID?.trim() || "urban-cowboy" };
      const items = await listScopedContentItems(env.DB as any, scope, "site_settings");
      const matches = items.filter((row: any) => row.slug === SITE_SETTINGS_SLUG);
      if (matches.length === 1) {
        const payload = await publishedRevisionPayload(env.DB as any, scope, matches[0].id);
        const settings = payload ? parseSiteSettings(JSON.parse(payload)) : null;
        if (settings) {
          if (!settings.enableDemoEngine) return denied("cms_switch_off");
          return json({
            enabled: true, property: key, demoLayout: settings.demoLayout,
          }, 200, "no-store");
        }
      }
    } catch { /* fall through to the Webflow contract */ }
  }
  const binding = propertiesForEnv(env).find((property) => property.key === key);
  if (!binding?.locationCmsItemId) return denied("location_binding_missing");
  if (!env.WEBFLOW_LOCATION_COLLECTION_ID) return denied("collection_id_missing");
  if (!env.WEBFLOW_CMS_API_TOKEN) return denied("cms_token_missing");
  try {
    const collection = encodeURIComponent(env.WEBFLOW_LOCATION_COLLECTION_ID);
    const itemId = encodeURIComponent(binding.locationCmsItemId);
    const item = await fetchPublishedLocationItem(
      env,
      env.WEBFLOW_LOCATION_COLLECTION_ID,
      binding.locationCmsItemId,
    );
    if (
      item.id !== binding.locationCmsItemId ||
      item.isArchived === true ||
      item.isDraft === true
    ) return denied("published_location_not_found");
    if (item.fieldData?.["enable-demo-engine"] !== true) {
      if (localDiagnostics) {
        // Compare staged and published switch values without exposing unrelated
        // CMS fields, IDs, access tokens, or guest information.
        const state = (value: unknown) =>
          value === true ? "true" : value === false ? "false" :
          value === undefined ? "missing" : typeof value;
        let stagedSwitch: string = "unavailable";
        try {
          const staged = await webflowGet<WebflowCollectionItem>(
            env,
            `/collections/${collection}/items/${itemId}`,
            WEBFLOW_DATA_API,
          );
          stagedSwitch = state(staged.fieldData?.["enable-demo-engine"]);
        } catch { /* Do not bypass live authorization if stage read fails. */ }
        console.warn("[booking studio] switch comparison", {
          property: key,
          publishedSwitch: state(item.fieldData?.["enable-demo-engine"]),
          stagedSwitch,
        });
        return json({
          enabled: false,
          property: key,
          demoLayout: "card",
          diagnostic: "cms_switch_off",
          publishedSwitch: state(item.fieldData?.["enable-demo-engine"]),
          stagedSwitch,
        }, 200, "no-store");
      }
      return denied("cms_switch_off");
    }
    return json({
      enabled: true,
      property: key,
      demoLayout: item?.fieldData?.["demo-layout"] === "2142905a00c88401810632b026107cf2" ? "photo" : "card",
    }, 200, "no-store");
  } catch (error) {
    // Separate CMS outages / authentication failures from a disabled switch.
    const reason = error instanceof Error ? error.message : "cms_fetch_failed";
    return denied(reason.startsWith("webflow_") ? reason : "cms_fetch_failed");
  }
}