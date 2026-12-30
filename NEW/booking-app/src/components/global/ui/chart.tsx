import * as React from "react";
import * as RechartsPrimitive from "recharts";

export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode;
    icon?: React.ComponentType<{ className?: string }>;
    color?: string;
    theme?: {
      light: string;
      dark: string;
    };
  }
>;

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

interface ChartContextValue {
  config: ChartConfig;
}

const ChartContext = React.createContext<ChartContextValue | null>(null);

export function useChart(): ChartContextValue {
  const ctx = React.useContext(ChartContext);
  if (!ctx) {
    throw new Error("useChart must be used within a <ChartContainer />");
  }
  return ctx;
}

const DEFAULT_CHART_PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

export interface ChartContainerProps extends React.ComponentPropsWithoutRef<"div"> {
  config: ChartConfig;
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
}

export function ChartContainer({
  id,
  config,
  className,
  children,
  style,
  ...props
}: ChartContainerProps) {
  const uniqueId = React.useId();
  const chartId = id ?? `chart-${uniqueId.replace(/:/g, "")}`;

  const cssVars = React.useMemo(() => {
    const vars: Record<string, string> = {};
    const keys = Object.keys(config);
    keys.forEach((key, idx) => {
      const entry = config[key];
      const color =
        entry?.color ??
        entry?.theme?.light ??
        DEFAULT_CHART_PALETTE[idx % DEFAULT_CHART_PALETTE.length];
      vars[`--color-${key}`] = color;
    });
    return vars as React.CSSProperties;
  }, [config]);

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        id={chartId}
        data-slot="chart"
        style={{ ...cssVars, ...style }}
        className={joinClasses(
          "flex aspect-video w-full justify-center font-body text-(length:--text-xs) [&_.recharts-cartesian-axis-tick_text]:fill-(--bk-muted-foreground) [&_.recharts-cartesian-grid_line]:stroke-(--bk-border) [&_.recharts-curve.recharts-tooltip-cursor]:stroke-(--bk-border)",
          className,
        )}
        {...props}
      >
        <RechartsPrimitive.ResponsiveContainer width="100%" height="100%">
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

export const ChartTooltip = RechartsPrimitive.Tooltip;
export const ChartLegend = RechartsPrimitive.Legend;

export interface ChartTooltipPayloadItem {
  name?: string;
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

export interface ChartTooltipContentProps extends React.ComponentPropsWithoutRef<"div"> {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: React.ReactNode;
  hideLabel?: boolean;
  hideIndicator?: boolean;
  indicator?: "dot" | "line" | "dashed";
  valueFormatter?: (value: number | string, name: string) => React.ReactNode;
}

export function ChartTooltipContent({
  active,
  payload,
  label,
  hideLabel = false,
  hideIndicator = false,
  indicator = "dot",
  valueFormatter,
  className,
  ...props
}: ChartTooltipContentProps) {
  const { config } = useChart();

  if (!active || !payload?.length) {
    return null;
  }

  return (
    <div
      data-slot="chart-tooltip"
      className={joinClasses(
        "grid min-w-36 items-start gap-1.5 rounded-card-sm border-(length:--bk-card-border-width) border-(--bk-border) bg-popover px-3 py-2 text-popover-foreground shadow-float",
        className,
      )}
      {...props}
    >
      {!hideLabel && label !== undefined && label !== null ? (
        <div className="font-label text-(length:--text-xs) font-semibold text-foreground">
          {label}
        </div>
      ) : null}
      <div className="grid gap-1">
        {payload.map((item, idx) => {
          const key = String(item.dataKey ?? item.name ?? idx);
          const itemConfig = config[key];
          const displayLabel = itemConfig?.label ?? item.name ?? key;
          const swatchColor = item.color ?? itemConfig?.color ?? `var(--color-${key})`;
          const formattedValue =
            item.value !== undefined && valueFormatter
              ? valueFormatter(item.value, key)
              : typeof item.value === "number"
                ? item.value.toLocaleString()
                : item.value;

          return (
            <div key={key} className="flex items-center justify-between gap-4 text-(length:--text-xs)">
              <div className="flex items-center gap-1.5">
                {!hideIndicator ? (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: swatchColor }}
                    className={joinClasses(
                      "shrink-0",
                      indicator === "dot" && "size-2 rounded-full",
                      indicator === "line" && "h-2.5 w-1 rounded-full",
                      indicator === "dashed" && "h-0.5 w-2.5",
                    )}
                  />
                ) : null}
                <span className="text-(--bk-muted-foreground)">{displayLabel}</span>
              </div>
              {formattedValue !== undefined ? (
                <span className="font-number font-medium text-foreground tabular-nums">
                  {formattedValue}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface ChartLegendPayloadItem {
  value?: string;
  dataKey?: string | number;
  color?: string;
}

export interface ChartLegendContentProps extends React.ComponentPropsWithoutRef<"div"> {
  payload?: ChartLegendPayloadItem[];
}

export function ChartLegendContent({
  payload,
  className,
  ...props
}: ChartLegendContentProps) {
  const { config } = useChart();
  if (!payload?.length) return null;

  return (
    <div
      data-slot="chart-legend"
      className={joinClasses("flex flex-wrap items-center justify-center gap-4 pt-3", className)}
      {...props}
    >
      {payload.map((item, idx) => {
        const key = String(item.dataKey ?? item.value ?? idx);
        const itemConfig = config[key];
        const swatchColor = item.color ?? itemConfig?.color ?? `var(--color-${key})`;
        return (
          <div key={key} className="flex items-center gap-1.5 font-body text-(length:--text-xs)">
            <span
              aria-hidden="true"
              style={{ backgroundColor: swatchColor }}
              className="size-2.5 shrink-0 rounded-hairline"
            />
            <span className="text-(--bk-muted-foreground)">
              {itemConfig?.label ?? item.value ?? key}
            </span>
          </div>
        );
      })}
    </div>
  );
}

ChartContainer.displayName = "ChartContainer";
ChartTooltipContent.displayName = "ChartTooltipContent";
ChartLegendContent.displayName = "ChartLegendContent";
