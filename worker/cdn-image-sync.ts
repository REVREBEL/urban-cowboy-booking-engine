/**
 * COW-212 — Sync CDN Images (Admin Data Sync).
 *
 * Reconciles externally stored images into the canonical D1 media registry:
 *   • Resolves `images.storage_provider` dynamically for the authenticated
 *     tenant (never hardcoded to a provider, never selectable by the caller).
 *   • Calls the configured provider's server-side inventory API through a
 *     provider-specific adapter (Squarespace Commerce Products v2, Cloudinary
 *     Admin Resources API, or Cloudflare R2 object listing).
 *   • Matches by stable provider identifier first, URL second; creates missing
 *     assets, reconciles changed URLs / technical metadata, preserves editorial
 *     metadata, publication state, placements and existing assignments.
 *   • Reports missing external assets without deleting D1 records.
 *   • Records every run (including failures) in `audit_logs` using the existing
 *     Data Sync audit/history mechanism.
 */
import {
  cdnImageSyncRequestSchema,
  type CdnImageSyncCounts,
  type CdnImageSyncItem,
  type CdnImageSyncProvider,
  type CdnImageSyncResponse,
} from "../src/types/cdn-image-sync-contracts.ts";
import { redactAuditMetadata } from "../src/types/audit-sync-contracts.ts";
import {
  authorizeScopedRequest,
  requestedProperty,
  verifyLocationAuthorized,
  type Principal,
} from "./auth.ts";
import { getDb } from "./d1.ts";
import type { Env } from "./mews/_lib.ts";
import {
  createMediaAsset,
  type MediaFileInput,
} from "./media-registry.ts";
import { stableAliasId } from "./media-admin.ts";
import {
  createSquarespaceClient,
  SquarespaceError,
  type SquarespaceClient,
} from "./squarespace-products.ts";

type Stmt = {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success?: boolean }>;
  run(): Promise<unknown>;
};

type Db = {
  prepare(query: string): Stmt;
  batch(statements: Stmt[]): Promise<unknown>;
};

type SyncEnv = Env & {
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  MEDIA_PUBLIC_BASE_URL?: string;
  MEDIA_BUCKET?: R2Bucket;
};

const JSON_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store, private",
};

const MAX_INVENTORY_IMAGES = 2_000;
const INVENTORY_TIMEOUT_MS = 25_000;

export interface ProviderInventoryImage {
  providerId: string;
  url: string;
  filename: string | null;
  altText: string | null;
  caption: string | null;
  tags: string[];
  width: number | null;
  height: number | null;
  mimeType: string | null;
  metadata: Record<string, unknown>;
}

export class CdnImageProviderError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = "CdnImageProviderError";
    this.code = code;
    this.status = status;
  }
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function fail(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  extraHeaders: Record<string, string> = {},
): Response {
  return json({ error, ...extra }, status, extraHeaders);
}

function filenameFromUrl(url: string): string | null {
  try {
    const pathname = new URL(url).pathname;
    const last = pathname.split("/").filter(Boolean).pop();
    if (!last) return null;
    return decodeURIComponent(last).slice(0, 240) || null;
  } catch {
    return null;
  }
}

function readJsonSetting(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    if (typeof parsed === "string" && parsed.trim()) return parsed.trim();
  } catch {
    // Legacy unquoted values are not accepted as provider settings.
  }
  return null;
}

async function readTenantSettings(
  db: Db,
  tenantId: string,
  keys: string[],
): Promise<Map<string, string | null>> {
  const placeholders = keys.map((_, i) => `?${i + 2}`).join(", ");
  const rows = await db
    .prepare(
      `SELECT setting_key, value, default_value, enabled
         FROM app_settings
        WHERE tenant_id = ?1 AND is_global = 1 AND target_table IS NULL
          AND setting_key IN (${placeholders})`,
    )
    .bind(tenantId, ...keys)
    .all<{ setting_key: string; value: string | null; default_value: string; enabled: number }>();
  const out = new Map<string, string | null>();
  for (const key of keys) out.set(key, null);
  for (const row of rows.results ?? []) {
    if (row.enabled === 1) out.set(row.setting_key, readJsonSetting(row.value ?? row.default_value));
  }
  return out;
}

/** Provider identity column names, alias types and media id prefix. */
interface ProviderIdentity {
  provider: CdnImageSyncProvider;
  providerAliasType: string;
  urlAliasType: string;
  mediaIdPrefix: string;
  /**
   * Legacy column names used only by the Squarespace upload adapter (COW-186).
   * Cloudinary and R2 use provider-specific media_aliases exclusively so their
   * identities never leak into Squarespace-named columns.
   */
  assetIdColumn: "squarespace_asset_id" | null;
  urlColumn: "squarespace_url" | null;
}

const PROVIDER_IDENTITIES: Record<CdnImageSyncProvider, ProviderIdentity> = {
  squarespace: {
    provider: "squarespace",
    providerAliasType: "squarespace_asset_id",
    urlAliasType: "squarespace_url",
    mediaIdPrefix: "sqsp",
    assetIdColumn: "squarespace_asset_id",
    urlColumn: "squarespace_url",
  },
  cloudinary: {
    provider: "cloudinary",
    providerAliasType: "cloudinary_public_id",
    urlAliasType: "cloudinary_url",
    mediaIdPrefix: "cld",
    assetIdColumn: null,
    urlColumn: null,
  },
  r2: {
    provider: "r2",
    providerAliasType: "r2_object_key",
    urlAliasType: "r2_url",
    mediaIdPrefix: "r2",
    assetIdColumn: null,
    urlColumn: null,
  },
};

