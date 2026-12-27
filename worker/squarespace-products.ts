/**
 * COW-186 Squarespace Products API v2 adapter.
 *
 * Thin, isolated client for the approved production image destination: one
 * hidden, non-selling SERVICE product per room type, mapped in D1
 * (squarespace_room_products) via the Mews room category UUID stored as the
 * product SKU. The adapter only uploads images, polls their processing status
 * and reads the resulting CDN image record. It never creates or deletes
 * products, never syncs the catalog, and is only reachable from the authorized
 * admin write layer. Guest requests never call Squarespace.
 *
 * API shape (Commerce OpenAPI 3.1.1, v2):
 *   POST /v2/commerce/products/{productId}/images
 *     -> 202 Accepted { imageId } (async; no CDN URL yet)
 *   GET  /v2/commerce/products/{productId}/images/{imageId}/status
 *     -> { status: QUEUED | PROCESSING | READY | ERROR }
 *   GET  /v2/commerce/products/{productIdCsvs}
 *     -> ProductListResponseV2 { products: [...] } (there is no single-product
 *        GET; unwrap the list and find the product by id)
 *
 * The upload response never carries the delivery URL. Once an image reports
 * READY, the product is read and the ProductImage supplies url, altText and
 * originalSize (dimensions), so no local image-header parsing is required.
 */

export const DEFAULT_SQUARESPACE_API_BASE_URL = "https://api.squarespace.com";

/** Required by the v2 spec alongside Authorization: Bearer on every request. */
const USER_AGENT = "REVREBEL Urban Cowboy Booking Engine (COW-186 admin media uploads)";

/** Field name for the binary part of the multipart image upload. */
const UPLOAD_FILE_FIELD = "file";

export type SquarespaceImageStatus = "QUEUED" | "PROCESSING" | "READY" | "ERROR";

export interface SquarespaceUploadFile {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
}

export interface SquarespaceProductImage {
  id: string;
  url: string;
  altText: string | null;
  orderIndex: number | null;
  width: number | null;
  height: number | null;
}

export type SquarespaceErrorCode =
  | "not_configured"
  | "auth_failed"
  | "rate_limited"
  | "image_limit_reached"
  | "not_found"
  | "provider_error"
  | "network_error"
  | "invalid_response";

/** Machine-readable, actionable provider failure. `status` is the HTTP status or 0 for network errors. */
export class SquarespaceError extends Error {
  readonly code: SquarespaceErrorCode;
  readonly status: number;
  readonly retryAfterMs: number | null;
  readonly providerMessage: string | null;

  constructor(
    code: SquarespaceErrorCode,
    message: string,
    options: { status?: number; retryAfterMs?: number | null; providerMessage?: string | null } = {},
  ) {
    super(message);
    this.name = "SquarespaceError";
    this.code = code;
    this.status = options.status ?? 0;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.providerMessage = options.providerMessage ?? null;
  }
}

export interface SquarespaceClientEnv {
  SQUARESPACE_API_KEY?: string;
  SQUARESPACE_API_BASE_URL?: string;
}

export interface SquarespaceProductImageInput {
  id?: unknown;
  url?: unknown;
  altText?: unknown;
  orderIndex?: unknown;
  originalSize?: unknown;
}

function requireConfig(env: SquarespaceClientEnv): { apiKey: string; baseUrl: string } {
  const apiKey = env.SQUARESPACE_API_KEY?.trim();
  if (!apiKey) {
    throw new SquarespaceError(
      "not_configured",
      "SQUARESPACE_API_KEY is not configured for this Worker",
    );
  }
  const baseUrl = (env.SQUARESPACE_API_BASE_URL?.trim() || DEFAULT_SQUARESPACE_API_BASE_URL).replace(/\/+$/, "");
  return { apiKey, baseUrl };
}

async function readErrorMessage(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object") {
      const record = body as Record<string, unknown>;
      for (const key of ["message", "error", "title"]) {
        const value = record[key];
        if (typeof value === "string" && value.trim()) return value.trim().slice(0, 500);
      }
    }
  } catch {
    // Non-JSON provider error bodies fall through to the status text.
  }
  return response.statusText?.trim() || null;
}

function retryAfterMs(response: Response): number | null {
  const raw = response.headers.get("retry-after");
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  return null;
}

