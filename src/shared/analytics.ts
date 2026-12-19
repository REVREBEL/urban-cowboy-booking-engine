/**
 * COW-165 — shared analytics contract for the Worker aggregation endpoint and
 * the Performance Insights / Guest Behavior dashboard.
 *
 * The D1 facts are restricted and pseudonymous: `analytics_daily` holds
 * property/day/metric/currency aggregates and `analytics_events` holds typed
 * funnel events keyed by an opaque session id. This module is the single
 * source of truth for metric meaning, allowed filters and response shape so
 * the edge and the UI cannot drift. No guest identifier, email, name or raw
 * event payload is ever part of this contract.
 */
import { z } from "zod";

/** Events and daily reports are read inside this window; older rows are considered expired. */
export const ANALYTICS_RETENTION_DAYS = 90;
/** Upper bound on a single report request so a chart cannot scan unbounded D1. */
export const MAX_ANALYTICS_RANGE_DAYS = 92;
/** Maximum raw daily rows returned in the backwards-compatible `items` array. */
export const MAX_ANALYTICS_ITEMS = 5_000;
/** Safety upper bound on distinct SQL-grouped (day, metric, currency) buckets per report. */
export const MAX_ANALYTICS_AGGREGATE_GROUPS = 10_000;
/** Milliseconds per day (UTC). */
export const MS_PER_DAY = 86_400_000;
/** Currency used when the caller does not choose one. */
export const DEFAULT_ANALYTICS_CURRENCY = "USD";

export const ANALYTICS_METRIC_IDS = [
  "lookups",
  "room_views",
  "checkout_starts",
  "bookings",
  "room_nights",
  "revenue",
  "adr",
  "conversion_rate",
] as const;
export type AnalyticsMetricId = (typeof ANALYTICS_METRIC_IDS)[number];

export type AnalyticsMetricUnit = "count" | "currency" | "percent";

export interface AnalyticsMetricDefinition {
  readonly id: AnalyticsMetricId;
  readonly label: string;
  readonly unit: AnalyticsMetricUnit;
  readonly description: string;
  /** True when the metric represents money and must be filtered/formatted in a currency. */
  readonly currencyBearing: boolean;
  /** Derived metrics state their numerator/denominator explicitly. */
  readonly numerator?: AnalyticsMetricId;
  readonly denominator?: AnalyticsMetricId;
}

/**
 * Metric dictionary. Ratios are computed from summed numerators and
 * denominators, never from an average of daily ratios. An undefined ratio is
 * null (shown as N/A in the UI) and carries the reason it is unavailable.
 */
export const ANALYTICS_METRICS: readonly AnalyticsMetricDefinition[] = Object.freeze([
  {
    id: "lookups",
    label: "Property lookups",
    unit: "count",
    description: "Pseudonymous property/room search sessions per day. Currency-free.",
    currencyBearing: false,
  },
  {
    id: "room_views",
    label: "Room views",
    unit: "count",
    description: "Room detail views per day. Currency-free.",
    currencyBearing: false,
  },
  {
    id: "checkout_starts",
    label: "Checkout starts",
    unit: "count",
    description: "Sessions that entered checkout per day. Currency-free.",
    currencyBearing: false,
  },
  {
    id: "bookings",
    label: "Bookings",
    unit: "count",
    description: "Completed bookings per day. Currency-free.",
    currencyBearing: false,
  },
  {
    id: "room_nights",
    label: "Room nights",
    unit: "count",
    description:
      "Sold room nights per day. Stored per booking currency for the ADR denominator; summed across currencies for overall room-night counts.",
    currencyBearing: false,
  },
  {
    id: "revenue",
    label: "Booking revenue",
    unit: "currency",
    description: "Recognized booking value in the selected ISO 4217 currency.",
    currencyBearing: true,
  },
  {
    id: "adr",
    label: "ADR",
    unit: "currency",
    description: "Average daily rate: revenue divided by room nights for the selected currency.",
    currencyBearing: true,
    numerator: "revenue",
    denominator: "room_nights",
  },
  {
    id: "conversion_rate",
    label: "Conversion rate",
    unit: "percent",
    description: "Bookings divided by property lookups for the period. Null when there are no lookups.",
    currencyBearing: false,
    numerator: "bookings",
    denominator: "lookups",
  },
]);

