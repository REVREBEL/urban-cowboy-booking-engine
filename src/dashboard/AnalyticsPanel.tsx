"use client";

/**
 * COW-165 — Performance Insights and Guest Behavior.
 *
 * Read-only analytics over `analytics_daily` (defined, currency-scoped metrics)
 * and `analytics_events` (pseudonymous funnel counts). The panel never renders
 * session ids, event payloads or any guest identifier; the Worker contract
 * does not return them.
 */
import { useCallback, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import type { DashboardApi } from "./api.ts";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "./states.tsx";
import { useDashboardResource } from "./useDashboardResource.ts";
import {
  ANALYTICS_METRICS,
  ANALYTICS_METRIC_BY_ID,
  DEFAULT_ANALYTICS_CURRENCY,
  type AnalyticsMetricId,
  type AnalyticsMetricUnit,
  type AnalyticsMetricValue,
  type AnalyticsSummaryResponse,
} from "../shared/analytics.ts";

// Default suggestions; users can type any valid ISO 4217 code.
const CURRENCY_SUGGESTIONS = ["USD", "EUR", "GBP"] as const;
const HEADLINE_METRICS: readonly AnalyticsMetricId[] = [
  "revenue",
  "bookings",
  "adr",
  "conversion_rate",
];

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - 29);
  return { from: isoDay(from), to: isoDay(to) };
}

function formatValue(value: number, unit: AnalyticsMetricUnit, currency: string): string {
  try {
    if (unit === "currency") {
      return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
    }
    if (unit === "percent") {
      return new Intl.NumberFormat("en-US", {
        style: "percent",
        maximumFractionDigits: 1,
      }).format(value);
    }
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
  } catch (e) {
    if (e instanceof RangeError) {
      return `${currency} ${value.toFixed(2)}`;
    }
    throw e;
  }
}

function MetricCard({ metric, currency }: { metric: AnalyticsMetricValue; currency: string }) {
  const unavailable = metric.value === null;
  return (
    <Card className="min-w-0">
      <CardHeader className="gap-1 pb-2">
        <CardDescription className="text-xs">{metric.label}</CardDescription>
        <CardTitle
          className="text-xl tabular-nums"
          title={unavailable ? metric.reason : undefined}
        >
          {unavailable
            ? "N/A"
            : formatValue(metric.value, metric.unit, metric.unit === "currency" ? currency : "USD")}
        </CardTitle>
      </CardHeader>
      {unavailable && metric.reason && (
        <CardContent className="pt-0 text-xs text-muted-foreground">{metric.reason}</CardContent>
      )}
    </Card>
  );
}

