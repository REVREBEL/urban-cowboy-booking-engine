/**
 * Guest rate geo eligibility resolver (COW-157).
 *
 * Keeps Mews availability handlers free of D1 access; filters the merged
 * availability payload by `ref_geo_rules` when `booking.rate_geo_targeting`
 * is enabled. Unmapped rates, missing rules, unknown guest region, and any
 * resolver error fail open.
 */

export const RATE_GEO_TARGETING_KEY = "booking.rate_geo_targeting";

export type GeoTargetMode =
  | "none"
  | "exclude_us"
  | "exclude_north_america"
  | "international_all"
  | "international_selected";

export type GeoRegionCode = "europe" | "asia" | "mexico" | "canada" | "united_states";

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

export function rateRegionEligible(
  mode: GeoTargetMode,
  region: string,
  selectedRegions: readonly string[] = [],
): boolean {
  switch (mode) {
    case "none":
      return true;
    case "exclude_us":
      return region !== "united_states";
    case "exclude_north_america":
      return !["united_states", "canada", "mexico"].includes(region);
    case "international_all":
      return region !== "united_states";
    case "international_selected":
      return selectedRegions.includes(region);
    default:
      return true;
  }
}

function parseBoolValue(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) === true;
    } catch {
      return raw === "true";
    }
  }
  return false;
}

/**
 * Resolve `booking.rate_geo_targeting` with property override > tenant > system (false).
 */
export async function isRateGeoTargetingEnabled(
  db: D1Database,
  tenantId: string,
  locationId: string | null,
): Promise<boolean> {
  if (locationId) {
    try {
      const propertyRow = await db
        .prepare(
          `SELECT l.value, l.enabled
             FROM app_settings_locations l
             JOIN app_settings s ON s.tenant_id = l.tenant_id AND s.id = l.setting_id
            WHERE l.tenant_id = ?1 AND l.location_id = ?2 AND s.setting_key = ?3`,
        )
        .bind(tenantId, locationId, RATE_GEO_TARGETING_KEY)
        .first<{ value: string | null; enabled: number }>();
      if (propertyRow) {
        return propertyRow.enabled === 1 && parseBoolValue(propertyRow.value);
      }
    } catch {
      // Fall back to tenant row if location override table is unavailable.
    }
  }
  const tenantRow = await db
    .prepare(
      `SELECT value, enabled
         FROM app_settings
        WHERE tenant_id = ?1 AND setting_key = ?2`,
    )
    .bind(tenantId, RATE_GEO_TARGETING_KEY)
    .first<{ value: string | null; enabled: number }>();
  if (!tenantRow) return false;
  return tenantRow.enabled === 1 && parseBoolValue(tenantRow.value);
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

export async function filterAvailabilityByGeoTargeting<T extends Record<string, unknown>>(
  db: D1Database,
  tenantId: string,
  payload: T,
  guestRegion: GeoRegionCode | null,
): Promise<T> {
  if (!guestRegion) return payload;
  const rates: Array<Record<string, unknown>> = Array.isArray(payload.Rates)
    ? (payload.Rates as Array<Record<string, unknown>>)
    : [];
  const mewsIds = rates
    .map((rate) => (typeof rate.Id === "string" ? rate.Id : null))
    .filter((id): id is string => Boolean(id));
  if (!mewsIds.length) return payload;

  const placeholders = mewsIds.map((_, index) => `?${index + 2}`).join(",");
  const mappedResult = await db
    .prepare(
      `SELECT id, location_id, rate_product_id
         FROM rates
        WHERE tenant_id = ?1 AND rate_product_id IN (${placeholders})`,
    )
    .bind(tenantId, ...mewsIds)
    .all<Record<string, unknown>>();
  const mapped: RateGeoRow[] = (mappedResult.results ?? [])
    .filter((row) => typeof row.rate_product_id === "string")
    .map((row) => ({
      d1Id: String(row.id),
      mewsId: String(row.rate_product_id),
      locationId: row.location_id ? String(row.location_id) : null,
    }));
  if (!mapped.length) return payload;

  const enabledByLocation = new Map<string, boolean>();
  const flagFor = async (locationId: string | null): Promise<boolean> => {
    const cacheKey = locationId ?? "";
    let enabled = enabledByLocation.get(cacheKey);
    if (enabled === undefined) {
      enabled = await isRateGeoTargetingEnabled(db, tenantId, locationId);
      enabledByLocation.set(cacheKey, enabled);
    }
    return enabled;
  };

  const d1Ids = mapped.map((row) => row.d1Id);
  const d1Placeholders = d1Ids.map((_, index) => `?${index + 2}`).join(",");
  const [rulesResult, regionsResult] = await Promise.all([
    db
      .prepare(
        `SELECT rate_id, mode FROM ref_geo_rules
          WHERE tenant_id = ?1 AND rate_id IN (${d1Placeholders})`,
      )
      .bind(tenantId, ...d1Ids)
      .all<Record<string, unknown>>(),
    db
      .prepare(
        `SELECT rate_id, region_id FROM ref_geo_rule_regions
          WHERE tenant_id = ?1 AND rate_id IN (${d1Placeholders})`,
      )
      .bind(tenantId, ...d1Ids)
      .all<Record<string, unknown>>(),
  ]);

  const modeByRate = new Map(
    (rulesResult.results ?? []).map((row) => [String(row.rate_id), String(row.mode)]),
  );
  const regionsByRate = new Map<string, string[]>();
  for (const row of regionsResult.results ?? []) {
    const list = regionsByRate.get(String(row.rate_id)) ?? [];
    list.push(String(row.region_id));
    regionsByRate.set(String(row.rate_id), list);
  }

  const eligibleMewsIds = new Set<string>();
  for (const row of mapped) {
    const mode = modeByRate.get(row.d1Id);
    if (!mode || !(await flagFor(row.locationId))) {
      eligibleMewsIds.add(row.mewsId);
      continue;
    }
    if (rateRegionEligible(mode as GeoTargetMode, guestRegion, regionsByRate.get(row.d1Id) ?? [])) {
      eligibleMewsIds.add(row.mewsId);
    }
  }

  const mappedSet = new Set(mapped.map((row) => row.mewsId));
  const isEligible = (mewsId: string | null): boolean =>
    !mewsId || !mappedSet.has(mewsId) || eligibleMewsIds.has(mewsId);

  const filteredRates = rates.filter((rate) =>
    isEligible(typeof rate.Id === "string" ? rate.Id : null),
  );
  const sourceCategories: Array<Record<string, unknown>> = Array.isArray(
    payload.RoomCategoryAvailabilities,
  )
    ? (payload.RoomCategoryAvailabilities as Array<Record<string, unknown>>)
    : [];
  const filteredCategories = sourceCategories.map((category) => {
    const occupancies: Array<Record<string, unknown>> = Array.isArray(
      category.RoomOccupancyAvailabilities,
    )
      ? (category.RoomOccupancyAvailabilities as Array<Record<string, unknown>>)
      : [];
    return {
      ...category,
      RoomOccupancyAvailabilities: occupancies.map((occupancy) => {
        const next: Record<string, unknown> = { ...occupancy };
        if (Array.isArray(occupancy.Pricing)) {
          next.Pricing = occupancy.Pricing.filter((entry) =>
            isEligible(pricingRateId(entry as Record<string, unknown>)),
          );
        }
        if (Array.isArray(occupancy.Rates)) {
          next.Rates = occupancy.Rates.filter((entry) =>
            isEligible(pricingRateId(entry as Record<string, unknown>)),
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
