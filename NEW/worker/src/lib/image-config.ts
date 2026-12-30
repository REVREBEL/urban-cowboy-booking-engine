export type ImageProvider = "squarespace" | "cloudinary" | "cloudflare" | "none";
export type ImageStorageProvider = "squarespace" | "cloudinary" | "r2" | "none";

export interface TenantImageConfig {
  provider: ImageProvider;
  storageProvider: ImageStorageProvider;
  widths: number[];
  quality: number;
  cloudinaryCloudName?: string;
}

const DEFAULT_WIDTHS = [300, 500, 750, 1000, 1500];
const VALID_PROVIDERS = new Set<ImageProvider>(["squarespace", "cloudinary", "cloudflare", "none"]);
const VALID_STORAGE = new Set<ImageStorageProvider>(["squarespace", "cloudinary", "r2", "none"]);

function parseJsonValue(raw: string | null | undefined): unknown {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

/**
 * Projects only the five public tenant-global image settings from `app_settings`.
 * Never returns admin registry metadata or credentials.
 */
export async function readTenantImageConfig(
  db: D1Database,
  tenantId: string,
): Promise<TenantImageConfig> {
  const { results } = await db
    .prepare(
      `SELECT setting_key, value, default_value, enabled
         FROM app_settings
        WHERE tenant_id = ?1 AND is_global = 1 AND target_table IS NULL
          AND setting_key IN (
            'images.provider',
            'images.storage_provider',
            'images.quality',
            'images.widths',
            'images.cloudinary_cloud_name'
          )`,
    )
    .bind(tenantId)
    .all<{
      setting_key: string;
      value: string | null;
      default_value: string;
      enabled: number;
    }>();

  let provider: ImageProvider = "none";
  let storageProvider: ImageStorageProvider = "none";
  let quality = 80;
  let widths = [...DEFAULT_WIDTHS];
  let cloudinaryCloudName: string | undefined;

  for (const row of results ?? []) {
    if (row.enabled !== 1) continue;
    const parsed = parseJsonValue(row.value ?? row.default_value);
    if (
      row.setting_key === "images.provider" &&
      typeof parsed === "string" &&
      VALID_PROVIDERS.has(parsed.trim() as ImageProvider)
    ) {
      provider = parsed.trim() as ImageProvider;
    } else if (
      row.setting_key === "images.storage_provider" &&
      typeof parsed === "string" &&
      VALID_STORAGE.has(parsed.trim() as ImageStorageProvider)
    ) {
      storageProvider = parsed.trim() as ImageStorageProvider;
    } else if (row.setting_key === "images.quality") {
      const numeric = typeof parsed === "number" ? parsed : Number(parsed);
      if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 100) {
        quality = Math.round(numeric);
      }
    } else if (row.setting_key === "images.widths" && Array.isArray(parsed)) {
      const valid = Array.from(
        new Set(
          parsed
            .map((item) => (typeof item === "number" ? Math.round(item) : Number(item)))
            .filter((n) => Number.isInteger(n) && n >= 32 && n <= 5000),
        ),
      ).sort((a, b) => a - b);
      if (valid.length > 0) widths = valid;
    } else if (row.setting_key === "images.cloudinary_cloud_name" && typeof parsed === "string") {
      const cleaned = parsed.trim();
      if (cleaned) cloudinaryCloudName = cleaned;
    }
  }

  return {
    provider,
    storageProvider,
    widths,
    quality,
    ...(cloudinaryCloudName ? { cloudinaryCloudName } : {}),
  };
}