function throwForStatus(response: Response, providerMessage: string | null): never {
  if (response.status === 401 || response.status === 403) {
    throw new SquarespaceError(
      "auth_failed",
      "Squarespace rejected the API key (check SQUARESPACE_API_KEY permissions)",
      { status: response.status, providerMessage },
    );
  }
  if (response.status === 404) {
    throw new SquarespaceError(
      "not_found",
      "Squarespace product or image was not found (verify the room-type product mapping)",
      { status: response.status, providerMessage },
    );
  }
  if (response.status === 409) {
    throw new SquarespaceError(
      "image_limit_reached",
      "Squarespace product image limit reached (100 images per product); curate images in Squarespace before uploading more",
      { status: response.status, providerMessage },
    );
  }
  if (response.status === 429) {
    throw new SquarespaceError(
      "rate_limited",
      "Squarespace rate limit reached; retry the upload shortly",
      { status: response.status, retryAfterMs: retryAfterMs(response), providerMessage },
    );
  }
  throw new SquarespaceError(
    "provider_error",
    `Squarespace request failed (${response.status})`,
    { status: response.status, providerMessage },
  );
}

export interface SquarespaceInventoryImage extends SquarespaceProductImage {}

export interface SquarespaceClient {
  /** Upload a binary and return the accepted (async) image id. */
  uploadProductImage(
    productId: string,
    file: SquarespaceUploadFile,
    signal?: AbortSignal,
  ): Promise<{ imageId: string }>;
  /** Poll the async processing status of an uploaded image. */
  fetchImageStatus(
    productId: string,
    imageId: string,
    signal?: AbortSignal,
  ): Promise<SquarespaceImageStatus>;
  /** Read the READY image record (url, altText, dimensions) from the product. */
  fetchProductImage(
    productId: string,
    imageId: string,
    signal?: AbortSignal,
  ): Promise<SquarespaceProductImage>;
  /**
   * Inventory API for COW-212 CDN image sync: read all images attached to the
   * supplied product IDs in one `GET /v2/commerce/products/{productIdCsvs}`.
   * Optional so legacy upload-only client fakes stay valid.
   */
  listProductImages?(
    productIds: string[],
    signal?: AbortSignal,
  ): Promise<SquarespaceInventoryImage[]>;
}

