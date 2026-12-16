import type { Env } from "./mews/_lib.ts";
import {
  analyticsQuerySchema,
  ANALYTICS_RETENTION_DAYS,
  MAX_ANALYTICS_RANGE_DAYS,
  DEFAULT_ANALYTICS_CURRENCY,
  ANALYTICS_METRIC_IDS,
  ANALYTICS_METRICS,
  ANALYTICS_FUNNEL_EVENTS,
  ANALYTICS_FUNNEL_EVENT_TYPES,
  ANALYTICS_METRIC_BY_ID,
  type AnalyticsMetricId,
  type AnalyticsMetricDefinition,
  type AnalyticsFunnelEventType,
  type AnalyticsDailyRow,
  type AnalyticsSummaryResponse,
  type AnalyticsFilters,
  type AnalyticsMetricValue,
  type AnalyticsSeriesPoint,
  type AnalyticsFunnelStep,
  analyticsDaysBetween,
  MS_PER_DAY,
} from "../src/shared/analytics.ts";
import { authorizePortfolioFilteredRequest, requestedProperty } from "./auth.ts";

type Ctx = { request: Request; env: Env };

/** Build an exclusive upper bound for created_at comparisons (space-separated format). */
function toExclusiveUpperBound(isoDay: string): string {
  // isoDay is "YYYY-MM-DD"; return next day start in space-separated format
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().replace("T", " ").replace("Z", "");
}

/** Build daily derived metrics from daily aggregates. */
function computeDailyDerived(
  dailyAgg: Record<string, Record<string, number>>,
  dailyAggByCurr: Record<string, Record<string, Record<string, number>>>,
  currency: string,
): Record<string, Record<string, number | null>> {
  // Returns: day -> { metric: value }
  const result: Record<string, Record<string, number | null>> = {};
  for (const day of Object.keys(dailyAgg)) {
    const dayFree = dailyAggByCurr[day][""] || {};
    const dayCurr = dailyAggByCurr[day][currency] || {};
    result[day] = {};
    for (const metric of ANALYTICS_METRIC_IDS) {
      const def = ANALYTICS_METRIC_BY_ID[metric];
      if (!def.currencyBearing) {
        result[day][metric] = dailyAgg[day][metric] ?? null;
      } else if (metric === "adr") {
        const rev = dayCurr["revenue"] ?? 0;
        const rn = dayFree["room_nights"] ?? 0;
        result[day][metric] = rn > 0 ? rev / rn : null;
      } else if (metric === "conversion_rate") {
        const bk = dayFree["bookings"] ?? 0;
        const lk = dayFree["lookups"] ?? 0;
        result[day][metric] = lk > 0 ? bk / lk : null;
      } else {
        result[day][metric] = dayCurr[metric] ?? null;
      }
    }
  }
  return result;
}

