import type { Env } from "../types/env.ts";
import { guestScopeFailure, resolveGuestScope, type TenantScope } from "./guest-scope.ts";

const ADD_ON_KIND = "add_on";
const SYNC_KIND = "add_on_sync";
const SYNC_SLUG = "complete";
const CACHE_HEADERS = "public, max-age=60, s-maxage=300";

export interface AddOnCmsItem {
  id: string;
  name: string;
  itemName: string | null;
  shortDescription: string | null;
  longDescription: string | null;
  mewsProductId: string | null;
  imageUrl: string | null;
  sortOrder?: number | null;
  quantityCap?: number | null;
  enableQuantity?: boolean | null;
  locationIds?: string[];
}

const json = (
  body: unknown,
  status = 200,
  cacheControl = "no-store",
  extraHeaders: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cacheControl,
      ...extraHeaders,
    },
  });

function nullableString(value: unknown): string | null | undefined {
  if (value === null || typeof value === "string") return value;
  return undefined;
}

function safeMediaUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (!candidate) return null;
  return /^https:\/\//i.test(candidate) ||
    (candidate.startsWith("/") && !candidate.startsWith("//"))
    ? candidate
    : null;
}

function optionalMerchandising(
  payload: Record<string, unknown>,
): Pick<AddOnCmsItem, "sortOrder" | "quantityCap" | "enableQuantity" | "locationIds"> | null {
  const out: Pick<AddOnCmsItem, "sortOrder" | "quantityCap" | "enableQuantity" | "locationIds"> = {};

  if (payload.sortOrder !== undefined) {
    if (payload.sortOrder !== null && !Number.isInteger(payload.sortOrder)) return null;
    out.sortOrder = payload.sortOrder as number | null;
  }
  if (payload.quantityCap !== undefined) {
    const cap = payload.quantityCap;
    if (cap !== null && (typeof cap !== "number" || !Number.isInteger(cap) || cap < 0)) return null;
    out.quantityCap = cap as number | null;
  }
  if (payload.enableQuantity !== undefined) {
    const enabled = payload.enableQuantity;
    if (enabled !== null && enabled !== 0 && enabled !== 1 && typeof enabled !== "boolean") {
      return null;
    }
    out.enableQuantity = enabled === null ? null : Boolean(enabled);
  }
  if (payload.locationIds !== undefined) {
    const ids = payload.locationIds;
    if (!Array.isArray(ids) || ids.some((value) => typeof value !== "string" || !value.trim())) {
      return null;
    }
    out.locationIds = ids as string[];
  }
  return out;
}

function parseAddOn(raw: string): AddOnCmsItem | null {
  let source: unknown;
  try {
    source = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const payload = source as Record<string, unknown>;
  const id = typeof payload.id === "string" ? payload.id.trim() : "";
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!id || !name) return null;

  const itemName = nullableString(payload.itemName);
  const shortDescription = nullableString(payload.shortDescription);
  const longDescription = nullableString(payload.longDescription);
  const mewsProductId = nullableString(payload.mewsProductId);
  const imageUrl = nullableString(payload.imageUrl);
  if (
    [itemName, shortDescription, longDescription, mewsProductId, imageUrl].some(
      (v) => v === undefined,
    )
  ) {
    return null;
  }
  const merchandising = optionalMerchandising(payload);
  if (!merchandising) return null;

  return {
    id,
    name,
    itemName: itemName!,
    shortDescription: shortDescription!,
    longDescription: longDescription!,
    mewsProductId: mewsProductId!,
    imageUrl: safeMediaUrl(imageUrl),
    ...merchandising,
  };
}

async function listScopedContentItems(
  db: D1Database,
  scope: TenantScope,
  kind: string,
): Promise<Array<{ id: string; slug: string; current_revision_id: string | null }>> {
  const query = scope.locationId
    ? `SELECT id, slug, current_revision_id
         FROM content_items
        WHERE tenant_id = ?1 AND kind = ?2 AND status = 'published' AND location_id = ?3
        ORDER BY slug, id`
    : `SELECT id, slug, current_revision_id
         FROM content_items
        WHERE tenant_id = ?1 AND kind = ?2 AND status = 'published'
        ORDER BY slug, id`;
  const rows = await db
    .prepare(query)
    .bind(
      ...(scope.locationId
        ? [scope.tenantId, kind, scope.locationId]
        : [scope.tenantId, kind]),
    )
    .all<{ id: string; slug: string; current_revision_id: string | null }>();
  return rows.results ?? [];
}