export const ANALYTICS_METRIC_BY_ID: Readonly<Record<AnalyticsMetricId, AnalyticsMetricDefinition>> =
  Object.freeze(
    Object.fromEntries(ANALYTICS_METRICS.map((metric) => [metric.id, metric])) as Record<
      AnalyticsMetricId,
      AnalyticsMetricDefinition
    >,
  );

/** Whitelisted, typed funnel events. Unknown event names are never reported. */
export const ANALYTICS_FUNNEL_EVENTS = [
  { eventType: "lookup", label: "Property lookup" },
  { eventType: "room_view", label: "Room viewed" },
  { eventType: "checkout_start", label: "Checkout started" },
  { eventType: "booking_complete", label: "Booking completed" },
] as const;
export type AnalyticsFunnelEventType = (typeof ANALYTICS_FUNNEL_EVENTS)[number]["eventType"];
export const ANALYTICS_FUNNEL_EVENT_TYPES: readonly AnalyticsFunnelEventType[] =
  ANALYTICS_FUNNEL_EVENTS.map((step) => step.eventType);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function analyticsDaysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return Number.NaN;
  return Math.round((end - start) / MS_PER_DAY) + 1;
}

export const analyticsQuerySchema = z
  .object({
    from: z.string().regex(DAY, "Use YYYY-MM-DD"),
    to: z.string().regex(DAY, "Use YYYY-MM-DD"),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/, "Use an ISO 4217 code")
      .default(DEFAULT_ANALYTICS_CURRENCY),
    metric: z.enum(ANALYTICS_METRIC_IDS).default("revenue"),
  })
  .refine((value) => {
    const start = Date.parse(`${value.from}T00:00:00Z`);
    const end = Date.parse(`${value.to}T00:00:00Z`);
    return Number.isFinite(start) && Number.isFinite(end);
  }, "Use real calendar dates")
  .refine((value) => analyticsDaysBetween(value.from, value.to) >= 1, {
    message: "from must not be after to",
  })
  .refine((value) => analyticsDaysBetween(value.from, value.to) <= MAX_ANALYTICS_RANGE_DAYS, {
    message: `Range must be at most ${MAX_ANALYTICS_RANGE_DAYS} days`,
  });

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export interface AnalyticsFilters {
  readonly from: string;
  readonly to: string;
  readonly currency: string;
  readonly locationId: string | null;
  readonly retentionDays: number;
}

export interface AnalyticsMetricValue {
  readonly id: AnalyticsMetricId;
  readonly label: string;
  readonly unit: AnalyticsMetricUnit;
  readonly value: number | null;
  /** Present only when value is null so the UI can explain an N/A. */
  readonly reason?: string;
}

export interface AnalyticsSeriesPoint {
  readonly day: string;
  /** Null means "no reported value", never zero. */
  readonly value: number | null;
}

export interface AnalyticsFunnelStep {
  readonly eventType: AnalyticsFunnelEventType;
  readonly label: string;
  /** Distinct pseudonymous sessions — no session ids are returned. */
  readonly sessions: number;
}

/** Raw daily facts kept for the read-only table; contains no guest PII. */
export interface AnalyticsDailyRow {
  readonly tenant_id: string;
  readonly location_id: string | null;
  readonly day: string;
  readonly metric: string;
  readonly currency: string;
  readonly value: number;
}

export interface AnalyticsSummaryResponse {
  readonly filters: AnalyticsFilters;
  readonly metrics: readonly AnalyticsMetricValue[];
  readonly series: readonly AnalyticsSeriesPoint[];
  readonly seriesMetric: AnalyticsMetricId;
  readonly funnel: readonly AnalyticsFunnelStep[];
  readonly generatedAt: string;
  /** Count of historical monetary fact rows with unknown ('') currency excluded from ISO totals. */
  readonly unknownCurrencyRows: number;
  /** True when `items` hit `MAX_ANALYTICS_ITEMS` while SQL KPI/series aggregates remain complete. */
  readonly itemsTruncated: boolean;
  /** Backwards-compatible raw rows for the read-only resource table. */
  readonly items: readonly AnalyticsDailyRow[];
}
