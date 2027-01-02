import {
  getGetApiContentAddOnsUrl,
  getGetApiContentAppCopyUrl,
  getGetApiContentBuildingsUrl,
  getGetApiContentLocationsUrl,
  getGetApiContentPolicyLanguageUrl,
  getGetApiContentRateCardsUrl,
  getGetApiContentRoomTypeReviewsUrl,
  getGetApiContentSiteSettingsUrl,
  getGetApiMewsHotelUrl,
  getGetApiStudioConfigUrl,
  getPostApiMewsAvailabilityUrl,
  getPostApiMewsCalendarUrl,
  getPostApiMewsVoucherUrl,
} from "@api/client";
import { toPropertyUtc } from "@lib/formatting/format";
import { getLang } from "@lib/utils/lang";
import { t } from "@lib/content/i18n";
import type { AddOnCmsItem } from "@/types/add-on-cms";
import type { GuestAppCopyItem } from "@/types/app-copy";
import type { BuildingCmsGroups, BuildingCmsMap } from "@/types/building-cms";
import type { CalendarRequest, CalendarResponse } from "@/types/calendar-restrictions";
import type { BookingLocationCmsMap } from "@/types/location-cms";
import type { AvailabilityRequest, AvailabilityResponse, HotelConfig } from "@/types/mews";
import type { PolicyLanguage } from "@/types/policy-language";
import type { RateCardConfig } from "@/types/rate-card";
import type { GuestRoomContent } from "@/types/room-type-cms";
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

export interface BuildingsContentResponse {
  buildings: BuildingCmsMap;
  buildingGroups?: BuildingCmsGroups;
  generatedAt?: string;
  stale?: boolean;
}

const buildingsCache = new Map<string, Promise<BuildingsContentResponse>>();
const roomContentCache = new Map<string, Promise<GuestRoomContent>>();

export function resetRoomsCache(): void {
  buildingsCache.clear();
  roomContentCache.clear();
}

export const roomsApi = {
  availability: (body: AvailabilityRequest, signal?: AbortSignal): Promise<AvailabilityResponse> =>
    fetchJson<AvailabilityResponse>(getPostApiMewsAvailabilityUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        startUtc: toPropertyUtc(body.startUtc),
        endUtc: toPropertyUtc(body.endUtc),
      }),
      signal,
    }),

  buildings: (property?: string): Promise<BuildingsContentResponse> => {
    const key = property?.trim() || "";
    const existing = buildingsCache.get(key);
    if (existing) return existing;
    const url = getGetApiContentBuildingsUrl(key ? { property: key } : undefined);
    const promise = fetchJson<BuildingsContentResponse>(url, {
      headers: { accept: "application/json" },
    }).catch(() => {
      buildingsCache.delete(key);
      return { buildings: {}, buildingGroups: {} };
    });
    buildingsCache.set(key, promise);
    return promise;
  },

  roomTypeReviews: (property?: string): Promise<GuestRoomContent> => {
    const key = property?.trim() || "";
    const existing = roomContentCache.get(key);
    if (existing) return existing;
    const url = getGetApiContentRoomTypeReviewsUrl(key ? { property: key } : undefined);
    const promise = fetchJson<GuestRoomContent>(url, {
      headers: { accept: "application/json" },
    }).catch(() => {
      roomContentCache.delete(key);
      return {
        reviews: {},
        descriptions: {},
        galleries: {},
        amenities: {},
        hotspots: {},
        hotspotsByRoom: {},
      };
    });
    roomContentCache.set(key, promise);
    return promise;
  },
};

const policyLanguageCache = new Map<string, Promise<Partial<PolicyLanguage>>>();
const rateCardsCache = new Map<string, Promise<RateCardConfig[]>>();

export function resetRatesCache(): void {
  policyLanguageCache.clear();
  rateCardsCache.clear();
}

export const ratesApi = {
  policyLanguage: (property?: string | null): Promise<Partial<PolicyLanguage>> => {
    const key = property?.trim() || "";
    const existing = policyLanguageCache.get(key);
    if (existing) return existing;
    const url = getGetApiContentPolicyLanguageUrl(key ? { property: key } : undefined);
    const promise = fetchJson<{ language?: Partial<PolicyLanguage> }>(url, {
      headers: { accept: "application/json" },
    })
      .then((res) => res.language ?? {})
      .catch(() => {
        policyLanguageCache.delete(key);
        return {};
      });
    policyLanguageCache.set(key, promise);
    return promise;
  },

  rateCards: (property?: string | null): Promise<RateCardConfig[]> => {
    const key = property?.trim() || "";
    const existing = rateCardsCache.get(key);
    if (existing) return existing;
    const url = getGetApiContentRateCardsUrl(key ? { property: key } : undefined);
    const promise = fetchJson<{ cards?: RateCardConfig[] }>(url, {
      headers: { accept: "application/json" },
    })
      .then((res) => (Array.isArray(res.cards) ? res.cards : []))
      .catch(() => {
        rateCardsCache.delete(key);
        return [];
      });
    rateCardsCache.set(key, promise);
    return promise;
  },
};

const addOnsCache = new Map<string, Promise<AddOnCmsItem[]>>();

export function resetExtrasCache(): void {
  addOnsCache.clear();
}

export const extrasApi = {
  addOns: (property?: string | null): Promise<AddOnCmsItem[]> => {
    const key = property?.trim() || "";
    const existing = addOnsCache.get(key);
    if (existing) return existing;
    const url = getGetApiContentAddOnsUrl(key ? { property: key } : undefined);
    const promise = fetchJson<{ addOns?: AddOnCmsItem[] }>(url, {
      headers: { accept: "application/json" },
    })
      .then((res) => (Array.isArray(res.addOns) ? res.addOns : []))
      .catch(() => {
        addOnsCache.delete(key);
        return [];
      });
    addOnsCache.set(key, promise);
    return promise;
  },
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