interface CdnImageInventoryAdapter {
  readonly provider: CdnImageSyncProvider;
  listImages(signal: AbortSignal): Promise<ProviderInventoryImage[]>;
}

class SquarespaceInventoryAdapter implements CdnImageInventoryAdapter {
  readonly provider = "squarespace" as const;
  private readonly client: SquarespaceClient;
  private readonly productIds: string[];

  constructor(client: SquarespaceClient, productIds: string[]) {
    this.client = client;
    this.productIds = productIds;
  }

  async listImages(signal: AbortSignal): Promise<ProviderInventoryImage[]> {
    if (!this.client.listProductImages) {
      throw new CdnImageProviderError(
        "provider_inventory_unavailable",
        "The configured Squarespace client does not implement product image inventory reads.",
        503,
      );
    }
    const images = await this.client.listProductImages(this.productIds, signal);
    return images.map((image) => ({
      providerId: image.id,
      url: image.url,
      filename: filenameFromUrl(image.url),
      altText: image.altText,
      caption: null,
      tags: [],
      width: image.width,
      height: image.height,
      mimeType: null,
      metadata: {
        orderIndex: image.orderIndex,
        productInventory: true,
      },
    }));
  }
}

async function cloudinaryJsonFetch(
  url: URL,
  apiKey: string,
  apiSecret: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
): Promise<unknown> {
  const auth = btoa(`${apiKey}:${apiSecret}`);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json" },
      signal,
    });
  } catch (error) {
    throw new CdnImageProviderError(
      "provider_inventory_failed",
      `Cloudinary inventory request failed (${error instanceof Error ? error.message : String(error)})`,
      502,
    );
  }
  if (!response.ok) {
    throw new CdnImageProviderError(
      response.status === 401 || response.status === 403 ? "provider_auth_failed" : "provider_inventory_failed",
      `Cloudinary inventory API returned ${response.status}`,
      502,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new CdnImageProviderError("provider_invalid_response", "Cloudinary inventory API returned invalid JSON", 502);
  }
}

class CloudinaryInventoryAdapter implements CdnImageInventoryAdapter {
  readonly provider = "cloudinary" as const;
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly prefix: string;
  private readonly allowedPrefixes: string[] | null;
  private readonly fetchImpl: typeof fetch;

  constructor(
    cloudName: string,
    apiKey: string,
    apiSecret: string,
    prefix: string,
    allowedPrefixes: string[] | null,
    fetchImpl: typeof fetch,
  ) {
    this.cloudName = cloudName;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.prefix = prefix;
    this.allowedPrefixes = allowedPrefixes;
    this.fetchImpl = fetchImpl;
  }

