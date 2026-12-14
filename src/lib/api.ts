// FRONTIÈRE RÉSEAU UNIQUE du front. Aucun composant n'appelle Mews directement :
// tout passe par /api/mews/* (Pages Functions, même origine). Le front ne connaît
// ni le `Client`, ni les UUID établissement.
//
// Chaque appel est journalisé (apiLog) avec une explication « pourquoi » → Dev Panel.

import type {
  AvailabilityResponse,
  HotelConfig,
  PricingResult,
  ReservationQuoteResult,
  ReservationCreateResult,
  ReservationStatusResult,
} from "../types/mews";
import { toPropertyUtc } from "./format";
import { getLang, mewsLang } from "./lang";
import { t } from "../i18n";
import { apiLog } from "./apiLog";
import { isStudioRoute } from "../studio/runtime";
import { demoMewsResponse } from "../studio/demoData";
import type { RateCardConfig } from "../types/rate-card";
import type { PolicyLanguage } from "../types/policy-language";
import type { GuestAppCopyItem } from "../types/app-copy";
import type { DailyRate } from "../components/booking/search/InlineDateRangePicker";
import type { AddOnCmsItem } from "../types/add-on-cms";
import type {
  RoomTypeCmsDescriptionMap,
  RoomTypeCmsReviewMap,
  RoomTypeCmsGalleryMap,
} from "../types/room-type-cms";
import { locationIdForProperty, type BookingLocationCmsMap } from "../types/location-cms";
import type { BuildingCmsGroups, BuildingCmsMap } from "../types/building-cms";
import type {
  RoomTypeCmsAmenityMap,
  CmsPhotoHotspotMap,
  CmsPhotoHotspotMapByRoom,
} from "../types/photo-hotspot-cms";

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

interface Meta {
  label: string;
  why: string;
  request?: unknown;
}

async function call<T>(path: string, init: RequestInit | undefined, meta: Meta): Promise<T> {
  const id = apiLog.start(init?.method ?? "GET", path, meta.label, meta.why, meta.request);
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);

  // Studio is a strictly non-transactional preview. Resolve all Mews routes
  // against local fixtures, including the startup hotel configuration. This
  // guard runs before network I/O so no Studio page can reach live Mews.
  if (isStudioRoute()) {
    try {
      const result = await demoMewsResponse<T>(path);
      apiLog.finish(id, { ok: true, status: 200, durationMs: ms(), response: result });
      return result;
    } catch (error) {
      const code = error instanceof Error ? error.message : "studio_demo_error";
      apiLog.finish(id, { ok: false, durationMs: ms(), error: code });
      throw new ApiError(code, 403);
    }
  }

  let res: Response;
  try {
    res = await fetch(`/api/mews/${path}`, init);
  } catch {
    apiLog.finish(id, { ok: false, error: "network_error", durationMs: ms() });
    throw new ApiError("network_error", 0);
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const code = (data as { error?: string } | null)?.error ?? `http_${res.status}`;
    apiLog.finish(id, { ok: false, status: res.status, durationMs: ms(), error: code, response: data });
    throw new ApiError(code, res.status, data);
  }

  apiLog.finish(id, { ok: true, status: res.status, durationMs: ms(), response: data });
  return data as T;
}

async function contentCall<T>(path: string, meta: Meta): Promise<T> {
  const id = apiLog.start("GET", path, meta.label, meta.why);
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  try {
    const response = await fetch(`/api/content/${path}`);
    const data = await response.json() as T;
    if (!response.ok) throw new ApiError(`http_${response.status}`, response.status, data);
    apiLog.finish(id, { ok: true, status: response.status, durationMs: ms(), response: data });
    return data;
  } catch (error) {
    apiLog.finish(id, { ok: false, durationMs: ms(), error: "content_unavailable" });
    if (error instanceof ApiError) throw error;
    throw new ApiError("content_unavailable", 0);
  }
}

let locationsPromise: Promise<BookingLocationCmsMap> | null = null;

const loadLocations = (): Promise<BookingLocationCmsMap> => {
  if (!locationsPromise) {
    locationsPromise = contentCall<{
      locations: BookingLocationCmsMap;
      generatedAt?: string | null;
      stale?: boolean;
    }>("locations?cmsVersion=7", {
      label: "Location CMS content",
      why: "Loads the published Webflow Location record bound to each configured Mews property so booking chrome and photo-arrival editorial content can share one cached location payload.",
    })
      .then((response) => response.locations)
      .catch((): BookingLocationCmsMap => ({}));
  }
  return locationsPromise;
};