/** Parse every product image from a `ProductListResponseV2` payload. */
export function parseSquarespaceProductImages(payload: unknown): SquarespaceInventoryImage[] {
  if (!payload || typeof payload !== "object") {
    throw new SquarespaceError("invalid_response", "Squarespace inventory response was not an object");
  }
  const products = (payload as { products?: unknown }).products;
  if (!Array.isArray(products)) {
    throw new SquarespaceError("invalid_response", "Squarespace inventory response had no products array");
  }
  const images: SquarespaceInventoryImage[] = [];
  const seen = new Set<string>();
  for (const entry of products) {
    if (!entry || typeof entry !== "object" || !Array.isArray((entry as Record<string, unknown>).images)) continue;
    for (const raw of (entry as { images: unknown[] }).images) {
      if (!raw || typeof raw !== "object") continue;
      const image = raw as Record<string, unknown>;
      const id = typeof image.id === "string" ? image.id.trim() : "";
      const url = typeof image.url === "string" ? image.url.trim() : "";
      if (!id || !/^https?:\/\//i.test(url)) continue;
      const dedupeKey = `${id}\0${url}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const { width, height } = parseSquarespaceDimensions(image.originalSize);
      const altText = typeof image.altText === "string" && image.altText.trim() ? image.altText.trim() : null;
      const orderIndex =
        typeof image.orderIndex === "number" && Number.isInteger(image.orderIndex) ? image.orderIndex : null;
      images.push({ id, url, altText, orderIndex, width, height });
    }
  }
  return images;
}

/**
 * Parse `ProductImage.originalSize` into pixel dimensions. The spec exposes no
 * strict primitive; accept `{width,height}` (number or string) and `"WxH"`
 * strings so a provider shape change degrades to null dimensions instead of
 * failing an otherwise successful upload.
 */
export function parseSquarespaceDimensions(originalSize: unknown): {
  width: number | null;
  height: number | null;
} {
  const asInt = (value: unknown): number | null => {
    if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
    if (typeof value === "string") {
      const parsed = Number(value);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
    return null;
  };
  if (originalSize && typeof originalSize === "object") {
    const record = originalSize as { width?: unknown; height?: unknown };
    const width = asInt(record.width);
    const height = asInt(record.height);
    if (width != null || height != null) return { width, height };
  }
  if (typeof originalSize === "string") {
    const match = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(originalSize.trim());
    if (match) return { width: Number(match[1]), height: Number(match[2]) };
  }
  return { width: null, height: null };
}

/**
 * Parse the image processing status payload. Unknown or missing statuses stay
 * PROCESSING-semantic: polling continues until the request's poll budget
 * expires rather than aborting a healthy upload early.
 */
export function parseSquarespaceImageStatus(payload: unknown): SquarespaceImageStatus {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    for (const key of ["status", "imageStatus", "state", "imageState"]) {
      const raw = record[key];
      if (typeof raw === "string") {
        const normalized = raw.trim().toUpperCase();
        if (normalized === "QUEUED" || normalized === "PENDING") return "QUEUED";
        if (normalized === "PROCESSING" || normalized === "IN_PROGRESS") return "PROCESSING";
        if (normalized === "READY" || normalized === "COMPLETED" || normalized === "DONE") return "READY";
        if (normalized === "ERROR" || normalized === "FAILED") return "ERROR";
      }
    }
  }
  return "PROCESSING";
}

function parseProductImagePayload(
  productId: string,
  imageId: string,
  payload: unknown,
): SquarespaceProductImage {
  if (!payload || typeof payload !== "object") {
    throw new SquarespaceError("invalid_response", "Squarespace product response was not an object");
  }
  const body = payload as { products?: unknown };
  const products = Array.isArray(body.products) ? body.products : [];
  const product = products.find(
    (entry): entry is Record<string, unknown> =>
      !!entry && typeof entry === "object" && (entry as Record<string, unknown>).id === productId,
  );
  if (!product) {
    throw new SquarespaceError("not_found", `Squarespace product ${productId} was not returned`);
  }
  const images = Array.isArray(product.images) ? product.images : [];
  const image = images.find(
    (entry): entry is Record<string, unknown> =>
      !!entry && typeof entry === "object" && (entry as Record<string, unknown>).id === imageId,
  );
  if (!image) {
    throw new SquarespaceError(
      "not_found",
      `Image ${imageId} was not present on Squarespace product ${productId}`,
    );
  }
  const url = typeof image.url === "string" ? image.url.trim() : "";
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new SquarespaceError("invalid_response", "Squarespace image record carried no usable CDN URL");
  }
  const dimensions = parseSquarespaceDimensions(image.originalSize);
  const altText = typeof image.altText === "string" && image.altText.trim() ? image.altText : null;
  const orderIndex =
    typeof image.orderIndex === "number" && Number.isInteger(image.orderIndex) ? image.orderIndex : null;
  return { id: imageId, url, altText, orderIndex, ...dimensions };
}

// ---------------------------------------------------------------------------
// COW-186 backfill helpers (scripts/sync-squarespace-products.mjs).
// Pure functions so the mapping plan is reviewable and testable without a live
// Squarespace connection. They never run inside a request path.
// ---------------------------------------------------------------------------

export interface SquarespaceProductRecord {
  id: string;
  name: string;
  /** SKU of each variant; the Mews room category UUID is the mapping key. */
  skus: string[];
}

/** Parse one page of `GET /v2/commerce/products?type=SERVICE` plus its cursor. */
export function parseServiceProductsPage(payload: unknown): {
  products: SquarespaceProductRecord[];
  cursor: string | null;
} {
  if (!payload || typeof payload !== "object") return { products: [], cursor: null };
  const body = payload as { products?: unknown; cursor?: unknown; pagination?: unknown };
  const rawProducts = Array.isArray(body.products) ? body.products : [];
  const products: SquarespaceProductRecord[] = [];
  for (const entry of rawProducts) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as { id?: unknown; name?: unknown; variants?: unknown; sku?: unknown };
    const id = typeof record.id === "string" ? record.id.trim() : "";
    if (!id) continue;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const skus = new Set<string>();
    if (typeof record.sku === "string" && record.sku.trim()) skus.add(record.sku.trim());
    if (Array.isArray(record.variants)) {
      for (const variant of record.variants) {
        if (!variant || typeof variant !== "object") continue;
        const sku = (variant as { sku?: unknown }).sku;
        if (typeof sku === "string" && sku.trim()) skus.add(sku.trim());
      }
    }
    products.push({ id, name, skus: [...skus] });
  }
  let cursor: string | null = null;
  if (typeof body.cursor === "string" && body.cursor.trim()) cursor = body.cursor.trim();
  else if (body.pagination && typeof body.pagination === "object") {
    const paginationCursor = (body.pagination as { cursor?: unknown }).cursor;
    if (typeof paginationCursor === "string" && paginationCursor.trim()) cursor = paginationCursor.trim();
  }
  return { products, cursor };
}

export interface MappingRoomType {
  id: string;
  name: string;
  /** room_types.mews_room_category_id; rooms without one cannot be mapped. */
  mewsSku: string | null;
}

export interface SquarespaceMappingPlan {
  rows: Array<{
    tenantId: string;
    roomTypeId: string;
    roomName: string;
    mewsSku: string;
    squarespaceProductId: string;
    productName: string;
  }>;
  unresolvedRooms: Array<{ roomTypeId: string; roomName: string; mewsSku: string | null; reason: string }>;
  unmappedProducts: Array<{ squarespaceProductId: string; productName: string; skus: string[] }>;
}

/**
 * Reconcile room types against the pre-built SERVICE products. Room identity
 * resolves through the Mews SKU exactly; zero or several matches both fail for
 * that room, and a product is never invented to fill a gap. Duplicate SKU
 * ownership across products is reported, never resolved by position.
 */
export function buildSquarespaceProductMappingPlan(
  tenantId: string,
  roomTypes: MappingRoomType[],
  products: SquarespaceProductRecord[],
): SquarespaceMappingPlan {
  const skuOwners = new Map<string, SquarespaceProductRecord[]>();
  for (const product of products) {
    for (const sku of product.skus) {
      const owners = skuOwners.get(sku) ?? [];
      owners.push(product);
      skuOwners.set(sku, owners);
    }
  }
  const plan: SquarespaceMappingPlan = { rows: [], unresolvedRooms: [], unmappedProducts: [] };
  const matchedProductIds = new Set<string>();
  for (const room of roomTypes) {
    if (!room.mewsSku) {
      plan.unresolvedRooms.push({
        roomTypeId: room.id,
        roomName: room.name,
        mewsSku: null,
        reason: "room type has no mews_room_category_id (Mews SKU); import it from Mews first",
      });
      continue;
    }
    const owners = skuOwners.get(room.mewsSku) ?? [];
    if (owners.length === 0) {
      plan.unresolvedRooms.push({
        roomTypeId: room.id,
        roomName: room.name,
        mewsSku: room.mewsSku,
        reason: "no SERVICE product carries this SKU",
      });
      continue;
    }
    if (owners.length > 1) {
      plan.unresolvedRooms.push({
        roomTypeId: room.id,
        roomName: room.name,
        mewsSku: room.mewsSku,
        reason: `ambiguous: ${owners.length} products carry this SKU (${owners.map((o) => o.id).join(", ")})`,
      });
      continue;
    }
    const product = owners[0];
    matchedProductIds.add(product.id);
    plan.rows.push({
      tenantId,
      roomTypeId: room.id,
      roomName: room.name,
      mewsSku: room.mewsSku,
      squarespaceProductId: product.id,
      productName: product.name,
    });
  }
  for (const product of products) {
    if (!matchedProductIds.has(product.id)) {
      plan.unmappedProducts.push({
        squarespaceProductId: product.id,
        productName: product.name,
        skus: product.skus,
      });
    }
  }
  return plan;
}

export function renderSquarespaceMappingSql(plan: SquarespaceMappingPlan): string {
  const lines = [
    "-- COW-186 Squarespace room-type product mapping.",
    "-- Generated by scripts/sync-squarespace-products.mjs; review before applying.",
    "-- Idempotent upsert keyed on (tenant_id, room_type_id). The UNIQUE",
    "-- (tenant_id, mews_sku) and (tenant_id, squarespace_product_id) constraints",
    "-- reject a row that would steal another room's product.",
  ];
  for (const row of plan.rows) {
    lines.push(
      `INSERT INTO squarespace_room_products (tenant_id, room_type_id, mews_sku, squarespace_product_id) ` +
        `VALUES (${JSON.stringify(row.tenantId)}, ${JSON.stringify(row.roomTypeId)}, ` +
        `${JSON.stringify(row.mewsSku)}, ${JSON.stringify(row.squarespaceProductId)}) ` +
        `ON CONFLICT (tenant_id, room_type_id) DO UPDATE SET ` +
        `mews_sku = excluded.mews_sku, squarespace_product_id = excluded.squarespace_product_id, ` +
        `updated_at = datetime('now');`,
    );
  }
  if (!plan.rows.length) lines.push("-- No rooms resolved; nothing to insert.");
  return lines.join("\n") + "\n";
}

export function createSquarespaceClient(
  env: SquarespaceClientEnv,
  fetchImpl: typeof fetch = fetch,
): SquarespaceClient {
  // Validate configuration eagerly so the endpoint can surface a 503 before
  // touching any request payload.
  const config = requireConfig(env);

  async function squarespaceFetch(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${config.apiKey}`);
    headers.set("User-Agent", USER_AGENT);
    let response: Response;
    try {
      response = await fetchImpl(config.baseUrl + path, { ...init, headers });
    } catch (error) {
      const aborted = error instanceof Error && /abort/i.test(error.name);
      throw new SquarespaceError(
        "network_error",
        aborted
          ? "Squarespace request timed out or was aborted"
          : `Squarespace request failed before a response arrived (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    if (!response.ok) {
      throwForStatus(response, await readErrorMessage(response));
    }
    return response;
  }

  return {
    async uploadProductImage(productId, file, signal) {
      // Products API v2 accepts only multipart/form-data for image uploads.
      const form = new FormData();
      form.append(
        UPLOAD_FILE_FIELD,
        new File([file.bytes], file.filename, { type: file.mimeType }),
      );
      const response = await squarespaceFetch(
        `/v2/commerce/products/${encodeURIComponent(productId)}/images`,
        { method: "POST", body: form, signal },
      );
      const body: unknown = await response.json().catch(() => null);
      const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
      const imageId =
        typeof record.imageId === "string" ? record.imageId.trim() :
        typeof record.id === "string" ? record.id.trim() : "";
      if (!imageId) {
        throw new SquarespaceError(
          "invalid_response",
          "Squarespace accepted the upload but returned no image id",
        );
      }
      return { imageId };
    },

    async fetchImageStatus(productId, imageId, signal) {
      const response = await squarespaceFetch(
        `/v2/commerce/products/${encodeURIComponent(productId)}/images/${encodeURIComponent(imageId)}/status`,
        { method: "GET", signal },
      );
      const body: unknown = await response.json().catch(() => null);
      return parseSquarespaceImageStatus(body);
    },

    async fetchProductImage(productId, imageId, signal) {
      const response = await squarespaceFetch(
        // No single-product GET exists in v2: the csv endpoint returns
        // ProductListResponseV2, which is unwrapped by id.
        `/v2/commerce/products/${encodeURIComponent(productId)}`,
        { method: "GET", signal },
      );
      const body: unknown = await response.json().catch(() => null);
      return parseProductImagePayload(productId, imageId, body);
    },

    async listProductImages(productIds, signal) {
      // v2 product inventory is read via the comma-separated product id path.
      // Batching keeps the URL bounded for tenants with many mapped products.
      const all: SquarespaceInventoryImage[] = [];
      const seen = new Set<string>();
      const batchSize = 25;
      for (let i = 0; i < productIds.length; i += batchSize) {
        const csv = productIds.slice(i, i + batchSize).map(encodeURIComponent).join(",");
        const response = await squarespaceFetch(
          `/v2/commerce/products/${encodeURIComponent(csv)}`,
          { method: "GET", signal },
        );
        const body: unknown = await response.json().catch(() => null);
        for (const image of parseSquarespaceProductImages(body)) {
          const key = `${image.id}\0${image.url}`;
          if (seen.has(key)) continue;
          seen.add(key);
          all.push(image);
        }
      }
      return all;
    },
  };
}
