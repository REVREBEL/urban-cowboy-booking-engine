import type { Env } from "../types/env.ts";
import {
  guestScopeFailure,
  propertiesForEnv,
  resolveGuestScope,
  resolvePropertyLocationId,
  resolveTenantId,
  type TenantScope,
} from "./guest-scope.ts";
import { readTenantImageConfig } from "./image-config.ts";

const SITE_SETTINGS_SLUG = "site-settings";
const RATE_CARDS_KEY = "booking.configurable_rate_cards";
const FEATURE_SECTION_KEY = "booking.enable_feature_section";

export interface SiteSettings {
  productionLayout: "card" | "photo";
  demoLayout: "card" | "photo";
  enableDemoEngine: boolean;
  enableEventDatesQuickSelection: boolean;
  enableFeatureSection: boolean;
  multiRoomLayout: "list" | "fitted";
}

const json = (body: unknown, status = 200, cacheControl = "no-store", extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cacheControl,
      ...extraHeaders,
    },
  });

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

function parseSiteSettings(value: unknown): SiteSettings | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (
    (r.productionLayout !== "card" && r.productionLayout !== "photo") ||
    (r.demoLayout !== "card" && r.demoLayout !== "photo") ||
    typeof r.enableDemoEngine !== "boolean" ||
    typeof r.enableEventDatesQuickSelection !== "boolean" ||
    typeof r.enableFeatureSection !== "boolean"
  ) {
    return null;
  }
  const multiRoomLayout = r.multiRoomLayout ?? "list";
  if (multiRoomLayout !== "list" && multiRoomLayout !== "fitted") return null;
  return {
    productionLayout: r.productionLayout,
    demoLayout: r.demoLayout,
    enableDemoEngine: r.enableDemoEngine,
    enableEventDatesQuickSelection: r.enableEventDatesQuickSelection,
    enableFeatureSection: r.enableFeatureSection,
    multiRoomLayout,
  };
}

async function loadSiteSettingsFromD1(
  db: D1Database,
  scope: TenantScope,
): Promise<{ settings: SiteSettings; itemId: string } | null> {
  const whereLocation = scope.locationId ? "AND location_id = ?3" : "";
  const args = scope.locationId
    ? [scope.tenantId, SITE_SETTINGS_SLUG, scope.locationId]
    : [scope.tenantId, SITE_SETTINGS_SLUG];
  const items = await db
    .prepare(
      `SELECT id, current_revision_id
         FROM content_items
        WHERE tenant_id = ?1 AND kind = 'site_settings' AND slug = ?2
          AND status = 'published' ${whereLocation}
        LIMIT 2`,
    )
    .bind(...args)
    .all<{ id: string; current_revision_id: string | null }>();
  const matches = items.results ?? [];
  if (matches.length !== 1 || !matches[0].current_revision_id) return null;
  const revision = await db
    .prepare(
      `SELECT payload_json
         FROM content_revisions
        WHERE content_item_id = ?1 AND id = ?2 AND published_at IS NOT NULL`,
    )
    .bind(matches[0].id, matches[0].current_revision_id)
    .first<{ payload_json: string }>();
  if (!revision) return null;
  try {
    const settings = parseSiteSettings(JSON.parse(revision.payload_json));
    return settings ? { settings, itemId: matches[0].id } : null;
  } catch {
    return null;
  }
}

async function publishedLocationIds(db: D1Database, tenantId: string): Promise<Set<string>> {
  const rows = await db
    .prepare(
      `SELECT l.id
         FROM locations l
         LEFT JOIN location_publications p
           ON p.tenant_id = l.tenant_id AND p.location_id = l.id
        WHERE l.tenant_id = ?1 AND (p.location_id IS NULL OR p.status = 'published')`,
    )
    .bind(tenantId)
    .all<{ id: string }>();
  return new Set((rows.results ?? []).map((row) => row.id));
}

async function readBooleanEngineOption(
  db: D1Database | undefined,
  tenantId: string,
  settingKey: string,
): Promise<"enabled" | "disabled" | "unconfigured"> {
  if (!db) return "unconfigured";
  const row = await db
    .prepare(
      `SELECT enabled, value, default_value
         FROM app_settings
        WHERE tenant_id = ?1 AND setting_key = ?2 AND is_global = 1 AND target_table IS NULL
        LIMIT 1`,
    )
    .bind(tenantId, settingKey)
    .first<{ enabled: number; value: string | null; default_value: string }>();
  if (!row || row.enabled !== 1) return "unconfigured";
  try {
    const parsed = JSON.parse(row.value ?? row.default_value);
    if (parsed === true) return "enabled";
    if (parsed === false) return "disabled";
    return "unconfigured";
  } catch {
    return "unconfigured";
  }
}

