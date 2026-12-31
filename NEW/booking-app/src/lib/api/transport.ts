import {
  getGetApiContentAppCopyUrl,
  getGetApiContentLocationsUrl,
  getGetApiContentSiteSettingsUrl,
  getGetApiMewsHotelUrl,
  getGetApiStudioConfigUrl,
  getPostApiMewsCalendarUrl,
  getPostApiMewsVoucherUrl,
} from "@api/client";
import { getLang } from "@lib/utils/lang";
import { t } from "@lib/content/i18n";
import type { GuestAppCopyItem } from "@/types/app-copy";
import type { CalendarRequest, CalendarResponse } from "@/types/calendar-restrictions";
import type { BookingLocationCmsMap } from "@/types/location-cms";
import type { HotelConfig } from "@/types/mews";
import { parseSiteSettings, type BookingLayoutMode, type SiteSettings } from "@/types/site-settings";

export const isStudioRoute = (): boolean =>
  typeof window !== "undefined" &&
  (window.location.pathname === "/booking/studio" ||
    window.location.pathname === "/booking/studio/");

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(code: string, status: number, details?: unknown) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface SiteSettingsResponse {
  settings: SiteSettings;
  source: string;
  itemId?: string;
}

export interface StudioConfigResponse {
  enabled?: boolean;
  demoLayout?: BookingLayoutMode;
}

export function selectProductionLayout(
  published: SiteSettingsResponse | null,
  defaultLayout: BookingLayoutMode,
): BookingLayoutMode {
  return published?.settings.productionLayout ?? defaultLayout;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError("network_error", 0);
  }

  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const code = (data as { error?: string } | null)?.error ?? `http_${response.status}`;
    throw new ApiError(code, response.status, data);
  }
  return data as T;
}

let locationsPromise: Promise<BookingLocationCmsMap> | null = null;

/** Clears the cached locations promise (used by tests and explicit retries). */
export function resetLocationsCache(): void {
  locationsPromise = null;
}

export const bootstrapApi = {
  hotel: (signal?: AbortSignal): Promise<HotelConfig> =>
    fetchJson<HotelConfig>(
      `${getGetApiMewsHotelUrl()}?lang=${encodeURIComponent(getLang())}`,
      { signal },
    ),

  locations: (): Promise<BookingLocationCmsMap> => {
    if (!locationsPromise) {
      locationsPromise = fetchJson<{ locations?: BookingLocationCmsMap }>(
        `${getGetApiContentLocationsUrl()}?cmsVersion=7`,
      )
        .then((response) => response.locations ?? {})
        .catch(() => {
          // Do not cache transient failures; allow subsequent calls to retry.
          locationsPromise = null;
          return {};
        });
    }
    return locationsPromise;
  },

  siteSettings: async (signal?: AbortSignal): Promise<SiteSettingsResponse | null> => {
    try {
      const body = await fetchJson<Partial<SiteSettingsResponse>>(
        getGetApiContentSiteSettingsUrl(),
        {
          headers: { accept: "application/json" },
          cache: "no-store",
          signal,
        },
      );
      if (body.source !== "d1") return null;
      const settings = parseSiteSettings(body.settings);
      return settings ? { settings, source: "d1", itemId: body.itemId } : null;
    } catch {
      return null;
    }
  },

  studioConfig: (signal?: AbortSignal): Promise<StudioConfigResponse> =>
    fetchJson<StudioConfigResponse>(`${getGetApiStudioConfigUrl()}?property=hotel`, {
      cache: "no-store",
      signal,
    }),
};

export const arrivalApi = {
  calendar: (body: CalendarRequest, signal?: AbortSignal): Promise<CalendarResponse> =>
    fetchJson<CalendarResponse>(getPostApiMewsCalendarUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    }),

  appCopy: async (property?: string, signal?: AbortSignal): Promise<GuestAppCopyItem[]> => {
    try {
      const url = getGetApiContentAppCopyUrl(property ? { property } : undefined);
      const data = await fetchJson<{ items?: unknown }>(url, { signal });
      return Array.isArray(data.items) ? (data.items as GuestAppCopyItem[]) : [];
    } catch {
      return [];
    }
  },

  validateVoucher: (
    voucherCode: string,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> =>
    fetchJson<Record<string, unknown>>(getPostApiMewsVoucherUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voucherCode }),
      signal,
    }),
};

export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return t("err.unexpected");
  switch (err.code) {
    case "network_error":
      return t("err.network");
    case "mews_timeout":
      return t("err.timeout");
    case "mews_unreachable":
      return t("err.unreachable");
    default:
      return t("err.generic");
  }
}