  async listImages(signal: AbortSignal): Promise<ProviderInventoryImage[]> {
    const out: ProviderInventoryImage[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page += 1) {
      const url = new URL(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cloudName)}/resources/image/upload`,
      );
      url.searchParams.set("prefix", this.prefix);
      url.searchParams.set("max_results", "500");
      if (cursor) url.searchParams.set("next_cursor", cursor);
      const body = (await cloudinaryJsonFetch(url, this.apiKey, this.apiSecret, signal, this.fetchImpl)) as {
        resources?: unknown[];
        next_cursor?: unknown;
      };
      for (const entry of body.resources ?? []) {
        if (!entry || typeof entry !== "object") continue;
        const resource = entry as Record<string, unknown>;
        const providerId = typeof resource.public_id === "string" ? resource.public_id.trim() : "";
        const url = typeof resource.secure_url === "string"
          ? resource.secure_url.trim()
          : typeof resource.url === "string" ? resource.url.trim() : "";
        if (!providerId || !/^https?:\/\//i.test(url)) continue;
        if (this.allowedPrefixes && !this.allowedPrefixes.some((p) => providerId.startsWith(p))) {
          continue;
        }
        const format = typeof resource.format === "string" ? resource.format.trim() : "";
        const baseName = providerId.split("/").filter(Boolean).pop() ?? providerId;
        const filename = format ? `${baseName}.${format}` : baseName;
        const context = resource.context && typeof resource.context === "object"
          ? (resource.context as Record<string, unknown>).custom
          : null;
        const custom = context && typeof context === "object" ? context as Record<string, unknown> : null;
        const captions = resource.captions && typeof resource.captions === "object"
          ? resource.captions as Record<string, unknown>
          : null;
        const altText =
          (typeof custom?.alt_text === "string" && custom.alt_text.trim()) ||
          (typeof captions?.en_US === "string" && captions.en_US.trim()) || null;
        const caption =
          (typeof custom?.caption === "string" && custom.caption.trim()) ||
          (typeof captions?.en_US === "string" && captions.en_US.trim()) || null;
        const tags = Array.isArray(resource.tags)
          ? resource.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          : [];
        const width = typeof resource.width === "number" && Number.isInteger(resource.width) ? resource.width : null;
        const height = typeof resource.height === "number" && Number.isInteger(resource.height) ? resource.height : null;
        out.push({
          providerId,
          url,
          filename,
          altText,
          caption,
          tags,
          width,
          height,
          mimeType: format ? `${resource.resource_type === "video" ? "video" : "image"}/${format}` : null,
          metadata: {
            format: format || null,
            bytes: typeof resource.bytes === "number" ? resource.bytes : null,
            createdAt: typeof resource.created_at === "string" ? resource.created_at : null,
            folder: typeof resource.folder === "string" ? resource.folder : null,
          },
        });
        if (out.length >= MAX_INVENTORY_IMAGES) return out;
      }
      cursor = typeof body.next_cursor === "string" && body.next_cursor.trim() ? body.next_cursor : null;
      if (!cursor) break;
    }
    return out;
  }
}

/** R2Bucket.list has no AbortSignal option; race it against the request deadline. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new CdnImageProviderError("inventory_timeout", "Provider inventory timed out", 504));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () =>
      reject(new CdnImageProviderError("inventory_timeout", "Provider inventory timed out", 504));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener("abort", onAbort); resolve(value); },
      (error) => { signal.removeEventListener("abort", onAbort); reject(error); },
    );
  });
}

export class R2InventoryAdapter implements CdnImageInventoryAdapter {
  readonly provider = "r2" as const;
  private readonly bucket: R2Bucket;
  private readonly publicBaseUrl: string;
  private readonly prefix: string;

  constructor(bucket: R2Bucket, publicBaseUrl: string, prefix: string) {
    this.bucket = bucket;
    this.publicBaseUrl = publicBaseUrl;
    this.prefix = prefix;
  }

  async listImages(signal: AbortSignal): Promise<ProviderInventoryImage[]> {
    const out: ProviderInventoryImage[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      if (signal.aborted) {
        throw new CdnImageProviderError("inventory_timeout", "Provider inventory timed out", 504);
      }
      const listed = await abortable(
        this.bucket.list({ prefix: this.prefix, cursor, limit: 1_000 }),
        signal,
      );
      for (const object of listed.objects) {
        if (!/\.(?:jpe?g|png|webp|avif|gif)$/i.test(object.key)) continue;
        const encoded = object.key.split("/").map(encodeURIComponent).join("/");
        const url = `${this.publicBaseUrl.replace(/\/+$/, "")}/${encoded}`;
        out.push({
          providerId: object.key,
          url,
          filename: filenameFromUrl(url),
          altText: null,
          caption: null,
          tags: [],
          width: null,
          height: null,
          mimeType: object.httpMetadata?.contentType ?? null,
          metadata: {
            size: object.size,
            etag: object.etag,
            uploaded: object.uploaded?.toISOString() ?? null,
          },
        });
        if (out.length >= MAX_INVENTORY_IMAGES) return out;
      }
      if (!listed.truncated) break;
      cursor = listed.cursor;
    }
    return out;
  }
}

interface AdapterContext {
  db: Db;
  env: SyncEnv;
  tenantId: string;
  principal: Principal;
  locationId: string | null;
  fetchImpl?: typeof fetch;
}

async function resolveInventoryAdapter(ctx: AdapterContext): Promise<CdnImageInventoryAdapter> {
  const settings = await readTenantSettings(ctx.db, ctx.tenantId, [
    "images.storage_provider",
    "images.cloudinary_cloud_name",
    "images.cloudinary_prefix",
  ]);
  const configured = settings.get("images.storage_provider") ?? "none";

  if (configured === "none") {
    throw new CdnImageProviderError(
      "storage_provider_none",
      "Configure images.storage_provider for this tenant before syncing CDN images.",
      400,
    );
  }
  const provider = configured.toLowerCase();
  if (provider !== "squarespace" && provider !== "cloudinary" && provider !== "r2") {
    throw new CdnImageProviderError(
      "unsupported_storage_provider",
      `Configured images.storage_provider '${configured}' has no implemented CDN inventory adapter.`,
      400,
    );
  }

  const locId = ctx.locationId;
  const isPortfolio = ctx.principal.authorizedProperties === "all";

  if (provider === "squarespace") {
    const scopeClause = locId
      ? (isPortfolio ? "AND (l.id = ?2 OR l.id IS NULL)" : "AND l.id = ?2")
      : "";
    const products = await ctx.db
      .prepare(
        `SELECT DISTINCT sp.squarespace_product_id
           FROM squarespace_room_products sp
           JOIN room_types rt
             ON rt.tenant_id = sp.tenant_id AND rt.id = sp.room_type_id
           LEFT JOIN locations l
             ON l.tenant_id = rt.tenant_id AND l.id = rt.location_id
          WHERE sp.tenant_id = ?1 ${scopeClause}
          ORDER BY sp.squarespace_product_id`,
      )
      .bind(ctx.tenantId, ...(locId ? [locId] : []))
      .all<{ squarespace_product_id: string }>();
    const productIds = (products.results ?? [])
      .map((row) => String(row.squarespace_product_id ?? "").trim())
      .filter(Boolean);
    if (!productIds.length) {
      throw new CdnImageProviderError(
        "room_product_mapping_not_found",
        "No mapped Squarespace products exist for this tenant and property scope.",
        400,
      );
    }
    let client: SquarespaceClient;
    try {
      client = createSquarespaceClient(ctx.env, ctx.fetchImpl ?? fetch);
    } catch (error) {
      if (error instanceof SquarespaceError) {
        const status = error.code === "not_configured" ? 503 : 502;
        throw new CdnImageProviderError(
          error.code === "not_configured" ? "squarespace_not_configured" : "provider_inventory_failed",
          error.message,
          status,
        );
      }
      throw error;
    }
    return new SquarespaceInventoryAdapter(client, productIds);
  }

  if (provider === "cloudinary") {
    const cloudName = settings.get("images.cloudinary_cloud_name") || ctx.env.CLOUDINARY_CLOUD_NAME?.trim() || "";
    const apiKey = ctx.env.CLOUDINARY_API_KEY?.trim() || "";
    const apiSecret = ctx.env.CLOUDINARY_API_SECRET?.trim() || "";
    if (!cloudName || !apiKey || !apiSecret) {
      throw new CdnImageProviderError(
        "cloudinary_not_configured",
        "Cloudinary inventory sync requires images.cloudinary_cloud_name, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.",
        503,
      );
    }
    const configuredPrefix = settings.get("images.cloudinary_prefix");
    if (locId) {
      const loc = await ctx.db
        .prepare("SELECT id, slug FROM locations WHERE tenant_id = ?1 AND id = ?2")
        .bind(ctx.tenantId, locId)
        .first<{ id: string; slug: string | null }>();
      if (!loc) throw new CdnImageProviderError("forbidden", "Property not found in tenant", 403);
      const locationSlug = loc.slug?.trim() || loc.id;
      const allowedPrefixes = [`${ctx.tenantId}/${locationSlug}/`, `${ctx.tenantId}/${locId}/`];
      const prefix = `${ctx.tenantId}/${locationSlug}/`;
      return new CloudinaryInventoryAdapter(
        cloudName, apiKey, apiSecret, prefix, allowedPrefixes, ctx.fetchImpl ?? fetch,
      );
    }
    const portfolioPrefix = configuredPrefix || `${ctx.tenantId}/`;
    const allowedPrefixes = configuredPrefix ? [configuredPrefix] : null;
    return new CloudinaryInventoryAdapter(
      cloudName, apiKey, apiSecret, portfolioPrefix, allowedPrefixes, ctx.fetchImpl ?? fetch,
    );
  }

  // r2
  const bucket = ctx.env.MEDIA_BUCKET;
  const publicBase = ctx.env.MEDIA_PUBLIC_BASE_URL?.trim() || "";
  if (!bucket || !/^https?:\/\//i.test(publicBase)) {
    throw new CdnImageProviderError(
      "r2_not_configured",
      "R2 inventory sync requires a MEDIA_BUCKET binding and a configured MEDIA_PUBLIC_BASE_URL.",
      503,
    );
  }
  if (locId) {
    const loc = await ctx.db
      .prepare("SELECT id, slug FROM locations WHERE tenant_id = ?1 AND id = ?2")
      .bind(ctx.tenantId, locId)
      .first<{ id: string; slug: string | null }>();
    if (!loc) throw new CdnImageProviderError("forbidden", "Property not found in tenant", 403);
    const locationSlug = loc.slug?.trim() || loc.id;
    return new R2InventoryAdapter(bucket, publicBase, `media/${ctx.tenantId}/${locationSlug}/`);
  }
  return new R2InventoryAdapter(bucket, publicBase, `media/${ctx.tenantId}/`);
}

interface ExistingAsset {
  mediaId: string;
  locationId: string | null;
  assetId: string | null;
  url: string | null;
  filename: string | null;
  width: number | null;
  height: number | null;
  altText: string | null;
  currentVersionId: string | null;
  versionAssetId: string | null;
  versionUrl: string | null;
  metadataStatus: string | null;
}

async function resolveMetadataTable(db: Db): Promise<string> {
  const row = await db
    .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = 'media_assets_metadata'")
    .first();
  return row ? "media_assets_metadata" : "media_asset_metadata";
}

async function loadExistingAssets(
  db: Db,
  tenantId: string,
  locationId: string | null,
  identity: ProviderIdentity,
): Promise<{
  assets: Map<string, ExistingAsset>;
  byProviderId: Map<string, Set<string>>;
  byUrl: Map<string, Set<string>>;
}> {
  const mdTable = await resolveMetadataTable(db);
  const scopeClause = locationId ? "AND (m.location_id = ?2 OR m.location_id IS NULL)" : "";
  const rows = await db
    .prepare(
      `SELECT m.id, m.location_id,
              ${identity.assetIdColumn ? `m.${identity.assetIdColumn}` : "NULL"} AS asset_id,
              ${identity.urlColumn ? `m.${identity.urlColumn}` : "NULL"} AS url,
              m.original_filename, m.width, m.height, m.alt_text,
              md.status AS metadata_status, md.current_version_id AS current_version_id,
              ${identity.assetIdColumn ? `v.${identity.assetIdColumn}` : "NULL"} AS version_asset_id,
              ${identity.urlColumn ? `v.${identity.urlColumn}` : "NULL"} AS version_url
         FROM media_assets m
         LEFT JOIN ${mdTable} md
           ON md.media_asset_id = m.id AND md.tenant_id = m.tenant_id
         LEFT JOIN media_versions v
           ON v.id = md.current_version_id AND v.media_asset_id = m.id
        WHERE m.tenant_id = ?1 ${scopeClause}`,
    )
    .bind(tenantId, ...(locationId ? [locationId] : []))
    .all<Record<string, unknown>>();

  const assets = new Map<string, ExistingAsset>();
  const byProviderId = new Map<string, Set<string>>();
  const byUrl = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string | null | undefined, mediaId: string) => {
    const normalized = typeof key === "string" ? key.trim() : "";
    if (!normalized) return;
    const set = map.get(normalized) ?? new Set<string>();
    set.add(mediaId);
    map.set(normalized, set);
  };

  for (const row of rows.results ?? []) {
    const mediaId = String(row.id ?? "");
    if (!mediaId) continue;
    const asset: ExistingAsset = {
      mediaId,
      locationId: typeof row.location_id === "string" ? row.location_id : null,
      assetId: typeof row.asset_id === "string" ? row.asset_id : null,
      url: typeof row.url === "string" ? row.url : null,
      filename: typeof row.original_filename === "string" ? row.original_filename : null,
      width: typeof row.width === "number" ? row.width : null,
      height: typeof row.height === "number" ? row.height : null,
      altText: typeof row.alt_text === "string" ? row.alt_text : null,
      currentVersionId: typeof row.current_version_id === "string" ? row.current_version_id : null,
      versionAssetId: typeof row.version_asset_id === "string" ? row.version_asset_id : null,
      versionUrl: typeof row.version_url === "string" ? row.version_url : null,
      metadataStatus: typeof row.metadata_status === "string" ? row.metadata_status : null,
    };
    assets.set(mediaId, asset);
    add(byProviderId, asset.assetId, mediaId);
    add(byProviderId, asset.versionAssetId, mediaId);
    add(byUrl, asset.url, mediaId);
    add(byUrl, asset.versionUrl, mediaId);
  }

  const aliases = await db
    .prepare(
      `SELECT media_asset_id, alias_type, alias_value
         FROM media_aliases
        WHERE tenant_id = ?1 AND alias_type IN (?2, ?3)`,
    )
    .bind(tenantId, identity.providerAliasType, identity.urlAliasType)
    .all<{ media_asset_id: string; alias_type: string; alias_value: string }>();
  for (const alias of aliases.results ?? []) {
    const mediaId = String(alias.media_asset_id ?? "");
    if (!assets.has(mediaId)) continue;
    if (alias.alias_type === identity.providerAliasType) add(byProviderId, alias.alias_value, mediaId);
    else add(byUrl, alias.alias_value, mediaId);
  }
  return { assets, byProviderId, byUrl };
}

async function linkProviderAlias(
  db: Db,
  input: {
    tenantId: string;
    mediaId: string;
    aliasType: string;
    aliasValue: string;
    actor: string;
    note: string;
  },
): Promise<void> {
  const existing = await db
    .prepare(
      `SELECT media_asset_id FROM media_aliases
        WHERE tenant_id = ?1 AND alias_type = ?2 AND alias_value = ?3`,
    )
    .bind(input.tenantId, input.aliasType, input.aliasValue)
    .first<{ media_asset_id: string }>();
  if (existing) {
    if (existing.media_asset_id !== input.mediaId) {
      throw new Error(`alias_conflict:${input.aliasType}`);
    }
    return;
  }
  const id = await stableAliasId(input.tenantId, input.mediaId, input.aliasType, input.aliasValue);
  await db
    .prepare(
      `INSERT INTO media_aliases (id, tenant_id, media_asset_id, alias_type, alias_value)
       VALUES (?1, ?2, ?3, ?4, ?5)`,
    )
    .bind(id, input.tenantId, input.mediaId, input.aliasType, input.aliasValue)
    .run();
  await db
    .prepare(
      `INSERT INTO media_revisions
         (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
          target_table, target_id, actor, note, metadata_json)
       VALUES (?1, ?2, ?3, 'link_existing', NULL, NULL, NULL, NULL, ?4, ?5, ?6)`,
    )
    .bind(
      crypto.randomUUID(),
      input.tenantId,
      input.mediaId,
      input.actor,
      input.note,
      JSON.stringify({ source: "cdn_image_sync", aliasType: input.aliasType, aliasValue: input.aliasValue }),
    )
    .run();
}

async function readLastProviderSyncMetadata(
  db: Db,
  tenantId: string,
  mediaId: string,
): Promise<{ providerAltText?: string; lastUrl?: string }> {
  const row = await db
    .prepare(
      `SELECT metadata_json FROM media_revisions
        WHERE tenant_id = ?1 AND media_asset_id = ?2
          AND json_extract(metadata_json, '$.source') = 'cdn_image_sync'
          AND json_type(metadata_json, '$.provider') = 'text'
        ORDER BY created_at DESC, rowid DESC
        LIMIT 1`,
    )
    .bind(tenantId, mediaId)
    .first<{ metadata_json: string | null }>();
  if (!row?.metadata_json) return {};
  try {
    const parsed = JSON.parse(row.metadata_json) as Record<string, unknown>;
    return {
      providerAltText: typeof parsed.providerAltText === "string" ? parsed.providerAltText : undefined,
      lastUrl: typeof parsed.nextUrl === "string" ? parsed.nextUrl
        : typeof parsed.url === "string" ? parsed.url : undefined,
    };
  } catch {
    return {};
  }
}

async function stableMediaId(
  tenantId: string,
  provider: CdnImageSyncProvider,
  providerId: string,
): Promise<string> {
  const identity = PROVIDER_IDENTITIES[provider];
  const source = new TextEncoder().encode(`${tenantId}\0${provider}\0${providerId}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", source));
  const hex = Array.from(digest.slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${identity.mediaIdPrefix}-${hex}`;
}

interface ReconcileResult {
  counts: CdnImageSyncCounts;
  items: CdnImageSyncResponse["items"];
}

async function reconcileInventory(
  db: Db,
  ctx: {
    tenantId: string;
    locationId: string | null;
    actor: string;
    provider: CdnImageSyncProvider;
    inventory: ProviderInventoryImage[];
  },
): Promise<ReconcileResult> {
  const identity = PROVIDER_IDENTITIES[ctx.provider];
  const { assets, byProviderId, byUrl } = await loadExistingAssets(
    db, ctx.tenantId, ctx.locationId, identity,
  );
  const mdTable = await resolveMetadataTable(db);
  const items: CdnImageSyncResponse["items"] = {
    added: [], updated: [], unchanged: [], missing: [], failed: [],
  };
  const inventoryProviderIds = new Set<string>();
  const matchedMediaIds = new Set<string>();

  for (const image of ctx.inventory) {
    const providerId = image.providerId.trim();
    const url = image.url.trim();
    const base: Omit<CdnImageSyncItem, "status"> = {
      providerId,
      mediaAssetId: null,
      filename: image.filename,
      url,
    };
    if (!providerId || !/^https?:\/\//i.test(url)) {
      items.failed.push({ ...base, status: "failed", error: "invalid_provider_image", message: "Provider image lacked a stable id or valid HTTP(S) URL" });
      continue;
    }
    if (inventoryProviderIds.has(providerId)) {
      // Duplicate provider id in the same inventory snapshot; do not double-register.
      continue;
    }
    inventoryProviderIds.add(providerId);

    try {
      const candidates = new Set<string>([
        ...(byProviderId.get(providerId) ?? []),
        ...(byUrl.get(url) ?? []),
      ]);

      if (candidates.size > 1) {
        items.failed.push({
          ...base,
          status: "failed",
          error: "ambiguous_provider_identity",
          message: `Provider image maps to multiple D1 assets (${[...candidates].join(", ")})`,
        });
        continue;
      }

      if (candidates.size === 1) {
        const mediaId = [...candidates][0];
        const existing = assets.get(mediaId)!;
        base.mediaAssetId = mediaId;
        base.filename = image.filename ?? existing.filename;
        const isRetired = existing.metadataStatus === "retired";
        const lastSync = isRetired ? {} : await readLastProviderSyncMetadata(db, ctx.tenantId, mediaId);
        const lastProviderAltText = lastSync.providerAltText;
        const altTextManaged = isRetired
          ? false
          : existing.altText === null || existing.altText === lastProviderAltText;
        const shouldUpdateAltText =
          altTextManaged && image.altText !== null && existing.altText !== image.altText;
        const filenameChanged = image.filename !== null && image.filename !== existing.filename;
        const urlChanged = identity.urlColumn
          ? existing.url !== url || existing.versionUrl !== url
          : lastSync.lastUrl !== undefined && lastSync.lastUrl !== url;
        const assetIdChanged = Boolean(identity.assetIdColumn) && (
          existing.assetId !== providerId || existing.versionAssetId !== providerId
        );
        const widthChanged = image.width !== null && existing.width !== image.width;
        const heightChanged = image.height !== null && existing.height !== image.height;
        const changed = !isRetired && (
          urlChanged || assetIdChanged || filenameChanged || shouldUpdateAltText || widthChanged || heightChanged
        );

        matchedMediaIds.add(mediaId);
        if (changed) {
          const changedFields = [
            ...(urlChanged ? ["url"] : []),
            ...(assetIdChanged ? ["providerId"] : []),
            ...(filenameChanged ? ["filename"] : []),
            ...(shouldUpdateAltText ? ["altText"] : []),
            ...(widthChanged ? ["width"] : []),
            ...(heightChanged ? ["height"] : []),
          ];
          const setClauses: string[] = [];
          const updateParams: unknown[] = [mediaId, ctx.tenantId];
          let paramIndex = 3;
          if (identity.assetIdColumn) {
            setClauses.push(`${identity.assetIdColumn} = ?${paramIndex++}`);
            updateParams.push(providerId);
          }
          if (identity.urlColumn) {
            setClauses.push(`${identity.urlColumn} = ?${paramIndex++}`);
            updateParams.push(url);
          }
          setClauses.push(
            `original_filename = ?${paramIndex++}`,
            `width = ?${paramIndex++}`,
            `height = ?${paramIndex++}`,
            `alt_text = ?${paramIndex++}`,
            `updated_at = datetime('now')`,
          );
          updateParams.push(
            image.filename ?? existing.filename,
            image.width ?? existing.width,
            image.height ?? existing.height,
            shouldUpdateAltText ? image.altText : existing.altText,
          );
          await db.batch([
            db.prepare(
              `UPDATE media_assets
                  SET ${setClauses.join(",\n                      ")}
                WHERE id = ?1 AND tenant_id = ?2`,
            ).bind(...updateParams),
            ...(existing.currentVersionId && identity.assetIdColumn && identity.urlColumn
              ? [db.prepare(
                  `UPDATE media_versions
                      SET ${identity.assetIdColumn} = ?3, ${identity.urlColumn} = ?4
                    WHERE id = ?1 AND media_asset_id = ?2`,
                ).bind(existing.currentVersionId, mediaId, providerId, url)]
              : []),
            db.prepare(
              `INSERT INTO media_revisions
                 (id, tenant_id, media_asset_id, action, from_version_id, to_version_id,
                  target_table, target_id, actor, note, metadata_json)
               VALUES (?1, ?2, ?3, 'link_existing', NULL, ?4, NULL, NULL, ?5, ?6, ?7)`,
            ).bind(
              crypto.randomUUID(), ctx.tenantId, mediaId, existing.currentVersionId,
              ctx.actor, `CDN image sync reconciled ${changedFields.join(", ")}`,
              JSON.stringify({
                source: "cdn_image_sync",
                provider: ctx.provider,
                providerId,
                previousUrl: lastSync.lastUrl ?? existing.url,
                nextUrl: url,
                changedFields,
                filename: image.filename,
                width: image.width,
                height: image.height,
                providerAltText: shouldUpdateAltText
                  ? image.altText
                  : (lastProviderAltText !== undefined && existing.altText === lastProviderAltText ? lastProviderAltText : undefined),
                editorialAltTextPreserved: !shouldUpdateAltText && existing.altText !== null,
              }),
            ),
          ]);
          await linkProviderAlias(db, {
            tenantId: ctx.tenantId,
            mediaId,
            aliasType: identity.providerAliasType,
            aliasValue: providerId,
            actor: ctx.actor,
            note: `CDN image sync provider identity (${ctx.provider})`,
          });
          if (urlChanged) {
            await linkProviderAlias(db, {
              tenantId: ctx.tenantId,
              mediaId,
              aliasType: identity.urlAliasType,
              aliasValue: url,
              actor: ctx.actor,
              note: `CDN image sync provider URL (${ctx.provider})`,
            });
          }
          existing.url = url;
          existing.assetId = providerId;
          existing.versionUrl = url;
          existing.versionAssetId = providerId;
          existing.filename = image.filename ?? existing.filename;
          existing.width = image.width ?? existing.width;
          existing.height = image.height ?? existing.height;
          if (shouldUpdateAltText) existing.altText = image.altText;
          addMap(byProviderId, providerId, mediaId);
          addMap(byUrl, url, mediaId);
          items.updated.push({ ...base, status: "updated" });
        } else {
          items.unchanged.push({ ...base, status: "unchanged" });
        }
        continue;
      }

      // New provider image: register a new logical D1 media asset.
      let mediaId = await stableMediaId(ctx.tenantId, ctx.provider, providerId);
      if (assets.has(mediaId)) {
        mediaId = `${mediaId}-${crypto.randomUUID().slice(0, 8)}`;
      }
      const file: MediaFileInput = {
        sourceUrl: url,
        // Only Squarespace uses the legacy squarespace_asset_id column for identity.
        sourceAssetId: identity.assetIdColumn ? providerId : undefined,
        mimeType: image.mimeType,
      };
      await createMediaAsset(db as unknown as D1Database, {
        tenantId: ctx.tenantId,
        locationId: ctx.locationId,
        kind: "image",
        mediaId,
        versionId: `${mediaId}:v1`,
        version: 1,
        originalFilename: image.filename,
        width: image.width,
        height: image.height,
        altText: image.altText,
        file,
        checkDuplicate: false,
        metadata: {
          caption: image.caption,
          tags: image.tags.length ? image.tags : undefined,
        },
        actor: ctx.actor,
        note: `Registered from ${ctx.provider} CDN inventory sync`,
        metadataJson: JSON.stringify({
          source: "cdn_image_sync",
          provider: ctx.provider,
          providerId,
          url,
          filename: image.filename,
          width: image.width,
          height: image.height,
          providerAltText: image.altText,
          providerMetadata: image.metadata,
        }),
      });
      await linkProviderAlias(db, {
        tenantId: ctx.tenantId,
        mediaId,
        aliasType: identity.providerAliasType,
        aliasValue: providerId,
        actor: ctx.actor,
        note: `CDN image sync provider identity (${ctx.provider})`,
      });
      await linkProviderAlias(db, {
        tenantId: ctx.tenantId,
        mediaId,
        aliasType: identity.urlAliasType,
        aliasValue: url,
        actor: ctx.actor,
        note: `CDN image sync provider URL (${ctx.provider})`,
      });
      const created: ExistingAsset = {
        mediaId,
        locationId: ctx.locationId,
        assetId: providerId,
        url,
        filename: image.filename,
        width: image.width,
        height: image.height,
        altText: image.altText,
        currentVersionId: `${mediaId}:v1`,
        versionAssetId: providerId,
        versionUrl: url,
        metadataStatus: "active",
      };
      assets.set(mediaId, created);
      addMap(byProviderId, providerId, mediaId);
      addMap(byUrl, url, mediaId);
      matchedMediaIds.add(mediaId);
      items.added.push({ ...base, mediaAssetId: mediaId, status: "added" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      items.failed.push({
        ...base,
        status: "failed",
        error: message.startsWith("alias_conflict:") ? "alias_conflict" : "reconcile_failed",
        message,
      });
    }
  }

  // Report provider-linked D1 assets absent from the inventory snapshot.
  // Never delete rows or existing placements/assignments.
  // Exclude assets matched in this run so stale/historical aliases do not
  // produce false "missing" reports for assets that still exist in inventory.
  const missingMediaIds = new Set<string>();
  for (const [providerId, mediaIds] of byProviderId.entries()) {
    if (inventoryProviderIds.has(providerId)) continue;
    for (const mediaId of mediaIds) {
      if (matchedMediaIds.has(mediaId) || missingMediaIds.has(mediaId)) continue;
      missingMediaIds.add(mediaId);
      const asset = assets.get(mediaId);
      const currentProviderId = asset?.assetId ?? asset?.versionAssetId ?? providerId;
      items.missing.push({
        providerId: currentProviderId,
        mediaAssetId: mediaId,
        filename: asset?.filename ?? null,
        url: asset?.url ?? null,
        status: "missing",
        error: "not_in_provider_inventory",
        message: "External asset was not present in the provider inventory; D1 record and assignments were preserved.",
      });
    }
  }

  return {
    counts: {
      totalProviderImages: inventoryProviderIds.size,
      added: items.added.length,
      updated: items.updated.length,
      unchanged: items.unchanged.length,
      missing: items.missing.length,
      failed: items.failed.length,
    },
    items,
  };
}

function addMap(map: Map<string, Set<string>>, key: string | null, mediaId: string): void {
  if (!key) return;
  const set = map.get(key) ?? new Set<string>();
  set.add(mediaId);
  map.set(key, set);
}

async function recordAudit(
  db: Db,
  input: {
    tenantId: string;
    actor: string;
    action: "cdn_images_synced" | "cdn_images_sync_failed";
    targetId: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  },
): Promise<string | null> {
  const id = crypto.randomUUID();
  const metadata = JSON.stringify(redactAuditMetadata(input.metadata).metadata);
  try {
    await db
      .prepare(
        `INSERT INTO audit_logs
           (id, tenant_id, actor, action, target_type, target_id, metadata_json, created_at)
         VALUES (?1, ?2, ?3, ?4, 'cdn_image_sync', ?5, ?6, ?7)`,
      )
      .bind(id, input.tenantId, input.actor, input.action, input.targetId, metadata, input.createdAt)
      .run();
    return id;
  } catch {
    return null;
  }
}

export interface CdnImageSyncDeps {
  /** Injectable inventory adapter factory for tests. */
  resolveAdapter?: (ctx: AdapterContext) => Promise<CdnImageInventoryAdapter>;
}

export async function syncCdnImages(
  request: Request,
  env: SyncEnv,
  deps: CdnImageSyncDeps = {},
): Promise<Response> {
  if (request.method !== "POST") {
    return fail(405, "method_not_allowed", {}, { Allow: "POST" });
  }

  const principal = await authorizeScopedRequest(request, env, "admin");
  if (principal instanceof Response) return principal;
  if (principal.canManageUsers === false) {
    return fail(403, "sync_requires_admin");
  }

  const db = getDb(env) as unknown as Db | null;
  if (!db) return fail(503, "D1 not configured");

  const rawText = await request.text().catch(() => "");
  if (rawText.length > 16_384) return fail(413, "body_too_large");
  let rawBody: unknown = {};
  if (rawText.trim()) {
    try { rawBody = JSON.parse(rawText); }
    catch { return fail(400, "invalid_body"); }
  }
  const parsed = cdnImageSyncRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "invalid_body");

  const queryLoc = requestedProperty(request);
  if (queryLoc instanceof Response) return queryLoc;
  const bodyLoc = parsed.data.locationId;
  if (queryLoc && bodyLoc && queryLoc !== bodyLoc) {
    return fail(400, "conflicting_location_scope");
  }
  const effectiveLocationId = bodyLoc ?? queryLoc ?? null;
  const denied = await verifyLocationAuthorized(principal, effectiveLocationId, db);
  if (denied) return denied;

  const tenantId = principal.tenantId;
  const actor = principal.email || principal.sub || "admin";
  const syncedAt = new Date().toISOString();
  const ctx: AdapterContext = { db, env, tenantId, principal, locationId: effectiveLocationId };

  let adapter: CdnImageInventoryAdapter;
  try {
    adapter = deps.resolveAdapter
      ? await deps.resolveAdapter(ctx)
      : await resolveInventoryAdapter(ctx);
  } catch (error) {
    const code = error instanceof CdnImageProviderError ? error.code : "provider_adapter_failed";
    const status = error instanceof CdnImageProviderError ? error.status : 500;
    const message = error instanceof Error ? error.message : String(error);
    const auditId = await recordAudit(db, {
      tenantId, actor, action: "cdn_images_sync_failed",
      targetId: effectiveLocationId ?? "portfolio",
      metadata: { provider: null, locationId: effectiveLocationId, errorCode: code, syncedAt },
      createdAt: syncedAt,
    });
    return fail(status, code, { message, auditId });
  }

  if (parsed.data.expectedProvider && parsed.data.expectedProvider !== adapter.provider) {
    return fail(409, "storage_provider_conflict", {
      expectedProvider: parsed.data.expectedProvider,
      configuredProvider: adapter.provider,
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INVENTORY_TIMEOUT_MS);
  let inventory: ProviderInventoryImage[];
  try {
    inventory = await adapter.listImages(controller.signal);
    if (inventory.length > MAX_INVENTORY_IMAGES) {
      throw new CdnImageProviderError(
        "inventory_limit_exceeded",
        `Provider inventory exceeded ${MAX_INVENTORY_IMAGES} images; narrow the scope before syncing.`,
        400,
      );
    }
  } catch (error) {
    const code = error instanceof CdnImageProviderError
      ? error.code
      : error instanceof SquarespaceError ? `squarespace_${error.code}` : "provider_inventory_failed";
    const message = error instanceof Error ? error.message : String(error);
    const auditId = await recordAudit(db, {
      tenantId, actor, action: "cdn_images_sync_failed",
      targetId: effectiveLocationId ?? "portfolio",
      metadata: { provider: adapter.provider, locationId: effectiveLocationId, errorCode: code, syncedAt },
      createdAt: syncedAt,
    });
    return fail(502, code, { message, auditId });
  } finally {
    clearTimeout(timer);
  }

  let result: ReconcileResult;
  try {
    result = await reconcileInventory(db, {
      tenantId, locationId: effectiveLocationId, actor,
      provider: adapter.provider, inventory,
    });
  } catch (error) {
    const auditId = await recordAudit(db, {
      tenantId, actor, action: "cdn_images_sync_failed",
      targetId: effectiveLocationId ?? "portfolio",
      metadata: {
        provider: adapter.provider,
        locationId: effectiveLocationId,
        errorCode: "reconcile_failed",
        message: error instanceof Error ? error.message : String(error),
        syncedAt,
      },
      createdAt: syncedAt,
    });
    return fail(500, "cdn_image_sync_failed", {
      message: error instanceof Error ? error.message : String(error),
      auditId,
    });
  }

  const auditId = await recordAudit(db, {
    tenantId, actor, action: "cdn_images_synced",
    targetId: effectiveLocationId ?? "portfolio",
    metadata: {
      provider: adapter.provider,
      locationId: effectiveLocationId,
      counts: result.counts,
      syncedAt,
    },
    createdAt: syncedAt,
  });
  const auditError = auditId ? undefined : "audit_log_write_failed";

  const response: CdnImageSyncResponse = {
    provider: adapter.provider,
    ok: result.counts.failed === 0 && !auditError,
    locationId: effectiveLocationId,
    storageProviderSetting: adapter.provider,
    syncedAt,
    auditId,
    ...(auditError ? { auditError } : {}),
    counts: result.counts,
    items: result.items,
  };
  return json(response, 200);
}