export async function serveSiteSettings(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  try {
    const scope = await resolveGuestScope(request, env);
    const published = await loadSiteSettingsFromD1(env.DB, scope);
    if (!published) return json({ error: "d1_content_incomplete" }, 503);
    return json(
      { settings: published.settings, source: "d1", itemId: published.itemId },
      200,
      "no-store, private",
      { "X-Content-Source": "d1" },
    );
  } catch (error) {
    const failure = guestScopeFailure(error);
    if (failure) return json({ error: failure.error }, failure.status);
    return json({ error: "d1_read_failed" }, 503);
  }
}

export async function serveStudioConfig(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  const url = new URL(request.url);
  if (!url.searchParams.has("property")) url.searchParams.set("property", "hotel");
  const property = url.searchParams.get("property")?.trim() ?? "";
  try {
    const scope = await resolveGuestScope(new Request(url, request), env);
    const published = await loadSiteSettingsFromD1(env.DB, scope);
    if (!published) return json({ error: "d1_content_incomplete" }, 503);
    return json(
      {
        enabled: published.settings.enableDemoEngine,
        property,
        demoLayout: published.settings.demoLayout,
      },
      200,
      "no-store",
    );
  } catch (error) {
    const failure = guestScopeFailure(error);
    if (failure) return json({ error: failure.error }, failure.status);
    return json({ error: "d1_read_failed" }, 503);
  }
}

export async function serveLocations(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  try {
    const requestScope = await resolveGuestScope(request, env);
    const tenantId = requestScope.tenantId;
    const requestedProperty = new URL(request.url).searchParams.get("property");
    const publishedIds = await publishedLocationIds(env.DB, tenantId);
    const featureState = await readBooleanEngineOption(env.DB, tenantId, FEATURE_SECTION_KEY);
    const featureSectionEnabled = featureState === "enabled";

    const properties = propertiesForEnv(env).filter(
      (property) => requestedProperty === null || property.key === requestedProperty,
    );
    const locationsMap: Record<string, unknown> = {};

    for (const property of properties) {
      const locationId = await resolvePropertyLocationId(env.DB, env, tenantId, property.key);
      if (!locationId) {
        if (requestScope.locationId) continue;
        return json({ error: "d1_content_incomplete" }, 503);
      }
      if (requestScope.locationId && requestScope.locationId !== locationId) continue;
      if (!publishedIds.has(locationId)) return json({ error: "d1_content_incomplete" }, 503);

      const settings = await loadSiteSettingsFromD1(env.DB, { tenantId, locationId });
      if (!settings) return json({ error: "d1_content_incomplete" }, 503);

      const row = await env.DB.prepare(
        `SELECT id, name, full_name, city, state, privacy_policy, terms_conditions, accessibility
           FROM locations WHERE tenant_id = ?1 AND id = ?2`,
      )
        .bind(tenantId, locationId)
        .first<Record<string, unknown>>();
      if (!row) return json({ error: "d1_read_failed" }, 503);

      const placements = await env.DB.prepare(
        `SELECT p.placement_type, p.display_order, COALESCE(v.squarespace_url, a.squarespace_url) AS source_url
           FROM media_placements p
           JOIN media_assets a ON a.id = p.media_asset_id AND a.tenant_id = p.tenant_id AND a.kind = 'image'
           LEFT JOIN media_assets_metadata md ON md.media_asset_id = a.id AND md.tenant_id = a.tenant_id
           LEFT JOIN media_versions v ON v.id = md.current_version_id AND v.media_asset_id = a.id
          WHERE p.tenant_id = ?1 AND p.target_table = 'locations' AND p.target_id = ?2
            AND p.placement_type IN ('icon', 'hero') AND COALESCE(md.status, 'active') = 'active'
          ORDER BY p.placement_type, p.display_order, p.id`,
      )
        .bind(tenantId, locationId)
        .all<{ placement_type: string; display_order: number; source_url: string | null }>();

      let heroImageUrl: string | null = null;
      for (const placement of placements.results ?? []) {
        if (placement.placement_type === "hero" && !heroImageUrl) {
          heroImageUrl = safeUrl(placement.source_url);
        }
      }

      let features: Array<{ headline: string; paragraph: string; iconUrl: string | null }> = [];
      if (featureSectionEnabled) {
        const featureRows = await env.DB.prepare(
          `SELECT ci.id, ci.slug, cr.payload_json
             FROM content_sections cs
             JOIN content_section_items csi
               ON csi.tenant_id = cs.tenant_id
              AND csi.location_id = cs.location_id
              AND csi.section_id = cs.id
              AND csi.content_kind = 'location_feature'
             JOIN content_items ci
               ON ci.tenant_id = csi.tenant_id
              AND ci.location_id = csi.location_id
              AND ci.id = csi.content_item_id
              AND ci.kind = 'location_feature'
              AND ci.status = 'published'
             JOIN content_revisions cr
               ON cr.content_item_id = ci.id
              AND cr.id = ci.current_revision_id
              AND cr.published_at IS NOT NULL
            WHERE cs.tenant_id = ?1 AND cs.location_id = ?2 AND cs.slug = 'location-feature'
            ORDER BY ci.slug, ci.id`,
        )
          .bind(tenantId, locationId)
          .all<{ id: string; slug: string | null; payload_json: string }>();

        const bySlot = new Map<
          number,
          { headline: string; paragraph: string; iconUrl: string | null }
        >();
        for (const [idx, item] of (featureRows.results ?? []).entries()) {
          try {
            const payload = JSON.parse(item.payload_json) as Record<string, unknown>;
            const headline = text(payload.headline);
            const paragraph = text(payload.paragraph);
            if (!headline && !paragraph) continue;
            const slugMatch = /^feature-([1-3])$/.exec(text(item.slug));
            const slot =
              typeof payload.displayOrder === "number" && Number.isInteger(payload.displayOrder)
                ? payload.displayOrder
                : slugMatch
                  ? Number(slugMatch[1])
                  : idx + 1;
            if (!bySlot.has(slot)) {
              bySlot.set(slot, { headline, paragraph, iconUrl: safeIconUrl(payload.iconUrl) });
            }
          } catch {
            // Ignore malformed revision JSON in advisory fallback list.
          }
        }
        for (const placement of placements.results ?? []) {
          if (
            placement.placement_type === "icon" &&
            placement.display_order >= 0 &&
            placement.display_order < 3
          ) {
            const target = bySlot.get(placement.display_order + 1);
            const url = safeUrl(placement.source_url);
            if (target && !target.iconUrl && url) target.iconUrl = url;
          }
        }
        features = [...bySlot.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, value]) => value);
      }

      locationsMap[property.key] = {
        id: locationId,
        fullLocationName: text(row.full_name) || text(row.name),
        productionLayout: settings.settings.productionLayout,
        demoLayout: settings.settings.demoLayout,
        enableDemoEngine: settings.settings.enableDemoEngine,
        enableEventDatesQuickSelection: settings.settings.enableEventDatesQuickSelection,
        featureSectionEnabled,
        features,
        heroImageUrl,
        city: text(row.city) || null,
        state: text(row.state) || null,
        privacyPolicyUrl: safeUrl(row.privacy_policy),
        termsConditionsUrl: safeUrl(row.terms_conditions),
        accessibilityUrl: safeUrl(row.accessibility),
      };
    }

    if (Object.keys(locationsMap).length === 0) {
      return requestScope.locationId
        ? json({ error: "property_not_found" }, 404)
        : json({ error: "d1_content_incomplete" }, 503);
    }

    return json(
      { locations: locationsMap, generatedAt: new Date().toISOString(), stale: false },
      200,
      "public, max-age=60",
      { "X-Content-Source": "d1" },
    );
  } catch (error) {
    const failure = guestScopeFailure(error);
    if (failure) return json({ error: failure.error }, failure.status);
    return json({ error: "d1_read_failed" }, 503);
  }
}

