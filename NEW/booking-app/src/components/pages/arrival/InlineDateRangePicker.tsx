import React, { useEffect, useMemo, useState } from "react";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { Button, IconButton } from "@primitives";
import { stayDeparture } from "@lib/booking/dateWheel";
import { cn } from "@lib/utils";
import type { DailyRate, RestrictionType } from "@/types/calendar-restrictions";

export type { DailyRate };

export interface InlineDateRangePickerProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  /** Rate-first cells on mobile; desktop keeps the standard date hierarchy. */
  variant?: "standard" | "rate-first";
  /** Choose an arrival while preserving a confirmed stay duration. */
  stayNights?: number;
  checkIn: string;
  checkOut: string;
  onChange: (checkIn: string, checkOut: string) => void;
  minDate?: string;
  maxDate?: string;
  dailyRates?: Record<string, DailyRate>;
  formatRate?: (rate: DailyRate) => string;
  onVisibleRangeChange?: (startDate: string, endDate: string) => void;
}

const RESTRICTION_LABELS: Record<RestrictionType, string> = {
  ClosedToArrival: "Check-in restrictions",
  ClosedToDeparture: "Check-out restrictions",
  ClosedToStay: "Stay restrictions",
};

/** Category/rate-specific hints; always use Search for an authoritative answer. */
function restrictionNote(rate: DailyRate | undefined): string {
  if (!rate?.restrictions?.length) return "";
  const kinds = [...new Set(rate.restrictions.map((item) => RESTRICTION_LABELS[item.type]))];
  return `${kinds.join(", ")} may affect some room types or rates; Search checks your exact stay.`;
}

const pad = (value: number) => String(value).padStart(2, "0");
const toIso = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

const fromIso = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  return { year, month: month - 1, day };
};

const monthNameFmt = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const rateNumFmtCache = new Map<string, Intl.NumberFormat>();

function defaultFormatRate(rate: DailyRate): string {
  const currency = rate.currency || "USD";
  let fmt = rateNumFmtCache.get(currency);
  if (!fmt) {
    fmt = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    });
    rateNumFmtCache.set(currency, fmt);
  }
  return fmt.format(rate.amount);
}

interface MonthCell {
  date: string;
  time: number;
  dayNum: number;
}

const monthCellsCache = new Map<string, Array<MonthCell | null>>();
function monthCells(year: number, month: number): Array<MonthCell | null> {
  const key = `${year}-${month}`;
  let cached = monthCellsCache.get(key);
  if (!cached) {
    const mondayIndex = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    const dayCount = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    // Reserve six weeks for every month so navigating months never shifts layout height.
    cached = Array<MonthCell | null>(mondayIndex).fill(null);
    for (let day = 1; day <= dayCount; day++) {
      cached.push({ date: toIso(year, month, day), time: Date.UTC(year, month, day), dayNum: day });
    }
    cached.push(...Array<MonthCell | null>(42 - cached.length).fill(null));
    monthCellsCache.set(key, cached);
  }
  return cached;
}

const shiftMonth = (year: number, month: number, amount: number) => {
  const next = new Date(Date.UTC(year, month + amount, 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
};

const monthName = (year: number, month: number) =>
  monthNameFmt.format(new Date(Date.UTC(year, month, 1)));

const monthDayFmt = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});
const fullDateFmt = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatSelectedRange(checkIn: string, checkOut: string): string {
  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const sameMonth = sameYear && start.getUTCMonth() === end.getUTCMonth();

  if (sameMonth) return `${monthDayFmt.format(start)}–${end.getUTCDate()}, ${end.getUTCFullYear()}`;
  if (sameYear) return `${monthDayFmt.format(start)} – ${fullDateFmt.format(end)}`;
  return `${fullDateFmt.format(start)} – ${fullDateFmt.format(end)}`;
}

