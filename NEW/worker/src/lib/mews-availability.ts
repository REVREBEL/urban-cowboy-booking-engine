import { z } from "zod";
import type { Env } from "../types/env.ts";
import { propertiesForEnv, propertyByKey, resolveTenantId } from "./guest-scope.ts";
import { isIsoCalendarDate } from "./mews-calendar.ts";
import {
  hasMewsConfig,
  mewsJson,
  occupancyForProperty,
  propertyWithOccupancy,
} from "./mews-client.ts";
import { countryToGeoRegion, filterAvailabilityByGeoTargeting } from "./rate-geo.ts";

/** Accepts both ISO calendar dates (`YYYY-MM-DD`) and valid UTC timestamps (`YYYY-MM-DDTHH:mm:ssZ`). */
export function isValidAvailabilityDate(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return isIsoCalendarDate(trimmed);
  const match = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(trimmed);
  if (!match || !isIsoCalendarDate(match[1])) return false;
  return Number.isFinite(Date.parse(trimmed));
}

const isoUtcDateField = z.string().refine(isValidAvailabilityDate, "Invalid ISO calendar date or UTC timestamp");

export const availabilityBodySchema = z.object({
  startUtc: isoUtcDateField,
  endUtc: isoUtcDateField,
  adults: z.number().int().min(1).max(30).optional(),
  children: z.number().int().min(0).max(20).optional(),
  infants: z.number().int().min(0).max(10).optional(),
  properties: z.array(z.string()).optional(),
  voucherCode: z.string().optional(),
  languageCode: z.string().optional(),
  currencyCode: z.string().optional(),
});

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === "number" ? v : Number.parseInt(String(v ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
};

const mewsLang = (v: unknown): "fr-FR" | "en-US" => {
  const s = String(v ?? "").trim().toLowerCase();
  return s.startsWith("fr") ? "fr-FR" : "en-US";
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export async function serveMewsAvailability(request: Request, env: Env): Promise<Response> {
  let raw: Record<string, unknown>;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "missing_or_invalid_dates" }, 400);
  }
  if (!raw || typeof raw !== "object") {
    return json({ error: "missing_or_invalid_dates" }, 400);
  }

  const startUtc = raw.startUtc;
  const endUtc = raw.endUtc;
  if (!isValidAvailabilityDate(startUtc) || !isValidAvailabilityDate(endUtc)) {
    return json({ error: "missing_or_invalid_dates" }, 400);
  }
  if (Date.parse(endUtc) <= Date.parse(startUtc)) {
    return json({ error: "end_before_start" }, 400);
  }

  if (!hasMewsConfig(env)) {
    return json({ error: "mews_not_configured" }, 503);
  }

  const adults = clampInt(raw.adults, 1, 30, 2);
  const children = clampInt(raw.children, 0, 20, 0);
  const infants = clampInt(raw.infants, 0, 10, 0);

  const allProps = propertiesForEnv(env).map((binding) => propertyWithOccupancy(env, binding));
  const requested =
    Array.isArray(raw.properties) && raw.properties.length > 0
      ? raw.properties
          .filter((key): key is string => typeof key === "string")
          .map((key) => propertyByKey(env, key))
          .filter((binding): binding is NonNullable<typeof binding> => Boolean(binding))
          .map((binding) => propertyWithOccupancy(env, binding))
      : allProps;

  // Properties without a child age category cannot host children.
  const selected = requested.filter((prop) => children === 0 || Boolean(prop.childAgeCategoryId));
  const empty = {
    RateGroups: [],
    Rates: [],
    RoomCategoryAvailabilities: [],
    ViolatedRestrictions: [],
  };
  if (!selected.length) return json(empty);

  const voucher = typeof raw.voucherCode === "string" && raw.voucherCode ? raw.voucherCode : undefined;
  const LanguageCode = mewsLang(raw.languageCode);
  const CurrencyCode =
    typeof raw.currencyCode === "string" && /^[A-Z]{3}$/.test(raw.currencyCode)
      ? raw.currencyCode
      : "USD";

  const results = await Promise.all(
    selected.map((prop) =>
      mewsJson<Record<string, unknown>>(env, "hotels/getAvailability", {
        ConfigurationId: prop.configId,
        HotelId: env.MEWS_HOTEL_ID,
        StartUtc: startUtc,
        EndUtc: endUtc,
        CurrencyCode,
        LanguageCode,
        OccupancyData: occupancyForProperty(prop, adults, children, infants),
        ...(voucher ? { VoucherCode: voucher } : {}),
      }),
    ),
  );

  if (results.every((res) => !res.ok || !res.data)) {
    return json({ error: "mews_upstream_error" }, 502);
  }

  const rca: Array<Record<string, unknown>> = [];
  const seenCat = new Set<string>();
  const rateById = new Map<string, Record<string, unknown>>();
  const groupById = new Map<string, Record<string, unknown>>();
  const restrictions: unknown[] = [];

  for (const res of results) {
    if (!res.ok || !res.data) continue;
    for (const item of Array.isArray(res.data.RoomCategoryAvailabilities)
      ? (res.data.RoomCategoryAvailabilities as Array<Record<string, unknown>>)
      : []) {
      const catId = typeof item?.RoomCategoryId === "string" ? item.RoomCategoryId : null;
      if (catId && !seenCat.has(catId)) {
        seenCat.add(catId);
        rca.push(item);
      }
    }
    for (const item of Array.isArray(res.data.Rates)
      ? (res.data.Rates as Array<Record<string, unknown>>)
      : []) {
      if (typeof item?.Id === "string" && !rateById.has(item.Id)) rateById.set(item.Id, item);
    }
    for (const item of Array.isArray(res.data.RateGroups)
      ? (res.data.RateGroups as Array<Record<string, unknown>>)
      : []) {
      if (typeof item?.Id === "string" && !groupById.has(item.Id)) groupById.set(item.Id, item);
    }
    for (const item of Array.isArray(res.data.ViolatedRestrictions)
      ? res.data.ViolatedRestrictions
      : []) {
      restrictions.push(item);
    }
  }

  let payload: Record<string, unknown> = {
    RateGroups: [...groupById.values()],
    Rates: [...rateById.values()],
    RoomCategoryAvailabilities: rca,
    ViolatedRestrictions: restrictions,
  };

  // COW-157: apply geo targeting only after merging Mews availability; fail open on errors.
  const cfCountry = (request as Request & { cf?: { country?: string } }).cf?.country;
  const guestRegion = countryToGeoRegion(cfCountry);
  if (env.DB && guestRegion) {
    try {
      payload = await filterAvailabilityByGeoTargeting(
        env.DB,
        resolveTenantId(env),
        payload,
        guestRegion,
      );
    } catch (error) {
      console.warn("[rate-geo] availability filtering failed; serving unfiltered rates", error);
    }
  }

  return json(payload);
}