export async function serveIconSvg(request: Request, env: Env, id: string): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  const tenantId = resolveTenantId(env);
  const location = new URL(request.url).searchParams.get("location");
  const row = await env.DB.prepare(
    `SELECT i.svg_content, i.svg_hash, i.is_global, i.status,
            EXISTS (
              SELECT 1 FROM icon_locations il
               WHERE il.tenant_id = i.tenant_id AND il.icon_id = i.id AND il.location_id = ?3
            ) AS allowed
       FROM icons i
      WHERE i.tenant_id = ?1 AND i.id = ?2`,
  )
    .bind(tenantId, id, location)
    .first<{
      svg_content: string;
      svg_hash: string;
      is_global: number;
      status: string;
      allowed: number;
    }>();

  if (!row || row.status !== "active" || (row.is_global !== 1 && (!location || row.allowed !== 1))) {
    return new Response(null, { status: 404 });
  }
  const headers = {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Cache-Control": "public, no-cache, must-revalidate",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'none'; sandbox",
    ETag: `"${row.svg_hash}"`,
  };
  if (request.headers.get("If-None-Match") === `"${row.svg_hash}"`) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(row.svg_content, { status: 200, headers });
}

export async function serveEngineOptionFlags(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  const params = new URL(request.url).searchParams;
  if (params.get("scope") === "admin") {
    // Admin scope requires Cloudflare Access JWT verification (not yet migrated into Slice 01).
    return json({ error: "unauthorized" }, 401);
  }
  const tenantId = env.TENANT_ID?.trim();
  const rateCardsState = await readBooleanEngineOption(
    env.DB,
    tenantId || "urban-cowboy",
    RATE_CARDS_KEY,
  );
  const flags = {
    rateCardsEnabled: rateCardsState === "enabled",
    rateCardsConfigured: rateCardsState !== "unconfigured",
    rateCardsState,
  };
  if (params.get("include") !== "image-config") {
    return json(flags, 200, "no-store, private");
  }
  if (!tenantId) {
    return json({ error: "image_config_unavailable" }, 503);
  }
  try {
    const imageConfig = await readTenantImageConfig(env.DB, tenantId);
    return json({ ...flags, imageConfig }, 200, "no-store, private");
  } catch {
    return json({ error: "image_config_unavailable" }, 503);
  }
}