/**
 * Resolve the selected Mews property key to its D1 location id via the cached
 * locations payload, so property-scoped Wordsmith overrides can be requested.
 * Undefined when the property is unknown or locations are unavailable.
 */
export async function d1LocationIdForProperty(propertyKey: string | null | undefined): Promise<string | undefined> {
  if (!propertyKey) return undefined;
  const locations = await loadLocations();
  return locationIdForProperty(locations, propertyKey);
}

const post = <T>(path: string, body: unknown, meta: Omit<Meta, "request">) =>
  call<T>(
    path,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    { ...meta, request: body },
  );

export interface SearchParams {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants: number; // bébés en berceau — gratuits + non décomptés
  voucherCode?: string;
  properties?: string[]; // hébergements cochés (hotel/creole/villas)
  currencyCode?: string;
}

export interface GuestPayload {
  email: string;
  firstName: string;
  lastName: string;
  telephone?: string;
  nationalityCode?: string;
  sendMarketingEmails?: boolean;
}

export interface ReservationLine {
  roomCategoryId: string;
  startUtc: string;
  endUtc: string;
  rateId: string;
  adults: number;
  children: number;
  infants?: number; // bébés en berceau — non décomptés, consignés en note à la résa
  productIds?: string[];
  voucherCode?: string;
  notes?: string;
}

