export type ImageProvider =
  | "squarespace"
  | "cloudinary"
  | "cloudflare"
  | "none";

export type ImageStorageProvider =
  | "squarespace"
  | "cloudinary"
  | "r2"
  | "none";

export interface ImageConfig {
  /** Service performing delivery-time responsive transformations. */
  provider: ImageProvider;
  /** Repository where newly uploaded photographic assets are stored. */
  storageProvider?: ImageStorageProvider;
  /** Target responsive candidate widths in pixels. */
  widths?: readonly number[];
  /** Explicit compression quality (1-100) for providers that support it. */
  quality?: number;
  /** Required for Cloudinary `fetch` transforms on external origins. */
  cloudinaryCloudName?: string;
  /**
   * SSR-safe local development flag resolved once from the request hostname or
   * environment so server and client renders produce identical URLs.
   */
  isLocalDev?: boolean;
}

export interface AppSettingRecord {
  enabled?: boolean | number | null;
  setting_key?: string;
  settingKey?: string;
  value?: unknown;
}

export interface BuildImageUrlOptions {
  availableFormats?: readonly string[] | null;
  isLocalDev?: boolean;
  kind?: string | null;
  mimeType?: string | null;
  originalWidth?: number | null;
}

export interface BuiltImageUrl {
  transformed: boolean;
  url: string;
}

export interface SafeImageUrlOptions {
  /**
   * Permits `blob:` and raster `data:image/*;base64,...` URLs strictly for
   * trusted local file-picker upload previews. Disabled by default.
   */
  allowLocalPreview?: boolean;
}

export interface IconVersionTokenInput {
  isGlobal?: boolean | number | null;
  locationIds?: readonly string[] | null;
  scopeRevision?: number | string | null;
  status?: string | null;
  svgHash: string;
}

export interface RegistryIconUrlOptions {
  /** Authenticated admin preview bypasses public edge cache (`adminPreview=1`). */
  adminPreview?: boolean;
  /** Active property/location scope (`icon_locations.location_id`). */
  locationId?: string | null;
  /** Optional scope revision counter or hash for availability invalidation. */
  scopeRevision?: number | string | null;
  /** Content SHA-256 hash from `icons.svg_hash`. */
  svgHash?: string | null;
  /** Precomputed composite `{svg_hash}-{scope_rev}` token from the API. */
  versionToken?: string | null;
}

export const DEFAULT_IMAGE_WIDTHS: readonly number[] = [
  300, 500, 750, 1000, 1500,
];

/** Fixed static variant buckets generated natively by Squarespace's CDN. */
export const SQUARESPACE_SUPPORTED_WIDTHS: readonly number[] = [
  100, 300, 500, 750, 1000, 1500, 2500,
];

/**
 * Platform default is neutral: no delivery transforms and no storage provider.
 * Tenants opt in through their own `app_settings` rows (`images.provider` and
 * `images.storage_provider`), resolved with `resolveImageConfigFromSettings` or
 * `worker/media-upload.ts` for uploads. Urban Cowboy explicitly selects
 * Squarespace.
 */
export const DEFAULT_IMAGE_CONFIG: ImageConfig = {
  provider: "none",
  storageProvider: "none",
  widths: [...DEFAULT_IMAGE_WIDTHS],
  quality: 80,
  isLocalDev: false,
};

const VALID_PROVIDERS = new Set<ImageProvider>([
  "squarespace",
  "cloudinary",
  "cloudflare",
  "none",
]);

const VALID_STORAGE_PROVIDERS = new Set<ImageStorageProvider>([
  "squarespace",
  "cloudinary",
  "r2",
  "none",
]);

const TRUSTED_RELATIVE_ORIGIN = "https://trusted.invalid";
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;
const SAFE_RASTER_DATA_URI_PATTERN =
  /^data:image\/(?:png|jpeg|jpg|webp|avif|gif);base64,[a-z0-9+/=]+$/i;
const CLOUDINARY_EXISTING_TRANSFORM_PATTERN =
  /^[a-z]{1,3}_[^/]+(?:,[a-z]{1,3}_[^/]+)*$/i;

export function mergeImageConfig(
  base: ImageConfig,
  override?: Partial<ImageConfig>,
): ImageConfig {
  if (!override) return base;
  return {
    ...base,
    ...override,
    widths:
      override.widths && override.widths.length > 0
        ? [...override.widths]
        : base.widths
          ? [...base.widths]
          : [...DEFAULT_IMAGE_WIDTHS],
  };
}

/**
 * Validates candidate image URLs against protocol and origin-escape attacks.
 * Relative paths are resolved against a fixed sentinel origin to reject
 * slash-backslash (`/\evil.example`) and protocol-relative (`//evil.example`)
 * browser normalization escapes.
 */