async function publishedRevisionPayload(
  db: D1Database,
  itemId: string,
  revisionId: string | null,
): Promise<string | null> {
  if (!revisionId) return null;
  const row = await db
    .prepare(
      `SELECT payload_json
         FROM content_revisions
        WHERE content_item_id = ?1 AND id = ?2 AND published_at IS NOT NULL`,
    )
    .bind(itemId, revisionId)
    .first<{ payload_json: string }>();
  return row?.payload_json ?? null;
}

async function expectedCount(db: D1Database, scope: TenantScope): Promise<number | null> {
  const markers = (await listScopedContentItems(db, scope, SYNC_KIND)).filter(
    (item) => item.slug === SYNC_SLUG,
  );
  if (markers.length !== 1) return null;
  const raw = await publishedRevisionPayload(db, markers[0].id, markers[0].current_revision_id);
  if (!raw) return null;
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const count = payload.expectedCount;
    return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
}

async function resolveMediaMetadataTable(db: D1Database): Promise<string> {
  const row = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = 'media_assets_metadata' LIMIT 1",
    )
    .first<{ name: string }>();
  return row?.name === "media_assets_metadata" ? "media_assets_metadata" : "media_asset_metadata";
}

interface ExtraRow {
  id: string;
  item_name: string | null;
  short_description: string | null;
  long_description: string | null;
  mews_product_id: string | null;
  sort_order: number | null;
  quantity_cap: number | null;
  enable_quantity: number | null;
}