export function AnalyticsPanel({ api }: { api: DashboardApi }) {
  const [range, setRange] = useState(defaultRange);
  const [currency, setCurrency] = useState<string>(DEFAULT_ANALYTICS_CURRENCY);
  const [metric, setMetric] = useState<AnalyticsMetricId>("revenue");

  // Key changes when any filter changes, clearing stale response state on transition/error.
  const filterKey = `${currency}|${metric}|${range.from}|${range.to}`;

  const load = useCallback(
    () =>
      api.get<AnalyticsSummaryResponse>("/api/analytics/summary", {
        from: range.from,
        to: range.to,
        currency,
        metric,
      }),
    [api, range.from, range.to, currency, metric],
  );
  const resource = useDashboardResource(load, filterKey);
  const rawData = resource.data;

  // Never render or format stale response data under mismatched filters or after a failed refresh.
  const matchesFilters = Boolean(
    rawData &&
      rawData.filters.currency === currency &&
      rawData.seriesMetric === metric &&
      rawData.filters.from === range.from &&
      rawData.filters.to === range.to,
  );
  const activeData = !resource.error && matchesFilters ? rawData : null;
  const isPending = resource.loading || (!resource.error && !matchesFilters);

  const responseCurrency = activeData?.filters.currency ?? currency;
  const responseMetricDef = ANALYTICS_METRIC_BY_ID[activeData?.seriesMetric ?? metric];

  const headline = useMemo(
    () =>
      HEADLINE_METRICS.map((id) => activeData?.metrics.find((entry) => entry.id === id)).filter(
        (entry): entry is AnalyticsMetricValue => Boolean(entry),
      ),
    [activeData],
  );

  const series = activeData?.series ?? [];
  const funnel = activeData?.funnel ?? [];
  const unknownCurrencyRows = activeData?.unknownCurrencyRows ?? 0;
  const hasFacts = Boolean(
    activeData &&
      (activeData.items.length > 0 ||
        unknownCurrencyRows > 0 ||
        series.some((point) => point.value !== null) ||
        funnel.some((step) => step.sessions > 0)),
  );

  const trendConfig = useMemo(
    () => ({ value: { label: responseMetricDef.label, color: "var(--chart-1)" } }),
    [responseMetricDef.label],
  );
  const funnelConfig = useMemo(
    () => ({ sessions: { label: "Sessions", color: "var(--chart-2)" } }),
    [],
  );

  return (
    <section className="flex flex-col gap-4" aria-label="Performance insights and guest behavior">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/30 p-3">
        <label className="flex flex-col gap-1 text-xs font-medium">
          From
          <input
            type="date"
            className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
            value={range.from}
            max={range.to}
            onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          To
          <input
            type="date"
            className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
            value={range.to}
            min={range.from}
            max={isoDay(new Date())}
            onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Currency
          <input
            type="text"
            list="currency-suggestions"
            className="rounded-md border border-input bg-background px-2 py-1.5 text-sm w-24 uppercase"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            pattern="[A-Z]{3}"
            title="ISO 4217 currency code (e.g., USD, EUR, GBP)"
          />
          <datalist id="currency-suggestions">
            {CURRENCY_SUGGESTIONS.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Trend metric
          <Select value={metric} onValueChange={(value) => setMetric(value as AnalyticsMetricId)}>
            <SelectTrigger className="w-48" aria-label="Trend metric">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ANALYTICS_METRICS.map((definition) => (
                <SelectItem key={definition.id} value={definition.id}>
                  {definition.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <Button
          variant="outline"
          colorScheme="light"
          size="small"
          textCase="title"
          onClick={resource.reload}
        >
          Refresh
        </Button>
        <span className="ml-auto text-xs text-muted-foreground" role="status" aria-live="polite">
          {isPending
            ? "Updating…"
            : activeData
              ? `As of ${new Date(activeData.generatedAt).toLocaleString()}`
              : ""}
        </span>
      </div>

      {resource.error && <ErrorPanel message={resource.error} onRetry={resource.reload} />}
      {isPending && !activeData && !resource.error && (
        <LoadingPanel label="Loading performance insights" />
      )}
      {!isPending && !resource.error && activeData && !hasFacts && (
        <EmptyPanel message="No analytics facts have been ingested for this property, period or currency." />
      )}

      {activeData && unknownCurrencyRows > 0 && (
        <div
          role="note"
          className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
        >
          {unknownCurrencyRows} historical monetary fact{" "}
          {unknownCurrencyRows === 1 ? "row" : "rows"} without an ISO 4217 currency code{" "}
          {unknownCurrencyRows === 1 ? "is" : "are"} excluded from {responseCurrency} totals.
        </div>
      )}

      {activeData && hasFacts && (
        <Tabs defaultValue="performance">
          <TabsList aria-label="Analytics views">
            <TabsTrigger value="performance">Performance Insights</TabsTrigger>
            <TabsTrigger value="guests">Guest Behavior</TabsTrigger>
          </TabsList>

          <TabsContent value="performance" className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {headline.map((entry) => (
                <MetricCard key={entry.id} metric={entry} currency={responseCurrency} />
              ))}
            </div>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>{responseMetricDef.label} trend</CardTitle>
                <CardDescription>
                  Daily reported values · {activeData.filters.from} to {activeData.filters.to} ·{" "}
                  {responseCurrency}
                  {activeData.filters.locationId
                    ? ` · ${activeData.filters.locationId}`
                    : " · all properties"}
                  . Gaps mean no value was reported, not zero.
                </CardDescription>
              </CardHeader>
              <CardContent className="pl-2">
                <ChartContainer
                  config={trendConfig}
                  className="h-64 w-full"
                  role="img"
                  aria-label={`${responseMetricDef.label} by day`}
                >
                  <LineChart data={series} margin={{ left: 4, right: 12, top: 8 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis tickLine={false} axisLine={false} width={56} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Line
                      type="monotone"
                      dataKey="value"
                      name={responseMetricDef.label}
                      stroke="var(--color-value)"
                      strokeWidth={2}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ChartContainer>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="guests" className="flex flex-col gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle>Booking path milestones</CardTitle>
                <CardDescription>
                  Distinct pseudonymous sessions per step · {activeData.filters.from} to{" "}
                  {activeData.filters.to}. Events older than {activeData.filters.retentionDays} days
                  are excluded.
                </CardDescription>
              </CardHeader>
              <CardContent className="pl-2">
                <ChartContainer
                  config={funnelConfig}
                  className="h-64 w-full"
                  role="img"
                  aria-label="Booking funnel by pseudonymous session count"
                >
                  <BarChart data={funnel} layout="vertical" margin={{ left: 8, right: 24 }}>
                    <CartesianGrid horizontal={false} />
                    <XAxis type="number" tickLine={false} axisLine={false} allowDecimals={false} />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={140}
                      tickLine={false}
                      axisLine={false}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar
                      dataKey="sessions"
                      name="Sessions"
                      fill="var(--color-sessions)"
                      radius={4}
                    />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
            <p className="text-xs text-muted-foreground">
              Counts are aggregated from pseudonymous session identifiers. No guest name, email,
              identifier or raw event payload is queried or displayed.
            </p>
          </TabsContent>
        </Tabs>
      )}
    </section>
  );
}
