import type { Env } from "./mews/_lib.ts";
import {
  analyticsQuerySchema,
  ANALYTICS_RETENTION_DAYS,
  MAX_ANALYTICS_ITEMS,
  MAX_ANALYTICS_AGGREGATE_GROUPS,
  DEFAULT_ANALYTICS_CURRENCY,
  ANALYTICS_METRICS,
  ANALYTICS_FUNNEL_EVENTS,
  ANALYTICS_FUNNEL_EVENT_TYPES,
  ANALYTICS_METRIC_BY_ID,
  type AnalyticsMetricDefinition,
  type AnalyticsFunnelEventType,
  type AnalyticsDailyRow,
  type AnalyticsSummaryResponse,
  type AnalyticsMetricValue,
  type AnalyticsSeriesPoint,
  type AnalyticsFunnelStep,
  analyticsDaysBetween,
  MS_PER_DAY,
} from "../src/shared/analytics.ts";
import { authorizePortfolioFilteredRequest, requestedProperty } from "./auth.ts";

export interface AnalyticsSummaryOptions {
  /** Overrides `MAX_ANALYTICS_ITEMS` in tests to exercise raw-row pagination independently of SQL totals. */
  maxItems?: number;
  /** Overrides `MAX_ANALYTICS_AGGREGATE_GROUPS` in tests to exercise incomplete-report rejection. */
  maxAggregateGroups?: number;
  /** Optional UTC clock override (`YYYY-MM-DD`) for deterministic retention/default-window tests. */
  now?: Date;
}

type Ctx = { request: Request; env: Env; options?: AnalyticsSummaryOptions };

interface MetricBucket {
  /** Dimensionless count sums across the bucket (`lookups`, `bookings`, overall `room_nights`, etc.). */
  counts: Record<string, number>;
  /** Tracks which count metrics had at least one reported row in the bucket. */
  hasCount: Record<string, boolean>;
  /** Currency-scoped sums (`currency` -> `metric` -> sum), preserving currency on `revenue` and `room_nights`. */
  byCurrency: Record<string, Record<string, number>>;
  /** Tracks which currency-scoped metrics had at least one reported row (`currency` -> `metric` -> true). */
  hasByCurrency: Record<string, Record<string, boolean>>;
  /** Count of monetary rows (`revenue` / `adr`) stored with legacy unknown currency `''`. */
  unknownCurrencyMoneyRows: number;
}

function emptyBucket(): MetricBucket {
  return {
    counts: {},
    hasCount: {},
    byCurrency: {},
    hasByCurrency: {},
    unknownCurrencyMoneyRows: 0,
  };
}

function formatUtcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Exclusive next-day calendar prefix (`YYYY-MM-DD`).
 *
 * In SQLite BINARY collation, every timestamp on `isoDay` — whether SQLite default
 * `YYYY-MM-DD HH:MM:SS`, fractional `YYYY-MM-DD HH:MM:SS.SSS`, or ISO 8601
 * `YYYY-MM-DDTHH:MM:SS(.sss)Z` — sorts `>= isoDay` and `< nextIsoDay(isoDay)`, while
 * exact next-day midnight in BOTH formats (`nextDay 00:00:00` and `nextDayT00:00:00Z`)
 * has prefix `nextDay` with length > 10 and therefore sorts `>= nextDay` (excluded).
 */
function nextIsoDay(isoDay: string): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return formatUtcDay(d);
}

/**
 * Shared metric evaluator used at BOTH period-headline and daily-trend granularity.
 * Derived ratios (`conversion_rate`, `adr`) are always evaluated BEFORE dimension
 * branching so `conversion_rate` (`currencyBearing: false`) is never shadowed by raw
 * count lookup, and `adr` always divides selected-currency revenue by selected-currency
 * room nights.
 */
