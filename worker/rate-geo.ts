/**
 * COW-157 guest rate geo eligibility resolver.
 *
 * Server-side filter applied to the merged Mews availability payload in the
 * Worker routing layer (worker/index.ts), keeping worker/mews/* free of D1
 * access (Mews remains the sole ARI authority). A rate is hidden from guests
 * only when every condition holds:
 *   1. Rate Geo Targeting is effectively enabled for the rate's property
 *      (booking.rate_geo_targeting, property override > tenant > system).
 *   2. The Mews rate maps to a D1 rate row (rates.rate_product_id) that has a
 *      ref_geo_rules row.
 *   3. The guest region (Cloudflare cf.country) is ineligible under that mode.
 * Unmapped rates, missing rules, unknown guest region and any resolver error
 * fail open so geo targeting can never break booking availability.
 */
import { engineOptionState } from "./engine-options.ts";
import {
  rateRegionEligible,
  type GeoRegionCode,
  type GeoTargetMode,
} from "../src/shared/policy-targeting.ts";

export const RATE_GEO_TARGETING_KEY = "booking.rate_geo_targeting";

// ISO 3166-1 alpha-2 groupings aligned to the sys_geo_regions vocabulary.
const EUROPE = new Set([
  "AL", "AD", "AT", "BE", "BA", "BG", "HR", "CY", "CZ", "DK", "EE", "FI",
  "FR", "DE", "GR", "HU", "IS", "IE", "IT", "XK", "LV", "LI", "LT", "LU",
  "MT", "MD", "MC", "ME", "NL", "MK", "NO", "PL", "PT", "RO", "SM", "RS",
  "SK", "SI", "ES", "SE", "CH", "UA", "GB", "UK", "BY", "RU", "VA",
]);
const ASIA = new Set([
  "AF", "AM", "AZ", "BH", "BD", "BN", "KH", "CN", "GE", "HK", "IN", "ID",
  "IR", "IQ", "IL", "JP", "JO", "KZ", "KW", "KG", "LA", "LB", "MY", "MV",
  "MN", "MM", "NP", "KP", "OM", "PK", "PS", "PH", "QA", "SA", "SG", "KR",
  "LK", "SY", "TW", "TJ", "TH", "TR", "TM", "AE", "UZ", "VN", "YE",
  "AU", "NZ", "FJ", "PG",
]);

/** Map an ISO country code to a sys_geo_regions code; null when unmapped. */
export function countryToGeoRegion(country: string | null | undefined): GeoRegionCode | null {
  const code = country?.trim().toUpperCase();
  if (!code) return null;
  if (code === "US") return "united_states";
  if (code === "CA") return "canada";
  if (code === "MX") return "mexico";
  if (EUROPE.has(code)) return "europe";
  if (ASIA.has(code)) return "asia";
  return null;
}

interface RateGeoRow {
  d1Id: string;
  mewsId: string;
  locationId: string | null;
}

function pricingRateId(entry: Record<string, unknown>): string | null {
  const value = entry.RateId ?? entry.Id ?? entry.rateId ?? entry.id;
  return typeof value === "string" && value ? value : null;
}

/**
 * Return a copy of the availability payload with geo-ineligible rates removed
 * from Rates and from every occupancy Pricing array, so no client-side shaping
 * path can resurrect them.
 */