export function isSafeImageUrl(
  url: string | null | undefined,
  options?: SafeImageUrlOptions,
): url is string {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed)) return false;

  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.includes("\\")) {
      return false;
    }
    try {
      const resolved = new URL(trimmed, TRUSTED_RELATIVE_ORIGIN);
      return (
        resolved.origin === TRUSTED_RELATIVE_ORIGIN &&
        resolved.pathname.startsWith("/") &&
        !resolved.pathname.startsWith("//") &&
        !resolved.pathname.includes("\\")
      );
    } catch {
      return false;
    }
  }

  if (options?.allowLocalPreview) {
    if (SAFE_RASTER_DATA_URI_PATTERN.test(trimmed)) {
      return true;
    }
    if (/^blob:/i.test(trimmed)) {
      try {
        const parsedBlob = new URL(trimmed);
        return parsedBlob.protocol === "blob:";
      } catch {
        return false;
      }
    }
  }

  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export function isRemoteHttpUrl(url: string): boolean {
  if (!isSafeImageUrl(url)) return false;
  return /^https?:\/\//i.test(url.trim());
}

export function isSvgAsset(
  url: string,
  metadata?: { kind?: string | null; mimeType?: string | null },
): boolean {
  const mime = metadata?.mimeType?.trim().toLowerCase();
  if (mime === "image/svg+xml") return true;
  const kind = metadata?.kind?.trim().toLowerCase();
  if (kind === "svg" || kind === "icon") return true;
  return /\.svg(?:[?#]|$)/i.test(url.trim());
}

export function isSquarespaceCdnHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "images.squarespace-cdn.com" ||
    normalized.endsWith(".squarespace-cdn.com") ||
    normalized.endsWith(".squarespace.com") ||
    normalized.endsWith(".sqspcdn.com")
  );
}

export function isCloudinaryHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "res.cloudinary.com" ||
    normalized.endsWith(".res.cloudinary.com") ||
    normalized.endsWith(".cloudinary.com")
  );
}

export function isLoopbackHostname(
  hostname: string | null | undefined,
): boolean {
  if (!hostname) return false;
  const normalized = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .split("%")[0];

  return (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized === "127.0.0.1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized) ||
    normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1"
  );
}

/**
 * Parses JSON-typed `app_settings.value` cells (e.g. `"\"squarespace\""`,
 * `"[300,500,750]"`, `"80"`) as well as plain unquoted prototype strings.
 */
function parseAppSettingValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

export function resolveImageConfigFromSettings(
  settings: readonly AppSettingRecord[],
  fallback: ImageConfig = DEFAULT_IMAGE_CONFIG,
): ImageConfig {
  let provider: ImageProvider = fallback.provider;
  let storageProvider: ImageStorageProvider | undefined =
    fallback.storageProvider;
  let quality: number = fallback.quality ?? 80;
  let widths: number[] = fallback.widths
    ? [...fallback.widths]
    : [...DEFAULT_IMAGE_WIDTHS];
  let cloudinaryCloudName = fallback.cloudinaryCloudName;

  for (const row of settings) {
    if (row.enabled === 0 || row.enabled === false) continue;
    const key = (row.setting_key ?? row.settingKey ?? "").trim();
    if (!key || row.value === null || row.value === undefined) continue;

    const parsedValue = parseAppSettingValue(row.value);

    if (
      key === "images.provider" &&
      typeof parsedValue === "string" &&
      VALID_PROVIDERS.has(parsedValue.trim() as ImageProvider)
    ) {
      provider = parsedValue.trim() as ImageProvider;
    } else if (
      key === "images.storage_provider" &&
      typeof parsedValue === "string" &&
      VALID_STORAGE_PROVIDERS.has(parsedValue.trim() as ImageStorageProvider)
    ) {
      storageProvider = parsedValue.trim() as ImageStorageProvider;
    } else if (key === "images.quality") {
      const numeric =
        typeof parsedValue === "number" ? parsedValue : Number(parsedValue);
      if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 100) {
        quality = Math.round(numeric);
      }
    } else if (key === "images.widths" && Array.isArray(parsedValue)) {
      const validWidths = Array.from(
        new Set(
          parsedValue
            .map((item) =>
              typeof item === "number" ? Math.round(item) : Number(item),
            )
            .filter((n) => Number.isInteger(n) && n >= 32 && n <= 5000),
        ),
      ).sort((a, b) => a - b);
      if (validWidths.length > 0) {
        widths = validWidths;
      }
    } else if (
      key === "images.cloudinary_cloud_name" &&
      typeof parsedValue === "string"
    ) {
      const cleaned = parsedValue.trim();
      cloudinaryCloudName = cleaned || undefined;
    }
  }

  return {
    provider,
    ...(storageProvider ? { storageProvider } : {}),
    widths,
    quality,
    ...(cloudinaryCloudName ? { cloudinaryCloudName } : {}),
    ...(fallback.isLocalDev !== undefined
      ? { isLocalDev: fallback.isLocalDev }
      : {}),
  };
}

