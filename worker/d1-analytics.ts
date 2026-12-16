import type { Env } from "./mews/_lib";
import {
  analyticsQuerySchema,
  ANALYTICS_RETENTION_DAYS,
  MAX_ANALYTICS_RANGE_DAYS,
  DEFAULT_ANALYTICS_CURRENCY,
  ANALYTICS_METRIC_IDS,
  ANALYTICS_METRICS,
  ANALYTICS_FUNNEL_EVENTS,
  ANALYTICS_FUNNEL_EVENT_TYPES,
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

  const rawFrom = url.searchParams.get("from") || defaultFrom;
  const rawTo = url.searchParams.get("to") || defaultTo;
  const rawCurrency = url.searchParams.get("currency") || DEFAULT_ANALYTICS_CURRENCY;
  const rawMetric = url.searchParams.get("metric") || "revenue";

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
  // optional location_id, group by tenant_id,location_id,day,metric,currency,
  // ORDER BY day ASC LIMIT 100000. Never SUM across currencies. Bind all values.
  const dailyConditions: string[] = [
    "tenant_id = ?1",
    "day BETWEEN ?2 AND ?3",
  ];
  const dailyBinds: unknown[] = [principal.tenantId, eventsCutoff, to];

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
  // tenant_id, created_at within [from T00:00:00Z, to T23:59:59.999Z),
  // optional location_id, event_type IN ANALYTICS_FUNNEL_EVENT_TYPES,
  // GROUP BY event_type, COUNT(DISTINCT session_id).
  // Also enforce ANALYTICS_RETENTION_DAYS cutoff.
  // Never select/return payload_json or session_id.
  // Return every allowed funnel step with 0 when absent.
  const eventConditions: string[] = [
    "tenant_id = ?1",
    "created_at >= ?2",
    "created_at <= ?3",
  ];
  const eventBinds: unknown[] = [
    principal.tenantId,
    `${from}T00:00:00Z`,
    `${to}T23:59:59.999`,
  ];

  if (locationId !== null) {
    eventConditions.push("location_id = ?4");
    eventBinds.push(locationId);
  }

  // Retention cutoff: events older than ANALYTICS_RETENTION_DAYS are expired (eventsCutoff).
  eventConditions.push("created_at >= ?5");
  eventBinds.push(cutoffString);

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
    // row.event_type is a whitelisted AnalyticsFunnelEventType; cast for index.
    // row.sessions is unknown from sqlite row-level types; cast to number.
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
  // Key: day string, Value: Record of metric -> summed value.
  const dailyAggregates: Record<string, Record<string, number>> = {};
  for (const row of items) {
    const key = row.day;
    if (!dailyAggregates[key]) {
      dailyAggregates[key] = {};
    }
    if (!dailyAggregates[key][row.metric]) {
      dailyAggregates[key][row.metric] = 0;
    }
    dailyAggregates[key][row.metric] += row.value;
  }

  // 10. Compute ANALYTICS_METRICS from summed values.
  // - counts from currency-bearing=false rows (currency '')
  // - revenue from currency-bearing rows matching selected currency
  // - derived adr = revenue/room_nights, conversion_rate = bookings/lookups from summed values
  // - Null + reason when denominator is 0
  // - Ratios from summed numerators/denominators, not averages
  const metricValues: AnalyticsMetricValue[] = ANALYTICS_METRICS.map(
    (def) => {
      if (!def.currencyBearing) {
        // Currency-free metric: count from rows where currency = ''
        const row = items.find(
          (r: any) => r.metric === def.id && r.currency === ""
        );
        const count = row ? row.value : 0;
        return {
          id: def.id,
          label: def.label,
          unit: def.unit,
          value: count,
        };
      }

      // Currency-bearing metric
      if (def.id === "adr") {
        // adr = revenue / room_nights (derived, numerator: revenue, denominator: room_nights)
        const revenueRow = items.find(
          (r: any) => r.metric === "revenue" && r.currency === currency
        );
        const revenue = revenueRow ? revenueRow.value : 0;
        const roomNightsRow = items.find(
          (r: any) => r.metric === "room_nights" && r.currency === ""
        );
        const roomNights = roomNightsRow ? roomNightsRow.value : 0;
        const value = roomNights > 0 ? revenue / roomNights : null;
        const reason = roomNights === 0 ? "no_room_nights" : undefined;
        return {
          id: def.id,
          label: def.label,
          unit: def.unit,
          value,
          reason,
        };
      }

      if (def.id === "conversion_rate") {
        // conversion_rate = bookings / lookups from summed values (numerator: bookings, denominator: lookups)
        // Both are currency-free metrics.
        const bookingsRow = items.find(
          (r: any) => r.metric === "bookings" && r.currency === ""
        );
        const lookupsRow = items.find(
          (r: any) => r.metric === "lookups" && r.currency === ""
        );
        const bookings = bookingsRow ? bookingsRow.value : 0;
        const lookups = lookupsRow ? lookupsRow.value : 0;
        const value = lookups > 0 ? bookings / lookups : null;
        const reason = lookups === 0 ? "no_lookups" : undefined;
        return {
          id: def.id,
          label: def.label,
          unit: def.unit,
          value,
          reason,
        };
      }

      // For other currency-bearing metrics (revenue): sum of value where metric matches and currency selected
      const row = items.find(
        (r: any) => r.metric === def.id && r.currency === currency
      );
      const value = row ? row.value : 0;
      return {
        id: def.id,
        label: def.label,
        unit: def.unit,
        value,
      };
    }
  );

  // 11. Build series for the selected metric over every day in [eventsCutoff,to] with null for missing days.
  const series: AnalyticsSeriesPoint[] = [];
  const totalDays = analyticsDaysBetween(eventsCutoff, to);
  for (let i = 0; i < totalDays; i++) {
    const day = new Date(Date.parse(`${eventsCutoff}T00:00:00Z`) + i * MS_PER_DAY);
    const dayStr = day.toISOString().split("T")[0];
    const value = dailyAggregates[dayStr]?.[metric];
    series.push({
      day: dayStr,
      value: value !== undefined ? value : null,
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