export async function filterAvailabilityByGeoTargeting<T extends Record<string, any>>(
  db: D1Database,
  tenantId: string,
  payload: T,
  guestRegion: GeoRegionCode | null,
): Promise<T> {
  if (!guestRegion) return payload;
  const rates: Array<Record<string, any>> = Array.isArray(payload.Rates) ? payload.Rates : [];
  const mewsIds = rates
    .map((rate) => (typeof rate.Id === "string" ? rate.Id : null))
    .filter((id): id is string => !!id);
  if (!mewsIds.length) return payload;

  const placeholders = mewsIds.map(() => "?").join(",");
  const mappedResult = await db
    .prepare(
      `SELECT id, location_id, rate_product_id FROM rates
       WHERE tenant_id=?1 AND rate_product_id IN (${placeholders})`,
    )
    .bind(tenantId, ...mewsIds)
    .all();
  const mapped = ((mappedResult.results ?? []) as Array<Record<string, unknown>>)
    .filter((row) => typeof row.rate_product_id === "string")
    .map((row): RateGeoRow => ({
      d1Id: String(row.id),
      mewsId: String(row.rate_product_id),
      locationId: row.location_id ? String(row.location_id) : null,
    }));
  if (!mapped.length) return payload;

  // Effective property flag (cached per property).
  const enabledByLocation = new Map<string, boolean>();
  const flagFor = async (locationId: string | null): Promise<boolean> => {
    const cacheKey = locationId ?? "";
    let enabled = enabledByLocation.get(cacheKey);
    if (enabled === undefined) {
      const state = await engineOptionState(db, tenantId, RATE_GEO_TARGETING_KEY, locationId);
      enabled = state.enabled && state.value === true;
      enabledByLocation.set(cacheKey, enabled);
    }
    return enabled;
  };

  const d1Ids = mapped.map((row) => row.d1Id);
  const d1Placeholders = d1Ids.map(() => "?").join(",");
  const [rulesResult, regionsResult] = await Promise.all([
    db
      .prepare(`SELECT rate_id, mode FROM ref_geo_rules WHERE tenant_id=?1 AND rate_id IN (${d1Placeholders})`)
      .bind(tenantId, ...d1Ids)
      .all(),
    db
      .prepare(
        `SELECT rate_id, region_id FROM ref_geo_rule_regions
         WHERE tenant_id=?1 AND rate_id IN (${d1Placeholders})`,
      )
      .bind(tenantId, ...d1Ids)
      .all(),
  ]);
  const modeByRate = new Map(
    ((rulesResult.results ?? []) as Array<Record<string, unknown>>).map((row) => [
      String(row.rate_id),
      String(row.mode),
    ]),
  );
  const regionsByRate = new Map<string, string[]>();
  for (const row of (regionsResult.results ?? []) as Array<Record<string, unknown>>) {
    const list = regionsByRate.get(String(row.rate_id)) ?? [];
    list.push(String(row.region_id));
    regionsByRate.set(String(row.rate_id), list);
  }

  const eligibleMewsIds = new Set<string>();
  for (const row of mapped) {
    const mode = modeByRate.get(row.d1Id);
    if (!mode) {
      eligibleMewsIds.add(row.mewsId);
      continue;
    }
    if (!(await flagFor(row.locationId))) {
      eligibleMewsIds.add(row.mewsId);
      continue;
    }
    if (rateRegionEligible(mode as GeoTargetMode, guestRegion, regionsByRate.get(row.d1Id) ?? [])) {
      eligibleMewsIds.add(row.mewsId);
    }
  }
  const isEligible = (mewsId: string | null): boolean =>
    !mewsId || !mapped.some((row) => row.mewsId === mewsId) || eligibleMewsIds.has(mewsId);

  const filteredRates = rates.filter((rate) => isEligible(typeof rate.Id === "string" ? rate.Id : null));
  const sourceCategories: Array<Record<string, any>> = Array.isArray(payload.RoomCategoryAvailabilities)
    ? payload.RoomCategoryAvailabilities
    : [];
  const filteredCategories = sourceCategories.map((category) => {
    const occupancies: Array<Record<string, any>> = Array.isArray(category.RoomOccupancyAvailabilities)
      ? category.RoomOccupancyAvailabilities
      : [];
    return {
      ...category,
      RoomOccupancyAvailabilities: occupancies.map((occupancy) => {
        const next: Record<string, any> = { ...occupancy };
        if (Array.isArray(occupancy.Pricing)) {
          next.Pricing = occupancy.Pricing.filter((entry: Record<string, unknown>) =>
            isEligible(pricingRateId(entry)),
          );
        }
        if (Array.isArray(occupancy.Rates)) {
          next.Rates = occupancy.Rates.filter((entry: Record<string, unknown>) =>
            isEligible(pricingRateId(entry)),
          );
        }
        return next;
      }),
    };
  });

  return {
    ...payload,
    Rates: filteredRates,
    RoomCategoryAvailabilities: filteredCategories,
  };
}