/**
 * Filters candidate `srcSet` widths so we never request dimensions larger than
 * `originalWidth` or unsupported by Squarespace's 7 static variant buckets.
 * Returns an empty array when no valid responsive width exists (instructing
 * `<SmartImage />` to use the unmodified original URL without `srcSet`).
 */
export function resolveResponsiveWidths(
  requestedWidths: readonly number[],
  provider: ImageProvider,
  options?: {
    availableFormats?: readonly string[] | null;
    originalWidth?: number | null;
  },
): number[] {
  if (provider === "none") return [];

  const originalWidth =
    typeof options?.originalWidth === "number" && options.originalWidth > 0
      ? options.originalWidth
      : null;

  const availableSet =
    options?.availableFormats && options.availableFormats.length > 0
      ? new Set(
          options.availableFormats
            .map((fmt) => Number.parseInt(fmt.trim(), 10))
            .filter((n) => Number.isInteger(n) && n > 0),
        )
      : null;

  const baseCandidates =
    provider === "squarespace"
      ? requestedWidths.filter((w) => SQUARESPACE_SUPPORTED_WIDTHS.includes(w))
      : [...requestedWidths];

  const pool =
    provider === "squarespace" && baseCandidates.length === 0
      ? [...SQUARESPACE_SUPPORTED_WIDTHS]
      : baseCandidates;

  const filtered = Array.from(
    new Set(
      pool.filter((w) => {
        if (!Number.isInteger(w) || w <= 0) return false;
        if (originalWidth !== null && w > originalWidth) return false;
        if (availableSet && availableSet.size > 0 && !availableSet.has(w)) {
          return false;
        }
        return true;
      }),
    ),
  ).sort((a, b) => a - b);

  if (filtered.length > 0) {
    return filtered;
  }

  // Fallback for Squarespace when requested widths sat between supported buckets:
  // pick the largest supported bucket <= originalWidth without inventing widths.
  if (provider === "squarespace") {
    const validBuckets = SQUARESPACE_SUPPORTED_WIDTHS.filter((bucket) => {
      if (originalWidth !== null && bucket > originalWidth) return false;
      if (availableSet && availableSet.size > 0 && !availableSet.has(bucket)) {
        return false;
      }
      return true;
    });
    return validBuckets.length > 0
      ? [validBuckets[validBuckets.length - 1]]
      : [];
  }

  if (originalWidth !== null && (!availableSet || availableSet.size === 0)) {
    return [originalWidth];
  }

  return [];
}

function injectCloudinaryUploadTransform(
  parsedUrl: URL,
  transforms: string,
): string | null {
  const marker = "/image/upload/";
  const idx = parsedUrl.pathname.indexOf(marker);
  if (idx === -1) return null;

  const prefix = parsedUrl.pathname.slice(0, idx + marker.length);
  const rest = parsedUrl.pathname.slice(idx + marker.length);
  if (!rest) return null;

  const firstSegment = rest.split("/")[0] ?? "";
  if (CLOUDINARY_EXISTING_TRANSFORM_PATTERN.test(firstSegment)) {
    return null;
  }

  const nextUrl = new URL(parsedUrl.toString());
  nextUrl.pathname = `${prefix}${transforms}/${rest}`;
  return nextUrl.toString();
}

