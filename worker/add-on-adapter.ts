/** COW-104 same-shaped D1 guest adapter for add-ons (/api/content/add-ons). */

import type { AddOnCmsItem } from "../src/types/add-on-cms.ts";
import { propertyByKey, type Env } from "./mews/_lib.ts";
import { dbForContent } from "./content-provider.ts";
import {
  listEntityLinks,
  listScopedAddOns,
  listScopedContentItems,
  listScopedExtraAssignments,
  publishedRevisionPayload,
  type TenantScope,
} from "./d1.ts";
import { routeContentSource } from "./content-source.ts";
import { diffParity } from "./shadow-read.ts";
import { latestParityReport, recordParityReport } from "./published-snapshots.ts";
import { onRequestGet as webflowAddOns } from "./webflow/add-ons.ts";

type Ctx = { request: Request; env: Env; waitUntil: (promise: Promise<unknown>) => void };

const PARITY_COLLECTION = "addOns";
const ADD_ON_KIND = "add_on";
const SYNC_KIND = "add_on_sync";
const SYNC_SLUG = "complete";
const CACHE_HEADERS = "public, max-age=60, s-maxage=300";
const DISPLAY_FIELDS = [
  "id", "name", "itemName", "shortDescription", "longDescription", "mewsProductId", "imageUrl",
] as const;

function scopeFor(request: Request, env: Env): TenantScope {
  return {
    tenantId: env.TENANT_ID?.trim() || "urban-cowboy",
    locationId: new URL(request.url).searchParams.get("location") ||
      propertyByKey(env, new URL(request.url).searchParams.get("property"))?.locationCmsItemId || undefined,
  };
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  const next = new Response(response.body, response);
  for (const [key, value] of Object.entries(headers)) next.headers.set(key, value);
  return next;
}

/** A nullable CMS display field must be present, even when its value is null. */
function nullableString(value: unknown): string | null | undefined {
  if (value === null || typeof value === "string") return value;
  return undefined;
}

/**
 * COW-158 merchandising fields are optional in a published payload. When a
 * field is present it must be well-typed; a malformed value rejects the whole
 * item so a partial document never reaches the guest flow.
 */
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
    if (enabled !== null && enabled !== 0 && enabled !== 1 && typeof enabled !== "boolean") return null;
    out.enableQuantity = enabled === null ? null : Boolean(enabled);
  }
  if (payload.locationIds !== undefined) {
    const ids = payload.locationIds;
    if (!Array.isArray(ids) || ids.some((value) => typeof value !== "string" || !value.trim())) return null;
    out.locationIds = ids as string[];
  }
  return out;
}

/**
 * Parses one published CMS-shaped payload. Unlike the flat add_ons table, a
 * published revision carries every display field separately, so itemName, short
 * and long descriptions and the image URL are preserved exactly as authored.
 */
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
  if ([itemName, shortDescription, longDescription, mewsProductId, imageUrl].some((v) => v === undefined)) {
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
    imageUrl: imageUrl!,
    ...merchandising,
  };
}

/**
 * Property-scoped cutover marker. The published `add_on_sync/complete` revision
 * declares how many add-ons are expected for this property. D1 is only eligible
 * when exactly one marker exists and its expected count matches the published
 * collection; a partial migration always keeps Webflow authoritative.
 */
async function expectedCount(db: D1Database, scope: TenantScope): Promise<number | null> {
  const markers = (await listScopedContentItems(db, scope, SYNC_KIND))
    .filter((item) => item.slug === SYNC_SLUG);
  if (markers.length !== 1) return null;
  const raw = await publishedRevisionPayload(db, scope, markers[0].id);
  if (!raw) return null;
  try {
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const count = payload.expectedCount;
    return typeof count === "number" && Number.isInteger(count) && count > 0 ? count : null;
  } catch {
    return null;
  }
}