function evaluateBucketMetric(
  def: AnalyticsMetricDefinition,
  bucket: MetricBucket,
  currency: string,
  granularity: "headline" | "daily",
): { value: number | null; reason?: string } {
  // 1. Derived ratios FIRST (before any currencyBearing branch).
  if (def.id === "conversion_rate") {
    const bookings = bucket.counts["bookings"] ?? 0;
    const lookups = bucket.counts["lookups"] ?? 0;
    if (lookups <= 0) {
      return { value: null, reason: "no_lookups" };
    }
    return { value: bookings / lookups };
  }

  if (def.id === "adr") {
    const currTotals = bucket.byCurrency[currency] ?? {};
    const currPresent = bucket.hasByCurrency[currency] ?? {};
    const hasRevenue = Boolean(currPresent["revenue"]);
    const revenue = currTotals["revenue"] ?? 0;
    const roomNights = currTotals["room_nights"] ?? 0;

    if (!hasRevenue || roomNights <= 0) {
      if (!hasRevenue && roomNights <= 0 && bucket.unknownCurrencyMoneyRows > 0) {
        return { value: null, reason: "unknown_legacy_currency" };
      }
      if (roomNights <= 0) {
        return { value: null, reason: "no_room_nights_in_currency" };
      }
      return { value: null, reason: "no_revenue_in_currency" };
    }
    return { value: revenue / roomNights };
  }

  // 2. Non-derived currency-free count metrics (`lookups`, `room_views`, `checkout_starts`, `bookings`, `room_nights`).
  if (!def.currencyBearing) {
    if (granularity === "daily") {
      return { value: bucket.hasCount[def.id] ? (bucket.counts[def.id] ?? 0) : null };
    }
    return { value: bucket.counts[def.id] ?? 0 };
  }

  // 3. Non-derived currency-bearing money metrics (`revenue`).
  const currTotals = bucket.byCurrency[currency] ?? {};
  const currPresent = bucket.hasByCurrency[currency] ?? {};
  if (granularity === "daily") {
    return { value: currPresent[def.id] ? (currTotals[def.id] ?? 0) : null };
  }
  if (!currPresent[def.id] && bucket.unknownCurrencyMoneyRows > 0) {
    return { value: null, reason: "unknown_legacy_currency" };
  }
  return { value: currTotals[def.id] ?? 0 };
}