async function loadAddOnsFromD1(
  db: D1Database,
  scope: TenantScope,
): Promise<AddOnCmsItem[] | null> {
  const count = await expectedCount(db, scope);
  if (count === null) return null;

  const items = await listScopedContentItems(db, scope, ADD_ON_KIND);
  if (items.length !== count) return null;

  const parsed = await Promise.all(
    items.map(async (item) => {
      const raw = await publishedRevisionPayload(db, item.id, item.current_revision_id);
      return raw ? parseAddOn(raw) : null;
    }),
  );
  if (parsed.some((item) => item === null)) return null;

  const extrasQuery = scope.locationId
    ? `SELECT e.id, e.item_name, e.short_description, e.long_description,
              e.mews_product_id, e.sort_order, e.quantity_cap, e.enable_quantity
         FROM extras e
        WHERE e.tenant_id = ?1 AND e.status = 'published'
          AND (
            NOT EXISTS (
              SELECT 1 FROM location_extras le
               WHERE le.tenant_id = e.tenant_id AND le.extra_id = e.id
            )
            OR EXISTS (
              SELECT 1 FROM location_extras le
               WHERE le.tenant_id = e.tenant_id AND le.extra_id = e.id AND le.location_id = ?2
            )
          )
        ORDER BY e.sort_order, e.id`
    : `SELECT e.id, e.item_name, e.short_description, e.long_description,
              e.mews_product_id, e.sort_order, e.quantity_cap, e.enable_quantity
         FROM extras e
        WHERE e.tenant_id = ?1 AND e.status = 'published'
        ORDER BY e.sort_order, e.id`;

  const [extrasRes, assignmentsRes, linksRes, metadataTable] = await Promise.all([
    db
      .prepare(extrasQuery)
      .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
      .all<ExtraRow>(),
    db
      .prepare(
        `SELECT location_id, extra_id
           FROM location_extras
          WHERE tenant_id = ?1
          ORDER BY location_id, extra_id`,
      )
      .bind(scope.tenantId)
      .all<{ location_id: string; extra_id: string }>(),
    db
      .prepare(
        `SELECT content_item_id, extra_id
           FROM editorial_entity_links
          WHERE tenant_id = ?1 AND kind = 'add_on'
          ORDER BY updated_at DESC, content_item_id`,
      )
      .bind(scope.tenantId)
      .all<{ content_item_id: string; extra_id: string | null }>(),
    resolveMediaMetadataTable(db),
  ]);

  const extrasById = new Map((extrasRes.results ?? []).map((row) => [row.id, row]));
  const locationsByExtra = new Map<string, string[]>();
  for (const row of assignmentsRes.results ?? []) {
    const list = locationsByExtra.get(row.extra_id) ?? [];
    list.push(row.location_id);
    locationsByExtra.set(row.extra_id, list);
  }
  const extraIdByContentItem = new Map<string, string>();
  for (const row of linksRes.results ?? []) {
    if (row.extra_id && !extraIdByContentItem.has(row.content_item_id)) {
      extraIdByContentItem.set(row.content_item_id, row.extra_id);
    }
  }

  const mediaByExtra = new Map<string, string>();
  const mediaQuery = scope.locationId
    ? `SELECT e.id AS extra_id, COALESCE(v.squarespace_url, a.squarespace_url) AS url
         FROM extras e
         JOIN media_assets a ON a.tenant_id = e.tenant_id AND a.kind = 'image'
         LEFT JOIN media_placements p
           ON p.tenant_id = e.tenant_id
          AND p.target_table IN ('extras', 'add_ons')
          AND p.target_id = e.id
          AND p.media_asset_id = a.id
         LEFT JOIN ${metadataTable} md
           ON md.tenant_id = a.tenant_id AND md.media_asset_id = a.id
         LEFT JOIN media_versions v
           ON v.id = md.current_version_id AND v.media_asset_id = a.id
         LEFT JOIN media_placement_flags f
           ON f.tenant_id = p.tenant_id AND f.placement_id = p.id
        WHERE e.tenant_id = ?1
          AND (p.id IS NOT NULL OR a.id = e.icon_media_asset_id)
          AND COALESCE(md.status, 'active') = 'active'
          AND COALESCE(f.excluded, 0) = 0
          AND (a.location_id IS NULL OR a.location_id = ?2)
        ORDER BY e.id, CASE WHEN p.id IS NULL THEN 1 ELSE 0 END, p.display_order, p.id, a.id`
    : `SELECT e.id AS extra_id, COALESCE(v.squarespace_url, a.squarespace_url) AS url
         FROM extras e
         JOIN media_assets a ON a.tenant_id = e.tenant_id AND a.kind = 'image'
         LEFT JOIN media_placements p
           ON p.tenant_id = e.tenant_id
          AND p.target_table IN ('extras', 'add_ons')
          AND p.target_id = e.id
          AND p.media_asset_id = a.id
         LEFT JOIN ${metadataTable} md
           ON md.tenant_id = a.tenant_id AND md.media_asset_id = a.id
         LEFT JOIN media_versions v
           ON v.id = md.current_version_id AND v.media_asset_id = a.id
         LEFT JOIN media_placement_flags f
           ON f.tenant_id = p.tenant_id AND f.placement_id = p.id
        WHERE e.tenant_id = ?1
          AND (p.id IS NOT NULL OR a.id = e.icon_media_asset_id)
          AND COALESCE(md.status, 'active') = 'active'
          AND COALESCE(f.excluded, 0) = 0
        ORDER BY e.id, CASE WHEN p.id IS NULL THEN 1 ELSE 0 END, p.display_order, p.id, a.id`;
  const mediaRes = await db
    .prepare(mediaQuery)
    .bind(...(scope.locationId ? [scope.tenantId, scope.locationId] : [scope.tenantId]))
    .all<{ extra_id: string; url: string | null }>();
  for (const row of mediaRes.results ?? []) {
    if (!row.extra_id || mediaByExtra.has(row.extra_id)) continue;
    const url = safeMediaUrl(row.url);
    if (url) mediaByExtra.set(row.extra_id, url);
  }

  return items
    .map((contentItem, index) => {
      const item = parsed[index] as AddOnCmsItem;
      const extraId = extraIdByContentItem.get(contentItem.id);
      if (!extraId) return item;

      const extra = extrasById.get(extraId);
      const assignedLocations = locationsByExtra.get(extraId) ?? [];
      if (
        !extra ||
        (scope.locationId &&
          assignedLocations.length > 0 &&
          !assignedLocations.includes(scope.locationId))
      ) {
        return null;
      }

      return {
        ...item,
        itemName: item.itemName ?? extra.item_name ?? null,
        shortDescription: item.shortDescription ?? extra.short_description ?? null,
        longDescription: item.longDescription ?? extra.long_description ?? null,
        imageUrl: mediaByExtra.get(extra.id) ?? item.imageUrl,
        mewsProductId: extra.mews_product_id ?? null,
        sortOrder: extra.sort_order ?? null,
        quantityCap: extra.quantity_cap ?? null,
        enableQuantity:
          extra.enable_quantity === null || extra.enable_quantity === undefined
            ? null
            : Boolean(extra.enable_quantity),
        locationIds: [...new Set(assignedLocations)],
      };
    })
    .filter((item): item is AddOnCmsItem => item !== null);
}

/** Guest read for published D1 add-ons enriched with canonical extras metadata. */
export async function serveAddOns(request: Request, env: Env): Promise<Response> {
  if (!env.DB) return json({ error: "d1_not_configured" }, 503);
  try {
    const scope = await resolveGuestScope(request, env);
    const items = await loadAddOnsFromD1(env.DB, scope);
    if (!items) return json({ error: "d1_content_incomplete" }, 503);
    return json({ addOns: items }, 200, CACHE_HEADERS, { "X-Content-Source": "d1" });
  } catch (error) {
    const failure = guestScopeFailure(error);
    if (failure) return json({ error: failure.error }, failure.status);
    return json({ error: "d1_read_failed" }, 503);
  }
}