export const InlineDateRangePicker = React.forwardRef<HTMLDivElement, InlineDateRangePickerProps>(
  (
    {
      variant = "standard",
      stayNights,
      className,
      children,
      checkIn,
      checkOut,
      onChange,
      minDate = new Date().toISOString().slice(0, 10),
      maxDate,
      dailyRates,
      formatRate = defaultFormatRate,
      onVisibleRangeChange,
      ...rest
    },
    ref,
  ) => {
    const initial = fromIso(checkIn || minDate);
    const [view, setView] = useState({ year: initial.year, month: initial.month });
    const [hoveredDate, setHoveredDate] = useState<string | null>(null);
    const months = [view, shiftMonth(view.year, view.month, 1)];

    const hasVisibleServiceRestrictions = useMemo(() => {
      if (!dailyRates) return false;
      const prefix1 = `${view.year}-${pad(view.month + 1)}-`;
      const m2 = shiftMonth(view.year, view.month, 1);
      const prefix2 = `${m2.year}-${pad(m2.month + 1)}-`;

      for (const date in dailyRates) {
        if (
          (date.startsWith(prefix1) || date.startsWith(prefix2)) &&
          dailyRates[date]?.restrictions?.length
        ) {
          return true;
        }
      }
      return false;
    }, [dailyRates, view.year, view.month]);

    const selectedRangeHeader = useMemo(() => {
      if (!checkIn || !checkOut) return "Select your dates";
      return formatSelectedRange(checkIn, checkOut);
    }, [checkIn, checkOut]);

    useEffect(() => {
      if (!onVisibleRangeChange) return;
      const startDate = toIso(view.year, view.month, 1);
      const afterSecondMonth = shiftMonth(view.year, view.month, 2);
      onVisibleRangeChange(startDate, toIso(afterSecondMonth.year, afterSecondMonth.month, 1));
    }, [view.year, view.month, onVisibleRangeChange]);

    const selectedRate = checkIn ? dailyRates?.[checkIn] : undefined;
    const selectedMinimumNights = selectedRate?.minNights;
    const previewEnd = !checkOut && hoveredDate && hoveredDate > checkIn ? hoveredDate : checkOut;

    const selectDate = (date: string) => {
      if (date < minDate || (maxDate && date > maxDate)) return;
      if (stayNights && stayNights > 0) {
        const departure = stayDeparture(date, stayNights);
        if (maxDate && departure > maxDate) return;
        onChange(date, departure);
      } else if (!checkIn || checkOut || date <= checkIn) {
        onChange(date, "");
      } else {
        onChange(checkIn, date);
      }
      setHoveredDate(null);
    };

    const nextMonth = shiftMonth(view.year, view.month, 1);

    return (
      <div
        ref={ref}
        {...rest}
        className={cn(
          "rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-4 text-card-foreground sm:p-5",
          variant === "rate-first" && "max-md:p-2",
          className,
        )}
      >
        <div className="mb-4 flex items-center justify-between">
          <IconButton
            type="button"
            variant="transparent"
            color="dark"
            size="xs"
            aria-label="Previous month"
            disabled={toIso(view.year, view.month, 1) <= `${minDate.slice(0, 7)}-01`}
            icon={<IconChevronLeft className="size-4" />}
            onClick={() => setView(shiftMonth(view.year, view.month, -1))}
          />
          <p className="min-w-0 flex-1 truncate px-2 text-center font-label text-sm uppercase tracking-widest text-(--calendar-date-foreground)">
            {selectedRangeHeader}
          </p>
          <IconButton
            type="button"
            variant="transparent"
            color="dark"
            size="xs"
            aria-label="Next month"
            disabled={Boolean(maxDate && toIso(nextMonth.year, nextMonth.month, 1) > maxDate)}
            icon={<IconChevronRight className="size-4" />}
            onClick={() => setView(nextMonth)}
          />
        </div>

        <div className="grid gap-7 md:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)]">
          {months.map((calendarMonth, monthIndex) => {
            const monthPrefix = toIso(calendarMonth.year, calendarMonth.month, 1).slice(0, 7);
            const showMonthName =
              variant !== "rate-first" || !checkIn || checkIn.slice(0, 7) !== monthPrefix;

            return (
              <React.Fragment key={`${calendarMonth.year}-${calendarMonth.month}`}>
                {monthIndex === 1 && (
                  <div
                    className="hidden self-stretch bg-linear-to-b from-transparent via-(--bk-border) to-transparent md:block"
                    aria-hidden="true"
                  />
                )}
                <div className={monthIndex === 1 ? "hidden md:block" : ""}>
                  {showMonthName && (
                    <p className="mb-3 text-center font-body text-sm text-(--calendar-date-foreground)">
                      {monthName(calendarMonth.year, calendarMonth.month)}
                    </p>
                  )}
                  <div
                    role="grid"
                    aria-label={monthName(calendarMonth.year, calendarMonth.month)}
                    className="grid grid-cols-7 text-center"
                  >
                    {["M", "T", "W", "T", "F", "S", "S"].map((weekday, index) => (
                      <span
                        key={`${weekday}-${index}`}
                        role="columnheader"
                        className="pb-2 font-number text-xxs font-bold uppercase text-(--calendar-date-muted-foreground)"
                      >
                        {weekday}
                      </span>
                    ))}
                    {(() => {
                      const checkInTime = checkIn ? Date.parse(`${checkIn}T00:00:00Z`) : 0;
                      return monthCells(calendarMonth.year, calendarMonth.month).map(
                        (cell, index) => {
                          if (!cell) {
                            return (
                              <span
                                key={`blank-${index}`}
                                role="gridcell"
                                className={cn("h-14", variant === "rate-first" && "max-md:h-16")}
                              />
                            );
                          }
                          const { date, time, dayNum } = cell;
                          const rate = dailyRates?.[date];
                          const unavailable = rate?.available === false && !rate.minNights;
                          const serviceNote = restrictionNote(rate);
                          const choosingCheckout = Boolean(checkIn && !checkOut && date > checkIn);
                          const candidateNights =
                            choosingCheckout && checkIn
                              ? Math.max(0, Math.round((time - checkInTime) / 86_400_000))
                              : 0;
                          const minimumStayAdvisory = Boolean(
                            choosingCheckout &&
                              selectedMinimumNights &&
                              candidateNights < selectedMinimumNights,
                          );
                          const stayThroughAdvisory = Boolean(
                            choosingCheckout &&
                              selectedRate?.invalidStayLengths?.includes(candidateNights),
                          );
                          const restrictionAdvisory = minimumStayAdvisory || stayThroughAdvisory;
                          const disabled =
                            date < minDate ||
                            Boolean(
                              maxDate &&
                                (date > maxDate ||
                                  (stayNights && stayDeparture(date, stayNights) > maxDate)),
                            );
                          const start = date === checkIn;
                          const end = Boolean(
                            previewEnd && date === previewEnd && date !== checkIn,
                          );
                          const inRange = Boolean(
                            checkIn && previewEnd && date > checkIn && date < previewEnd,
                          );
                          const ariaLabel = `${date}${
                            restrictionAdvisory
                              ? ", cached calendar restriction may affect this stay; Search will verify live availability"
                              : rate
                                ? `, ${
                                    unavailable
                                      ? "availability not confirmed"
                                      : rate.minNights
                                        ? `minimum ${rate.minNights} nights`
                                        : formatRate(rate)
                                  }`
                                : ""
                          }${serviceNote ? `, ${serviceNote}` : ""}`;

                          return (
                            <div
                              key={date}
                              role="gridcell"
                              aria-selected={start || end || inRange}
                              className={cn(
                                "relative h-14",
                                inRange && "bg-(--calendar-date-range-bg)",
                                variant === "rate-first" &&
                                  "max-md:h-16 max-md:border max-md:border-(--bk-border)/40",
                                variant === "rate-first" &&
                                  !(start || end) &&
                                  "max-md:hover:bg-(--calendar-date-hover-cell-bg)",
                                variant === "rate-first" &&
                                  (start || end) &&
                                  "max-md:bg-(--calendar-date-selected-bg)",
                              )}
                              onMouseEnter={() => !disabled && setHoveredDate(date)}
                              onMouseLeave={() => setHoveredDate(null)}
                            >
                              <Button
                                type="button"
                                variant="transparent"
                                color="dark"
                                size="xs"
                                disabled={disabled}
                                aria-label={ariaLabel}
                                aria-pressed={start || end}
                                onClick={() => selectDate(date)}
                                className={cn(
                                  "group absolute inset-0 h-full! w-full! min-h-0! rounded-none! border-0! bg-transparent! p-0! font-number font-normal normal-case! tracking-normal! tabular-nums focus-visible:outline-none!",
                                )}
                              >
                                <span
                                  className={cn(
                                    "flex h-full w-full flex-col items-center justify-center",
                                    variant === "rate-first" && "max-md:justify-end max-md:pb-3",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "relative grid h-8 w-8 place-items-center rounded-full text-sm transition group-focus-visible:ring-2 group-focus-visible:ring-(--calendar-date-focus-ring) group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-(--calendar-date-ring-offset-bg)",
                                      variant === "rate-first" &&
                                        "max-md:absolute max-md:right-1 max-md:top-1 max-md:h-4 max-md:w-4 max-md:text-xs",
                                      disabled
                                        ? "text-(--calendar-date-disabled-foreground) line-through"
                                        : start || end
                                          ? cn(
                                              "bg-(--calendar-date-selected-bg) text-(--calendar-date-selected-foreground)",
                                              start &&
                                                rate?.minNights &&
                                                "ring-2 ring-(--calendar-date-selected-bg) ring-offset-2 ring-offset-(--calendar-date-ring-offset-bg)",
                                            )
                                          : unavailable
                                            ? "text-(--calendar-date-disabled-foreground) line-through"
                                            : restrictionAdvisory
                                              ? "text-(--calendar-date-restricted-foreground) ring-1 ring-(--calendar-date-restricted-ring)"
                                              : cn(
                                                  "text-(--calendar-date-foreground)",
                                                  variant !== "rate-first" &&
                                                    "group-hover:bg-(--calendar-date-hover-bg) group-hover:text-(--calendar-date-hover-foreground)",
                                                ),
                                    )}
                                  >
                                    {dayNum}
                                    {serviceNote && !disabled && variant !== "rate-first" && (
                                      <span
                                        aria-hidden="true"
                                        className="absolute -right-1 top-0 size-2 rounded-full bg-(--calendar-date-restricted-foreground) ring-1 ring-(--calendar-date-ring-offset-bg)"
                                      />
                                    )}
                                  </span>
                                  {serviceNote && !disabled && variant === "rate-first" && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute left-1 top-1 size-2 rounded-full bg-(--calendar-date-restricted-foreground) ring-1 ring-(--calendar-date-ring-offset-bg)"
                                    />
                                  )}
                                  {rate && (
                                    <span
                                      className={cn(
                                        "mt-1 font-number text-xxs font-bold leading-none",
                                        variant === "rate-first" && "max-md:text-sm max-md:font-normal",
                                        variant === "rate-first" &&
                                          (start || end) &&
                                          "max-md:text-(--calendar-date-selected-foreground)",
                                        unavailable
                                          ? "text-(--calendar-date-rate-unavailable-foreground)"
                                          : "text-(--calendar-date-rate-foreground)",
                                      )}
                                    >
                                      {unavailable ? (
                                        serviceNote ? (
                                          "Check"
                                        ) : (
                                          "Sold"
                                        )
                                      ) : (
                                        <>
                                          <span
                                            className={
                                              variant === "rate-first" ? "hidden md:inline" : ""
                                            }
                                          >
                                            {rate.minNights
                                              ? `Min ${rate.minNights}nt`
                                              : formatRate(rate)}
                                          </span>
                                          {variant === "rate-first" && (
                                            <span className="md:hidden">
                                              {rate.amount > 0
                                                ? formatRate(rate)
                                                : rate.minNights
                                                  ? `Min ${rate.minNights}`
                                                  : "—"}
                                            </span>
                                          )}
                                        </>
                                      )}
                                    </span>
                                  )}
                                  {(rate?.minNights || serviceNote) && (
                                    <span role="tooltip" className="sr-only">
                                      {rate?.minNights ? `Min. of ${rate.minNights} nights. ` : ""}
                                      {serviceNote}
                                    </span>
                                  )}
                                </span>
                              </Button>
                            </div>
                          );
                        },
                      );
                    })()}
                  </div>
                </div>
              </React.Fragment>
            );
          })}
        </div>
        {children}
        {hasVisibleServiceRestrictions && (
          <p className="mt-3 flex items-start gap-2 font-body text-xs leading-relaxed text-(--calendar-date-foreground)">
            <span
              aria-hidden="true"
              className="mt-1.5 inline-block size-2 shrink-0 rounded-full bg-(--calendar-date-restricted-foreground)"
            />
            Restrictions may apply on selected dates.
          </p>
        )}
      </div>
    );
  },
);

InlineDateRangePicker.displayName = "InlineDateRangePicker";