export const api = {
  calendar: (p: { startDate: string; endDate: string; property?: string; currencyCode?: string }) =>
    post<{
      dates: Record<string, DailyRate>;
      generatedAt?: string | null;
      stale?: boolean;
      refreshing?: boolean;
    }>(
      "calendar",
      p,
      {
        label: "Calendar rates & availability",
        why: "Loads the shared 2-adult calendar snapshot for starting prices, sold-out states, and restriction guidance. Exact occupancy and pricing are validated by the live search after Search.",
      },
    ),

  policyLanguage: (locationId?: string) =>
    contentCall<{ language: Partial<PolicyLanguage> }>(locationId ? `policy-language?location=${encodeURIComponent(locationId)}` : "policy-language", {
      label: "Policy wording CMS",
      why: "Loads published policy copy from Webflow Content Settings for rates and payment milestones.",
    }).then((response) => response.language).catch((): Partial<PolicyLanguage> => ({})),

  appCopy: (locationId?: string) =>
    contentCall<{ items: GuestAppCopyItem[] }>(locationId ? `app-copy?location=${encodeURIComponent(locationId)}` : "app-copy", {
      label: "Wordsmith system copy",
      why: "Loads the effective system, tenant and property copy for Wordsmith-managed labels and Feature Section content.",
    }).then((response) => response.items).catch((): GuestAppCopyItem[] => []),

  rateCards: () =>
    contentCall<{ cards: RateCardConfig[] }>("rate-cards", {
      label: "Rate-card CMS configuration",
      why: "Loads normalized editorial rate-card artwork and approved display presets from Webflow. Live prices, policies, availability, and booking actions remain owned by Mews.",
    }).then((response) => response.cards).catch(() => []),

  addOns: (property?: string) =>
    contentCall<{ addOns: AddOnCmsItem[] }>(property ? `add-ons?property=${encodeURIComponent(property)}` : "add-ons", {
      label: "Add-on CMS merchandising",
      why: "Loads published add-on names, descriptions, images, and Mews Product ID bindings from Webflow. Live price and bookability remain owned by Mews.",
    }).then((response) => response.addOns).catch(() => []),

  productCatalogDebug: () =>
    call<{
      source: string;
      currencyCode: string;
      configurationCount: number;
      productCount: number;
      products: unknown[];
    }>(`products-debug?lang=${getLang()}`, undefined, {
      label: "Mews product catalog diagnostic",
      why: "Fetches the raw Mews configuration product catalog and annotates each product with the current booking-engine inclusion/exclusion decision. Used only by the developer API debugger on the add-ons step.",
    }),

  roomTypeContent: () =>
    contentCall<{
      reviews: RoomTypeCmsReviewMap;
      descriptions: RoomTypeCmsDescriptionMap;
      galleries: RoomTypeCmsGalleryMap;
      amenities: RoomTypeCmsAmenityMap;
      hotspots: CmsPhotoHotspotMap;
      hotspotsByRoom?: CmsPhotoHotspotMapByRoom | null;
      generatedAt?: string | null;
      stale?: boolean;
    }>("room-type-reviews?cmsVersion=6", {
      label: "Room-type CMS content",
      why: "Loads published room descriptions, reviews, galleries, referenced Amenities and image-anchored Photo Hotspots. Mews remains the source of availability and prices.",
    }).catch(() => ({
      reviews: {} as RoomTypeCmsReviewMap,
      descriptions: {} as RoomTypeCmsDescriptionMap,
      galleries: {} as RoomTypeCmsGalleryMap,
      amenities: {} as RoomTypeCmsAmenityMap,
      hotspots: {} as CmsPhotoHotspotMap,
      hotspotsByRoom: {},
    })),

  roomTypeReviews: () =>
    contentCall<{
      reviews: RoomTypeCmsReviewMap;
      descriptions?: RoomTypeCmsDescriptionMap;
      generatedAt?: string | null;
      stale?: boolean;
    }>("room-type-reviews", {
      label: "Room-type CMS reviews",
      why: "Loads published room-type review content from Webflow, keyed by the durable Mews Room Type ID. Blank review fields intentionally render no review section.",
    })
      .then((response) => response.reviews)
      .catch((): RoomTypeCmsReviewMap => ({})),

  locations: loadLocations,

  buildings: () =>
    contentCall<{
      buildings: BuildingCmsMap;
      generatedAt?: string | null;
      stale?: boolean;
    }>("buildings", {
      label: "Building CMS content",
      why: "Loads published building names, subheadings, descriptions, and referenced policy names from Webflow for the room-list building sections.",
    })
      .then((response) => response.buildings)
      .catch((): BuildingCmsMap => ({})),

  // D02: every building associated with each guest-facing group. Additive —
  // the legacy `buildings()` selector above is unchanged.
  buildingGroups: () =>
    contentCall<{
      buildings: BuildingCmsMap;
      buildingGroups?: BuildingCmsGroups;
      generatedAt?: string | null;
      stale?: boolean;
    }>("buildings", {
      label: "Building group associations",
      why: "Loads every physical building linked to each room-type group for D02 multi-building groups.",
    })
      .then((response) => response.buildingGroups ?? {})
      .catch((): BuildingCmsGroups => ({})),

  hotel: () =>
    call<HotelConfig>(`hotel?lang=${getLang()}`, undefined, {
      label: "Hotel configuration",
      why: "Loads the hotel configuration (room categories, photos, products/extras, currency, policies, and payment gateway) in the current language. Called once at startup and cached server-side for 5 minutes.",
    }),

  availability: (p: SearchParams) =>
    post<AvailabilityResponse>(
      "availability",
      {
        startUtc: toPropertyUtc(p.checkIn),
        endUtc: toPropertyUtc(p.checkOut),
        adults: p.adults,
        children: p.children,
        infants: p.infants,
        languageCode: mewsLang(),
        ...(p.voucherCode ? { voucherCode: p.voucherCode } : {}),
        ...(p.properties?.length ? { properties: p.properties } : {}),
        ...(p.currencyCode ? { currencyCode: p.currencyCode } : {}),
      },
      {
        label: "Availability & pricing",
        why: "Core booking-engine call: queries Mews for available rooms and rates in the property currency for the selected dates and occupancy. The frontend groups results by room type and derives starting rates.",
      },
    ),

  pricing: (p: {
    checkIn: string;
    checkOut: string;
    roomCategoryId: string;
    adults: number;
    children: number;
    productIds?: string[];
    voucherCode?: string;
    currencyCode?: string;
  }) =>
    post<PricingResult>(
      "pricing",
      {
        startUtc: toPropertyUtc(p.checkIn),
        endUtc: toPropertyUtc(p.checkOut),
        roomCategoryId: p.roomCategoryId,
        adults: p.adults,
        children: p.children,
        languageCode: mewsLang(),
        ...(p.productIds?.length ? { productIds: p.productIds } : {}),
        ...(p.voucherCode ? { voucherCode: p.voucherCode } : {}),
        ...(p.currencyCode ? { currencyCode: p.currencyCode } : {}),
      },
      {
        label: "Exact room-type pricing",
        why: "When room details open, confirms the exact price for that room type using the selected occupancy and currency.",
      },
    ),

  reservationPrice: (p: {
    checkIn: string;
    checkOut: string;
    roomCategoryId: string;
    rateId: string;
    adults: number;
    children: number;
    infants: number;
    property?: string | null;
    productIds?: string[];
    voucherCode?: string;
    currencyCode?: string;
  }) =>
    post<ReservationQuoteResult>(
      "reservation-price",
      {
        startUtc: toPropertyUtc(p.checkIn),
        endUtc: toPropertyUtc(p.checkOut),
        roomCategoryId: p.roomCategoryId,
        rateId: p.rateId,
        adults: p.adults,
        children: p.children,
        infants: p.infants,
        ...(p.property ? { property: p.property } : {}),
        ...(p.productIds?.length ? { productIds: p.productIds } : {}),
        ...(p.voucherCode ? { voucherCode: p.voucherCode } : {}),
        ...(p.currencyCode ? { currencyCode: p.currencyCode } : {}),
      },
      {
        label: "Final reservation quote",
        why: "Calculates the exact total for the selected rate and extras, including the amount Mews says is due at confirmation.",
      },
    ),

  createReservation: (payload: {
    customer: GuestPayload;
    booker?: GuestPayload;
    property?: string; // hébergement de la chambre choisie → config Mews côté serveur
    reservations: ReservationLine[];
    returnUrl?: string;
  }) =>
    post<ReservationCreateResult>("reservation", { ...payload, languageCode: mewsLang() }, {
      label: "Create reservation",
      why: "Creates the reservation in Mews (reservationGroups/create) and prepares payment. Mews returns a PaymentRequestId and the server builds the secure payment URL.",
    }),

  reservationStatus: (reservationGroupId: string) =>
    post<ReservationStatusResult>("reservation-status", { reservationGroupId }, {
      label: "Payment verification",
      why: "After returning from the payment page, verifies via reservationGroups/get that payment completed successfully. Rechecked while payment remains pending.",
    }),

  paymentLink: (reservationGroupId: string, returnUrl: string) =>
    post<{ paymentUrl: string | null; paid: boolean }>("payment-link", { reservationGroupId, returnUrl }, {
      label: "Resume payment",
      why: "Rebuilds the Mews payment link for a reservation with payment still pending.",
    }),

  validateVoucher: (voucherCode: string) =>
    post<unknown>("voucher", { voucherCode }, {
      label: "Promo code validation",
      why: "Checks whether a promo code is valid. A new availability search with the code can unlock eligible private rates.",
    }),

  // Détection best-effort du pays via l'IP (Cloudflare). Pré-remplit l'indicatif
  // téléphonique + presets US/CA. Ne stocke rien ; échoue silencieusement.
  geo: () =>
    call<{ country: string | null }>("geo", undefined, {
      label: "Visitor country (IP)",
      why: "Infers the visitor country from Cloudflare IP metadata, with no external API, to preselect the phone country code and support US/Canada-specific presets.",
    }).catch(() => ({ country: null })),

  // Suivi de panier (funnel) → n8n via le Worker. Best-effort : n'échoue jamais l'UI.
  track: (payload: unknown): Promise<{ ok: boolean }> =>
    post<{ ok: boolean }>("track", payload, {
      label: "Cart tracking → n8n",
      why: "Sends cart state (status, selection, and contact details) to n8n throughout the funnel to support abandoned, payment-started, and completed booking records.",
    }).catch(() => ({ ok: false })),
};

// Messages d'erreur lisibles (localisés) à partir des codes renvoyés par les Functions.
export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return t("err.unexpected");
  switch (err.code) {
    case "network_error":
      return t("err.network");
    case "mews_timeout":
      return t("err.timeout");
    case "mews_unreachable":
      return t("err.unreachable");
    case "missing_or_invalid_dates":
      return t("err.dates");
    case "end_before_start":
      return t("err.endBeforeStart");
    case "invalid_customer":
      return t("err.customer");
    case "no_valid_reservations":
      return t("err.noReservations");
    case "exceeding_availability":
      return t("err.exceeding");
    default:
      if (err.status === 401) return t("err.unauthorized");
      return t("err.generic");
  }
}