export async function analyticsSummary(ctx: Ctx): Promise<Response> {
  // 1. Authorize with portfolio filtered request (portfolio principal; optional verified location via requestedProperty).
  // Return its Response on denial.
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
  // Default from/to = last 30 days ending today (UTC, YYYY-MM-DD).
  const url = new URL(ctx.request.url);

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const toDate = new Date(today);
  const fromDate = new Date(today);
  fromDate.setUTCDate(today.getUTCDate() - 29); // 30 days inclusive
  const formatDate = (d: Date) => d.toISOString().split("T")[0];
  const defaultFrom = formatDate(fromDate);
  const defaultTo = formatDate(toDate);

  const rawFrom = url.searchParams.get("from") ?? defaultFrom;
  const rawTo = url.searchParams.get("to") ?? defaultTo;
  const rawCurrency = url.searchParams.get("currency") ?? DEFAULT_ANALYTICS_CURRENCY;
  const rawMetric = url.searchParams.get("metric") ?? undefined; // let Zod apply default

  // Validate with schema; 400 invalid_query on failure.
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

  // 4. Get optional verified location via requestedProperty (already validated by authorization).
  const locationResult = requestedProperty(ctx.request);
  if (locationResult instanceof Response) return locationResult;
  const locationId = locationResult; // string | null

  // 5. Compute effective from for ANALYTICS_RETENTION_DAYS cutoff.
  const cutoffDate = new Date(today);
  cutoffDate.setUTCDate(today.getUTCDate() - ANALYTICS_RETENTION_DAYS);
  const cutoffString = formatDate(cutoffDate);
  const eventsCutoff = from > cutoffString ? from : cutoffString; // applies to both analytics_daily and analytics_events queries

  // 6. Query analytics_daily: tenant_id = bound tenant, day BETWEEN eventsCutoff/to,
  // optional location_id, location ownership enforced, group by tenant_id,location_id,day,metric,currency,
  // ORDER BY day ASC LIMIT 100000. Never SUM across currencies. Bind all values.
  const dailyConditions: string[] = [
    "tenant_id = ?1",
    "day BETWEEN ?2 AND ?3",
  ];
  const dailyBinds: unknown[] = [principal.tenantId, eventsCutoff, to];

  // Restore baseline location-ownership predicate: location_id must belong to same tenant.
  // This excludes cross-tenant or orphaned location references even in portfolio scope.
  dailyConditions.push("(location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id = analytics_daily.location_id AND l.tenant_id = analytics_daily.tenant_id))");

  if (locationId !== null) {
    dailyConditions.push("location_id = ?4");
    dailyBinds.push(locationId);
  }

  const dailyQuery = `
    SELECT tenant_id, location_id, day, metric, currency, SUM(value) as value
    FROM analytics_daily
    WHERE ${dailyConditions.join(" AND ")}
    GROUP BY tenant_id, location_id, day, metric, currency
    ORDER BY day ASC LIMIT 100000
  `;

  const dailyResult = await db.prepare(dailyQuery).bind(...dailyBinds).all();

  // 7. Process daily rows into AnalyticsDailyRow[] for the response items.
  const items: AnalyticsDailyRow[] = (dailyResult.results ?? []).map(
    (row: any) => ({
      tenant_id: row.tenant_id,
      location_id: row.location_id,
      day: row.day,
      metric: row.metric,
      currency: row.currency,
      value: row.value,
    })
  );

  // 8. Query analytics_events for funnel:
  // tenant_id, created_at within [eventsCutoff 00:00:00, toExclusiveUpperBound(to)) (exclusive upper bound),
  // optional location_id, location ownership enforced, event_type IN ANALYTICS_FUNNEL_EVENT_TYPES,
  // GROUP BY event_type, COUNT(DISTINCT session_id).
  // Also enforce ANALYTICS_RETENTION_DAYS cutoff (eventsCutoff).
  // Never select/return payload_json or session_id.
  // Return every allowed funnel step with 0 when absent.
  const eventConditions: string[] = [
    "tenant_id = ?1",
    "created_at >= ?2",
    "created_at < ?3",
  ];
  const eventBinds: unknown[] = [
    principal.tenantId,
    `${eventsCutoff} 00:00:00`,
    toExclusiveUpperBound(to),
  ];

  // Restore baseline location-ownership predicate for events.
  eventConditions.push("(location_id IS NULL OR EXISTS (SELECT 1 FROM locations l WHERE l.id = analytics_events.location_id AND l.tenant_id = analytics_events.tenant_id))");

  if (locationId !== null) {
    eventConditions.push("location_id = ?4");
    eventBinds.push(locationId);
  }

  // Event type IN clause with placeholders for each whitelisted event type.
  const eventTypePlaceholders = ANALYTICS_FUNNEL_EVENT_TYPES.map(
    (_, i) => `?${eventBinds.length + 1 + i}`
  ).join(",");
  eventConditions.push(`event_type IN (${eventTypePlaceholders})`);
  for (const et of ANALYTICS_FUNNEL_EVENT_TYPES) {
    eventBinds.push(et);
  }

  const eventQuery = `
    SELECT event_type, COUNT(DISTINCT session_id) as sessions
    FROM analytics_events
    WHERE ${eventConditions.join(" AND ")}
    GROUP BY event_type
  `;

  const eventResult = await db.prepare(eventQuery).bind(...eventBinds).all();

  // Build a map of event_type -> sessions from query results.
  const eventMap: Record<string, number> = {};
  for (const row of eventResult.results ?? []) {
    eventMap[row.event_type as AnalyticsFunnelEventType] = Number(row.sessions);
  }

  // Build funnel steps — include every allowed step with 0 when absent.
  const funnel: AnalyticsFunnelStep[] = ANALYTICS_FUNNEL_EVENT_TYPES.map(
    (eventType: AnalyticsFunnelEventType) => {
      const stepDef = ANALYTICS_FUNNEL_EVENTS.find(
        (s) => s.eventType === eventType
      );
      const label: string = stepDef ? stepDef.label : eventType.replace(/_/g, " ");
      return {
        eventType,
        label,
        sessions: eventMap[eventType] ?? 0,
      };
    }
  );

  // 9. Aggregate daily values by metric for series and metrics computation.
  // Separate aggregation for currency-free and currency-bearing metrics.
  const dailyAggregates: Record<string, Record<string, number>> = {};
  const dailyAggregatesByCurrency: Record<string, Record<string, Record<string, number>>> = {};
  // Structure: dailyAggregatesByCurrency[day][currency][metric] = sum

  for (const row of items) {
    const day = row.day;
    const curr = row.currency;

    // Currency-free aggregate (currency === '')
    if (!dailyAggregates[day]) {
      dailyAggregates[day] = {};
    }
    if (!dailyAggregates[day][row.metric]) {
      dailyAggregates[day][row.metric] = 0;
    }
    dailyAggregates[day][row.metric] += row.value;

    // Currency-specific aggregate
    if (!dailyAggregatesByCurrency[day]) {
      dailyAggregatesByCurrency[day] = {};
    }
    if (!dailyAggregatesByCurrency[day][curr]) {
      dailyAggregatesByCurrency[day][curr] = {};
    }
    if (!dailyAggregatesByCurrency[day][curr][row.metric]) {
      dailyAggregatesByCurrency[day][curr][row.metric] = 0;
    }
    dailyAggregatesByCurrency[day][curr][row.metric] += row.value;
  }

  // Pre-compute daily derived metrics for trend series and headline KPIs.
  const dailyDerived = computeDailyDerived(dailyAggregates, dailyAggregatesByCurrency, currency);

  // 10. Compute ANALYTICS_METRICS from summed values.
  // - counts from currency-free rows (currency '')
  // - revenue from currency-bearing rows matching selected currency
  // - derived adr = revenue/room_nights (revenue in selected currency, room_nights from currency-free bucket)
  // - conversion_rate = bookings/lookups (currency-free)
  // - Null + reason when denominator is 0
  // - Ratios from summed numerators/denominators, not averages
  const metricValues: AnalyticsMetricValue[] = ANALYTICS_METRICS.map(
    (def) => {
      if (!def.currencyBearing) {
        // Currency-free metric: sum across all days in range where currency = ''
        let sum = 0;
        for (const day of Object.keys(dailyAggregates)) {
          sum += dailyAggregates[day][def.id] ?? 0;
        }
        return {
          id: def.id,
          label: def.label,
          unit: def.unit,
          value: sum,
        };
      }

      // Currency-bearing metrics
      if (def.id === "adr") {
        // adr = revenue / room_nights (revenue in selected currency, room_nights from currency-free bucket)
        let revenueSum = 0;
        let roomNightsSum = 0;
        for (const day of Object.keys(dailyAggregatesByCurrency)) {
          const dayC = dailyAggregatesByCurrency[day][currency] || {};
          const dayFree = dailyAggregatesByCurrency[day][""] || {};
          revenueSum += dayC["revenue"] ?? 0;
          roomNightsSum += dayFree["room_nights"] ?? 0;
        }
        const value = roomNightsSum > 0 ? revenueSum / roomNightsSum : null;
        const reason = roomNightsSum === 0 ? "no_room_nights_in_currency" : undefined;
        return {
          id: def.id,
          label: def.label,
          unit: def.unit,
          value,
          reason,
        };
      }

      if (def.id === "conversion_rate") {
        // conversion_rate = bookings / lookups from summed values (both currency-free)
        let bookingsSum = 0;
        let lookupsSum = 0;
        for (const day of Object.keys(dailyAggregates)) {
          bookingsSum += dailyAggregates[day]["bookings"] ?? 0;
          lookupsSum += dailyAggregates[day]["lookups"] ?? 0;
        }
        const value = lookupsSum > 0 ? bookingsSum / lookupsSum : null;
        const reason = lookupsSum === 0 ? "no_lookups" : undefined;
        return {
          id: def.id,
          label: def.label,
          unit: def.unit,
          value,
          reason,
        };
      }

      // For other currency-bearing metrics (revenue): sum of value where metric matches and currency selected
      let sum = 0;
      for (const day of Object.keys(dailyAggregatesByCurrency)) {
        sum += dailyAggregatesByCurrency[day][currency]?.[def.id] ?? 0;
      }
      return {
        id: def.id,
        label: def.label,
        unit: def.unit,
        value: sum,
      };
    }
  );

  // 11. Build series for the selected metric over every day in [eventsCutoff,to] with null for missing days.
  // Use dailyDerived for derived metrics (ADR, conversion_rate).
  const series: AnalyticsSeriesPoint[] = [];
  const totalDays = analyticsDaysBetween(eventsCutoff, to);
  for (let i = 0; i < totalDays; i++) {
    const day = new Date(Date.parse(`${eventsCutoff}T00:00:00Z`) + i * MS_PER_DAY);
    const dayStr = day.toISOString().split("T")[0];

    let value: number | null = null;
    const metricDef = ANALYTICS_METRIC_BY_ID[metric];

    if (!metricDef.currencyBearing) {
      value = dailyAggregates[dayStr]?.[metric] ?? null;
    } else {
      value = dailyDerived[dayStr]?.[metric] ?? null;
    }

    series.push({
      day: dayStr,
      value,
    });
  }

  // 12. Return AnalyticsSummaryResponse shape.
  return new Response(JSON.stringify({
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
    items,
  }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
