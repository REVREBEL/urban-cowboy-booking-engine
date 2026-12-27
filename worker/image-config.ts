import { resolveImageConfigFromSettings, type ImageConfig } from "../src/lib/imageConfig.ts";

/** Project only the five public, tenant-global image settings; never return the registry or credentials. */
export async function readTenantImageConfig(db: D1Database, tenantId: string): Promise<ImageConfig> {
  const { results } = await db.prepare(`
    SELECT setting_key, value, default_value, enabled
    FROM app_settings
    WHERE tenant_id = ?1 AND is_global = 1 AND target_table IS NULL
      AND setting_key IN ('images.provider', 'images.storage_provider', 'images.quality',
                          'images.widths', 'images.cloudinary_cloud_name')
  `).bind(tenantId).all<{ setting_key: string; value: string | null; default_value: string; enabled: number }>();
  return resolveImageConfigFromSettings((results ?? []).flatMap(row => {
    if (row.enabled !== 1) return [];
    const raw = row.value ?? row.default_value;
    try {
      const value = JSON.parse(raw);
      // Preserve the SQL JSON representation for the shared resolver.
      return [{ setting_key: row.setting_key, value: JSON.stringify(value) }];
    } catch {
      return [];
    }
  }));
}
