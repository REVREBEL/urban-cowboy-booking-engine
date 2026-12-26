/** Guest client for the canonical D1 site-settings read. */

import { parseSiteSettings, type SiteSettings } from "../types/site-settings.ts";

export interface SiteSettingsResponse {
  settings: SiteSettings;
  source: string;
  itemId?: string;
}

/**
 * Published D1 settings control the production layout. Missing or invalid data
 * uses the explicit application default instead of consulting another provider.
 */
export function selectProductionLayout(
  published: SiteSettingsResponse | null,
  defaultLayout: "card" | "photo",
): "card" | "photo" {
  return published?.settings.productionLayout ?? defaultLayout;
}

/**
 * Returns settings only when the Worker explicitly reports its canonical D1
 * source; HTTP failures remain unavailable rather than becoming fabricated data.
 */
export async function fetchPublishedSiteSettings(signal?: AbortSignal): Promise<SiteSettingsResponse | null> {
  try {
    const response = await fetch("/api/content/site-settings", {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal,
    });
    if (!response.ok) return null;
    const body = await response.json() as Partial<SiteSettingsResponse>;
    if (body.source !== "d1") return null;
    const settings = parseSiteSettings(body.settings);
    return settings ? { settings, source: "d1", itemId: body.itemId } : null;
  } catch {
    return null;
  }
}