/** Published, complete, property-scoped CMS add-ons, or null to fall back. */
export async function loadAddOnsFromD1(
  db: D1Database,
  scope: TenantScope,
): Promise<AddOnCmsItem[] | null> {
  const count = await expectedCount(db, scope);
  if (count === null) return null;

  const items = await listScopedContentItems(db, scope, ADD_ON_KIND);
  if (items.length !== count) return null;

  const parsed = await Promise.all(items.map(async (item) => {
    const raw = await publishedRevisionPayload(db, scope, item.id);
    return raw ? parseAddOn(raw) : null;
  }));
  if (parsed.some((item) => item === null)) return null;

  // COW-158: resolve each published add-on to its canonical extras row through
  // editorial_entity_links. The revision stays the guest copy source; the
  // canonical row supplies structural merchandising only (Mews reference,
  // ordering, quantity request, property assignments). An unlinked add-on is
  // unchanged legacy content. Enrichment is optional: a database without the
  // canonical tables still serves the published revision.
  let extras: Awaited<ReturnType<typeof listScopedAddOns>> = [];
  let assignments: Awaited<ReturnType<typeof listScopedExtraAssignments>> = [];
  let links: Awaited<ReturnType<typeof listEntityLinks>> = [];
  try {
    // Load scoped extras for the guest view, but tenant-wide assignments
    // so locationIds reflect all property assignments for each extra.
    [extras, assignments] = await Promise.all([
      listScopedAddOns(db, scope),
      listScopedExtraAssignments(db, { tenantId: scope.tenantId }),
    ]);
    links = await listEntityLinks(db, scope.tenantId, "add_on");
  } catch (error) {
    console.warn(
      "[content-migration] add-on merchandising enrichment unavailable",
      JSON.stringify({
        tenantId: scope.tenantId,
        locationId: scope.locationId ?? null,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return parsed as AddOnCmsItem[];
  }
  const extrasById = new Map(extras.map((extra) => [extra.id, extra]));
  const locationsByExtra = new Map<string, string[]>();
  for (const assignment of assignments) {
    const list = locationsByExtra.get(assignment.extraId) ?? [];
    list.push(assignment.locationId);
    locationsByExtra.set(assignment.extraId, list);
  }
  const extraIdByContentItem = new Map(
    links
      .filter((link) => link.extraId)
      .map((link) => [link.contentItemId, link.extraId!] as const),
  );

  // Resolve current, active registry images before using revision artwork.
  const mediaByExtra = new Map<string, string>();
  try {
    const result = await db.prepare(`
      SELECT e.id AS extra_id, COALESCE(v.squarespace_url, a.squarespace_url) AS url
      FROM extras e
      JOIN media_assets a ON a.tenant_id=e.tenant_id AND a.kind='image'
      LEFT JOIN media_placements p ON p.tenant_id=e.tenant_id
        AND p.target_table IN ('extras','add_ons') AND p.target_id=e.id AND p.media_asset_id=a.id
      LEFT JOIN media_assets_metadata md ON md.tenant_id=a.tenant_id AND md.media_asset_id=a.id
      LEFT JOIN media_versions v ON v.id=md.current_version_id AND v.media_asset_id=a.id
      LEFT JOIN media_placement_flags f ON f.tenant_id=p.tenant_id AND f.placement_id=p.id
      WHERE e.tenant_id=?1 AND (p.id IS NOT NULL OR a.id=e.icon_media_asset_id)
        AND COALESCE(md.status,'active')='active' AND COALESCE(f.excluded,0)=0
        AND (a.location_id IS NULL OR a.location_id=?2)
      ORDER BY e.id, CASE WHEN p.id IS NULL THEN 1 ELSE 0 END, p.display_order, p.id, a.id
    `).bind(scope.tenantId, scope.locationId ?? null).all();
    for (const row of result.results ?? []) {
      if (typeof row.extra_id !== "string" || typeof row.url !== "string" || mediaByExtra.has(row.extra_id)) continue;
      try {
        const url = new URL(row.url);
        if (url.protocol === "https:" || url.protocol === "http:") mediaByExtra.set(row.extra_id, row.url);
      } catch { /* invalid registry URL */ }
    }
  } catch { /* older content schema retains revision artwork */ }

  const enriched = items
    .map((contentItem, index) => {
      const item = parsed[index] as AddOnCmsItem;
      const extraId = extraIdByContentItem.get(contentItem.id);
      if (!extraId) {
        return item;
      }
      const extra = extrasById.get(extraId);
      const assignedLocations = locationsByExtra.get(extraId) ?? [];
      if (!extra || (scope.locationId && assignedLocations.length && !assignedLocations.includes(scope.locationId))) {
        return null;
      }
      return {
        ...item,
        // Authored revision copy wins; canonical values fill gaps.
        itemName: item.itemName ?? extra.itemName,
        shortDescription: item.shortDescription ?? extra.shortDescription,
        longDescription: item.longDescription ?? extra.description,
        // Structural fields come from the canonical row.
        imageUrl: mediaByExtra.get(extra.id) ?? item.imageUrl,
        mewsProductId: extra.mewsProductId,
        sortOrder: extra.sortOrder,
        quantityCap: extra.quantityCap,
        enableQuantity: extra.enableQuantity,
        locationIds: [...new Set(locationsByExtra.get(extra.id) ?? [])],
      };
    })
    .filter((item): item is AddOnCmsItem => item !== null);

  // Return empty array for intentionally empty scoped collections;
  // returning `null` triggers the Webflow fallback and resurrects excluded extras.
  return enriched;
}

/** Per-field parity so missing descriptions or images are visible in shadow mode. */
export function addOnsParity(webflow: AddOnCmsItem[], d1: AddOnCmsItem[]) {
  const items = (list: AddOnCmsItem[]) => list.flatMap((item) =>
    DISPLAY_FIELDS.map((field) => {
      const value = String(item[field] ?? "");
      return { id: `${item.id}:${field}`, slug: value, name: value, published: true };
    }),
  );
  return diffParity(PARITY_COLLECTION, items(webflow), items(d1));
}

/** Guest-facing add-ons route with per-route flag, shadow parity and fallback. */
export async function addOnsRead(ctx: Ctx): Promise<Response> {
  const source = routeContentSource(ctx.env, "addOns");
  const property = new URL(ctx.request.url).searchParams.get("property");
  if (source === "d1" && property && !scopeFor(ctx.request, ctx.env).locationId) {
    return new Response(JSON.stringify({ addOns: [] }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }

  if (source === "webflow") return webflowAddOns({ env: ctx.env });

  if (source === "shadow") {
    const webflowResponse = await webflowAddOns({ env: ctx.env });
    const webflow = (await webflowResponse.clone().json().catch(() => ({}))) as {
      addOns?: AddOnCmsItem[];
    };
    ctx.waitUntil((async () => {
      try {
        const db = dbForContent(ctx.env);
        const scope = scopeFor(ctx.request, ctx.env);
        const d1 = await loadAddOnsFromD1(db, scope);
        const summary = addOnsParity(webflow.addOns ?? [], d1 ?? []);
        // Shadow runs on guest requests: persist only changed summaries.
        const latest = await latestParityReport(db, scope, PARITY_COLLECTION);
        if (!latest || JSON.stringify(latest.summary) !== JSON.stringify(summary)) {
          await recordParityReport(db, scope, PARITY_COLLECTION, null, summary);
          console.info("[content-migration] addOns parity", JSON.stringify(summary));
        }
      } catch (error) {
        console.warn("[content-migration] addOns shadow read failed", error instanceof Error ? error.message : "unknown");
      }
    })());
    return withHeaders(webflowResponse, { "X-Content-Source": "shadow-webflow" });
  }

  try {
    const items = await loadAddOnsFromD1(dbForContent(ctx.env), scopeFor(ctx.request, ctx.env));
    if (items) {
      return new Response(JSON.stringify({ addOns: items }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": CACHE_HEADERS,
          "X-Content-Source": "d1",
        },
      });
    }
  } catch (error) {
    console.warn("[content-migration] D1 add-ons read failed", error instanceof Error ? error.message : "unknown");
  }
  const fallback = await webflowAddOns({ env: ctx.env });
  return withHeaders(fallback, { "X-Content-Source": "webflow-fallback", "Cache-Control": "no-store" });
}