export async function analyticsSummary(ctx: Ctx): Promise<Response> {
  // 1. Authorize with portfolio filtered request (portfolio principal; optional verified location via requestedProperty).
  const principal = await authorizePortfolioFilteredRequest(ctx.request, ctx.env, "viewer");
  if (principal instanceof Response) return principal;

  // 2. Check DB availability — 503 if no DB.
  const db = ctx.env.DB;
  if (!db) {
    console.error("[analytics] D1 binding missing — check wrangler.toml [d1_databases]");
    return new Response(JSON.stringify({ error: "D1 not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  // 3. Parse query parameters from URL with defaults, then validate with schema.
  const url = new URL(ctx.request.url);

  const today = ctx.options?.now ? new Date(ctx.options.now) : new Date();
  today.setUTCHours(0, 0, 0, 0);
  const toDate = new Date(today);
  const fromDate = new Date(today);
  fromDate.setUTCDate(today.getUTCDate() - 29); // 30 days inclusive
  const defaultFrom = formatUtcDay(fromDate);
  const defaultTo = formatUtcDay(toDate);

  const rawFrom = url.searchParams.get("from") ?? defaultFrom;
  const rawTo = url.searchParams.get("to") ?? defaultTo;
  const rawCurrency = url.searchParams.get("currency") ?? DEFAULT_ANALYTICS_CURRENCY;
  const rawMetric = url.searchParams.get("metric") ?? undefined;

  const parsed = analyticsQuerySchema.safeParse({
    from: rawFrom,
    to: rawTo,
    currency: rawCurrency,
    metric: rawMetric,
  });

  if (!parsed.success) {
    return new Response(JSON.stringify({ error: "invalid_query" }), {
      status: 400,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  const { from, to, currency, metric } = parsed.data;

  // 4. Optional verified location via requestedProperty.
  const locationResult = requestedProperty(ctx.request);
  if (locationResult instanceof Response) return locationResult;
  const locationId = locationResult;

  // 5. Enforce ANALYTICS_RETENTION_DAYS cutoff consistently across daily facts and funnel events.
  const cutoffDate = new Date(today);
  cutoffDate.setUTCDate(today.getUTCDate() - ANALYTICS_RETENTION_DAYS);
  const cutoffString = formatUtcDay(cutoffDate);
  const effectiveFrom = from > cutoffString ? from : cutoffString;

  const maxItems = ctx.options?.maxItems ?? MAX_ANALYTICS_ITEMS;
  const maxAggregateGroups = ctx.options?.maxAggregateGroups ?? MAX_ANALYTICS_AGGREGATE_GROUPS;

  // 6. Shared tenant + retention + location-ownership predicate for analytics_daily.
  const dailyConditions: string[] = [
    "tenant_id = ?1",
    "day BETWEEN ?2 AND ?3",
    "(location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id = analytics_daily.location_id AND l.tenant_id = analytics_daily.tenant_id))",
  ];
  const dailyBaseBinds: unknown[] = [principal.tenantId, effectiveFrom, to];

  if (locationId !== null) {
    dailyConditions.push("location_id = ?4");
    dailyBaseBinds.push(locationId);
  }

  // 6a. Aggregate in SQL across all properties in scope so large portfolios never
  // suffer silent KPI/trend truncation when raw property rows exceed `maxItems`.
  // Also fetch `maxAggregateGroups + 1` and fail closed with an explicit error if exceeded.
  const aggLimitPos = dailyBaseBinds.length + 1;
  const dailyAggregateQuery = `
    SELECT
      day,
      metric,
      currency,
      SUM(value) AS value,
      COUNT(*) AS row_count
    FROM analytics_daily
    WHERE ${dailyConditions.join(" AND ")}
    GROUP BY day, metric, currency
    ORDER BY day ASC
    LIMIT ?${aggLimitPos}
  `;
  const dailyAggResult = await db
    .prepare(dailyAggregateQuery)
    .bind(...dailyBaseBinds, maxAggregateGroups + 1)
    .all();
  const aggRows = dailyAggResult.results ?? [];
  if (aggRows.length > maxAggregateGroups) {
    return new Response(
      JSON.stringify({
        error: "incomplete_report",
        reason: "aggregate_group_limit_exceeded",
      }),
      {
        status: 422,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      },
    );
  }

  // 6b. Fetch bounded raw rows for the backwards-compatible `items` table (`maxItems + 1` detects truncation).
  const itemsLimitPos = dailyBaseBinds.length + 1;
  const dailyItemsQuery = `
    SELECT tenant_id, location_id, day, metric, currency, SUM(value) AS value
    FROM analytics_daily
    WHERE ${dailyConditions.join(" AND ")}
    GROUP BY tenant_id, location_id, day, metric, currency
    ORDER BY day ASC, location_id ASC, metric ASC, currency ASC
    LIMIT ?${itemsLimitPos}
  `;
  const dailyItemsResult = await db
    .prepare(dailyItemsQuery)
    .bind(...dailyBaseBinds, maxItems + 1)
    .all();
  const rawDailyItems = dailyItemsResult.results ?? [];
  const itemsTruncated = rawDailyItems.length > maxItems;
  const items: AnalyticsDailyRow[] = rawDailyItems.slice(0, maxItems).map((row: any) => ({
    tenant_id: String(row.tenant_id),
    location_id: row.location_id === null || row.location_id === undefined ? null : String(row.location_id),
    day: String(row.day),
    metric: String(row.metric),
    currency: String(row.currency ?? ""),
    value: Number(row.value),
  }));

  // 7. Query analytics_events for pseudonymous funnel:
  // Half-open day interval [effectiveFrom, nextIsoDay(to)) matches both SQLite
  // `YYYY-MM-DD HH:MM:SS` and ISO `YYYY-MM-DDTHH:MM:SS(.sss)Z` timestamps while
  // excluding exact next-day midnight in both formats.
  const eventConditions: string[] = [
    "tenant_id = ?1",
    "created_at >= ?2",
    "created_at < ?3",
    "(location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id = analytics_events.location_id AND l.tenant_id = analytics_events.tenant_id))",
  ];
  const eventBinds: unknown[] = [
    principal.tenantId,
    effectiveFrom,
    nextIsoDay(to),
  ];

  if (locationId !== null) {
    eventConditions.push("location_id = ?4");
    eventBinds.push(locationId);
  }

  const eventTypePlaceholders = ANALYTICS_FUNNEL_EVENT_TYPES.map(
    (_, i) => `?${eventBinds.length + 1 + i}`,
  ).join(",");
  eventConditions.push(`event_type IN (${eventTypePlaceholders})`);
  for (const et of ANALYTICS_FUNNEL_EVENT_TYPES) {
    eventBinds.push(et);
  }

  const eventQuery = `
    SELECT event_type, COUNT(DISTINCT session_id) AS sessions
    FROM analytics_events
    WHERE ${eventConditions.join(" AND ")}
    GROUP BY event_type
  `;
  const eventResult = await db.prepare(eventQuery).bind(...eventBinds).all();

  const eventMap: Record<string, number> = {};
  for (const row of eventResult.results ?? []) {
    eventMap[String((row as any).event_type)] = Number((row as any).sessions);
  }

  const funnel: AnalyticsFunnelStep[] = ANALYTICS_FUNNEL_EVENT_TYPES.map(
    (eventType: AnalyticsFunnelEventType) => {
      const stepDef = ANALYTICS_FUNNEL_EVENTS.find((s) => s.eventType === eventType);
      return {
        eventType,
        label: stepDef ? stepDef.label : eventType.replace(/_/g, " "),
        sessions: eventMap[eventType] ?? 0,
      };
    },
  );

  // 8. Populate period and per-day buckets from SQL-aggregated rows.
  // Also prevent double-counting overall `room_nights` if a day has both legacy `''`
  // summary rows and currency-attributed rows,Wait: check per-day currency attribution first.
  const periodBucket = emptyBucket();
  const dayBuckets: Record<string, MetricBucket> = {};

  // Detect days that carry currency-attributed room_nights vs legacy '' room_nights.
  const dayHasAttributedRoomNights = new Set<string>();
  const dayHasCurrencyFreeRoomNights = new Set<string>();
  for (const raw of aggRows as any[]) {
    if (String(raw.metric) === "room_nights") {
      if (String(raw.currency ?? "") !== "") {
        dayHasAttributedRoomNights.add(String(raw.day));
      } else {
        dayHasCurrencyFreeRoomNights.add(String(raw.day));
      }
    }
  }

  for (const raw of aggRows as any[]) {
    const day = String(raw.day);
    const metricId = String(raw.metric);
    const curr = String(raw.currency ?? "");
    const val = Number(raw.value);
    const rowCount = Number(raw.row_count ?? 1);
    const def = (ANALYTICS_METRIC_BY_ID as Record<string, AnalyticsMetricDefinition | undefined>)[metricId];

    if (!dayBuckets[day]) {
      dayBuckets[day] = emptyBucket();
    }
    const dBucket = dayBuckets[day];

    // Track historical monetary rows stored with empty/unknown currency ''.
    if (def?.currencyBearing && curr === "") {
      periodBucket.unknownCurrencyMoneyRows += rowCount;
      dBucket.unknownCurrencyMoneyRows += rowCount;
    }

    // Record currency-scoped values (used for `revenue` and currency-matched `room_nights` in ADR).
    if (!periodBucket.byCurrency[curr]) periodBucket.byCurrency[curr] = {};
    if (!periodBucket.hasByCurrency[curr]) periodBucket.hasByCurrency[curr] = {};
    periodBucket.byCurrency[curr][metricId] = (periodBucket.byCurrency[curr][metricId] ?? 0) + val;
    periodBucket.hasByCurrency[curr][metricId] = true;

    if (!dBucket.byCurrency[curr]) dBucket.byCurrency[curr] = {};
    if (!dBucket.hasByCurrency[curr]) dBucket.hasByCurrency[curr] = {};
    dBucket.byCurrency[curr][metricId] = (dBucket.byCurrency[curr][metricId] ?? 0) + val;
    dBucket.hasByCurrency[curr][metricId] = true;

    // Record dimensionless count totals (`lookups`, `room_views`, `checkout_starts`, `bookings`, `room_nights`).
    if (def && !def.currencyBearing && !def.numerator) {
      // For `room_nights`, currency-attributed rows (e.g. USD + EUR) sum to overall room nights;
      // if both '' and attributed rows exist on the same day, prefer '' to avoid double-counting.
      const skipDuplicateAttributedRoomNights =
        metricId === "room_nights" &&
        curr !== "" &&
        dayHasCurrencyFreeRoomNights.has(day) &&
        dayHasAttributedRoomNights.has(day);
      // Other currency-free counts use '' (or attributed rows if no '' row exists).
      if (!skipDuplicateAttributedRoomNights && (metricId === "room_nights" || curr === "")) {
        periodBucket.counts[metricId] = (periodBucket.counts[metricId] ?? 0) + val;
        periodBucket.hasCount[metricId] = true;
        dBucket.counts[metricId] = (dBucket.counts[metricId] ?? 0) + val;
        dBucket.hasCount[metricId] = true;
      }
    }
  }

  // 9. Compute headline metrics from summed period bucket.
  const metricValues: AnalyticsMetricValue[] = ANALYTICS_METRICS.map((def) => {
    const evaluated = evaluateBucketMetric(def, periodBucket, currency, "headline");
    return {
      id: def.id,
      label: def.label,
      unit: def.unit,
      value: evaluated.value,
      ...(evaluated.reason ? { reason: evaluated.reason } : {}),
    };
  });

  // 10. Build daily trend series over [effectiveFrom, to] using the exact same evaluator.
  const series: AnalyticsSeriesPoint[] = [];
  if (effectiveFrom <= to) {
    const selectedDef = ANALYTICS_METRIC_BY_ID[metric];
    const totalDays = analyticsDaysBetween(effectiveFrom, to);
    const startMs = Date.parse(`${effectiveFrom}T00:00:00Z`);
    for (let i = 0; i < totalDays; i++) {
      const dayStr = formatUtcDay(new Date(startMs + i * MS_PER_DAY));
      const dBucket = dayBuckets[dayStr];
      const value = dBucket
        ? evaluateBucketMetric(selectedDef, dBucket, currency, "daily").value
        : null;
      series.push({ day: dayStr, value });
    }
  }

  // 11. Return AnalyticsSummaryResponse.
  const responseBody: AnalyticsSummaryResponse = {
    filters: {
      from,
      to,
      currency,
      locationId: locationId ?? null,
      retentionDays: ANALYTICS_RETENTION_DAYS,
    },
    metrics: metricValues,
    series,
    seriesMetric: metric,
    funnel,
    generatedAt: new Date().toISOString(),
    unknownCurrencyRows: periodBucket.unknownCurrencyMoneyRows,
    itemsTruncated,
    items,
  };

  return new Response(JSON.stringify(responseBody), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