export function buildImageUrl(
  rawUrl: string,
  width: number,
  config: ImageConfig,
  options?: BuildImageUrlOptions,
): BuiltImageUrl {
  const trimmed = rawUrl.trim();
  if (
    !isRemoteHttpUrl(trimmed) ||
    isSvgAsset(trimmed, {
      kind: options?.kind,
      mimeType: options?.mimeType,
    }) ||
    !Number.isInteger(width) ||
    width <= 0
  ) {
    return { url: trimmed, transformed: false };
  }

  const quality = Math.min(100, Math.max(1, Math.round(config.quality ?? 80)));

  switch (config.provider) {
    case "squarespace": {
      if (!SQUARESPACE_SUPPORTED_WIDTHS.includes(width)) {
        return { url: trimmed, transformed: false };
      }
      try {
        const parsed = new URL(trimmed);
        if (!isSquarespaceCdnHost(parsed.hostname)) {
          return { url: trimmed, transformed: false };
        }
        parsed.search = "";
        parsed.searchParams.set("format", `${width}w`);
        return { url: parsed.toString(), transformed: true };
      } catch {
        return { url: trimmed, transformed: false };
      }
    }

    case "cloudinary": {
      const transforms = `f_auto,q_${quality},w_${width},c_limit`;
      try {
        const parsed = new URL(trimmed);
        if (isCloudinaryHost(parsed.hostname)) {
          const uploaded = injectCloudinaryUploadTransform(parsed, transforms);
          if (uploaded) {
            return { url: uploaded, transformed: true };
          }
          return { url: trimmed, transformed: false };
        }
      } catch {
        return { url: trimmed, transformed: false };
      }

      const cloudName = config.cloudinaryCloudName?.trim();
      if (cloudName) {
        const encodedCloud = encodeURIComponent(cloudName);
        return {
          url: `https://res.cloudinary.com/${encodedCloud}/image/fetch/${transforms}/${encodeURIComponent(trimmed)}`,
          transformed: true,
        };
      }
      return { url: trimmed, transformed: false };
    }

    case "cloudflare": {
      const isLocal = options?.isLocalDev ?? config.isLocalDev ?? false;
      if (isLocal) {
        return { url: trimmed, transformed: false };
      }
      try {
        const parsed = new URL(trimmed);
        if (isLoopbackHostname(parsed.hostname)) {
          return { url: trimmed, transformed: false };
        }
      } catch {
        return { url: trimmed, transformed: false };
      }
      return {
        url: `/cdn-cgi/image/width=${width},fit=scale-down,format=auto,quality=${quality}/${trimmed}`,
        transformed: true,
      };
    }

    case "none":
    default:
      return { url: trimmed, transformed: false };
  }
}

/**
 * Deterministic short FNV-1a 32-bit hex digest for client/server scope token
 * composition when an explicit `scopeRevision` counter is not supplied.
 */
function shortScopeDigest(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Builds the composite `{svg_hash}-{scope_rev}` version token (Option 1) so
 * changing an icon's active status, `is_global` flag, or `icon_locations`
 * assignments immediately rotates its versioned URL.
 */
export function buildIconVersionToken(input: IconVersionTokenInput): string {
  const cleanSvgHash = input.svgHash.trim();
  if (!cleanSvgHash) return "";

  if (
    input.scopeRevision !== undefined &&
    input.scopeRevision !== null &&
    String(input.scopeRevision).trim() !== ""
  ) {
    return `${cleanSvgHash}-${String(input.scopeRevision).trim()}`;
  }

  const normalizedStatus = (input.status ?? "active").trim().toLowerCase();
  const globalFlag =
    input.isGlobal === undefined || input.isGlobal === null
      ? "1"
      : input.isGlobal === true || input.isGlobal === 1
        ? "1"
        : "0";
  const sortedLocations = [...(input.locationIds ?? [])]
    .map((id) => id.trim())
    .filter(Boolean)
    .sort()
    .join(",");

  const scopeRev = shortScopeDigest(
    `${normalizedStatus}|g:${globalFlag}|loc:${sortedLocations}`,
  );
  return `${cleanSvgHash}-${scopeRev}`;
}

/**
 * Builds the property-scoped, content-and-availability-versioned D1 SVG URL:
 * `/api/icons/{id}.svg?v={svg_hash}-{scope_rev}&location={locationId}`
 */
export function buildRegistryIconUrl(
  iconId: string,
  options?: RegistryIconUrlOptions,
): string {
  const cleanId = iconId.trim();
  if (!cleanId) return "";

  const basePath = `/api/icons/${encodeURIComponent(cleanId)}.svg`;
  const params = new URLSearchParams();

  const precomputedToken = options?.versionToken?.trim();
  const cleanSvgHash = options?.svgHash?.trim();
  const resolvedToken =
    precomputedToken ||
    (cleanSvgHash
      ? options?.scopeRevision !== undefined && options?.scopeRevision !== null
        ? buildIconVersionToken({
            svgHash: cleanSvgHash,
            scopeRevision: options.scopeRevision,
          })
        : cleanSvgHash
      : "");

  if (resolvedToken) {
    params.set("v", resolvedToken);
  }

  const cleanLocation = options?.locationId?.trim();
  if (cleanLocation && cleanLocation !== "all") {
    params.set("location", cleanLocation);
  }

  if (options?.adminPreview) {
    params.set("adminPreview", "1");
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/**
 * Builds the Phase 2 versioned R2 fallback route resolved server-side per tenant:
 * `/api/media/fallback/{mediaAssetId}?v={versionId}`
 */
export function buildMediaFallbackUrl(
  mediaAssetId: string,
  versionId?: number | string | null,
): string {
  const cleanId = mediaAssetId.trim();
  if (!cleanId) return "";

  const basePath = `/api/media/fallback/${encodeURIComponent(cleanId)}`;
  if (versionId === undefined || versionId === null || `${versionId}`.trim() === "") {
    return basePath;
  }

  const params = new URLSearchParams({ v: `${versionId}`.trim() });
  return `${basePath}?${params.toString()}`;
}
