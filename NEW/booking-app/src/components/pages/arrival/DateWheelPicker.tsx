import { forwardRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { Button } from "@primitives";
import { dateParts, pickerYears, wheelDate } from "@lib/booking/dateWheel";
import { cn } from "@lib/utils";
import { WheelColumn } from "./WheelColumn";

export interface DateWheelPickerProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: string;
  minDate: string;
  onChange: (date: string) => void;
  /** Latest year offered by this selector, not an availability guarantee. */
  maxYear?: number;
  /** Last selectable date supplied by the hotel availability policy. */
  maxDate?: string;
  size?: "small" | "standard";
  children?: ReactNode;
}

/** Month/day wheels and three year buttons for custom mobile date entry; confirmation commits the draft date. */
export const DateWheelPicker = forwardRef<HTMLDivElement, DateWheelPickerProps>(
  function DateWheelPicker(
    { value, minDate, onChange, maxYear, maxDate, size = "standard", children, className, ...props },
    ref,
  ) {
    const [draft, setDraft] = useState(() => {
      const initial = dateParts(value && value >= minDate ? value : minDate);
      return wheelDate(initial.year, initial.month, initial.day, minDate, maxDate);
    });
    const { year, month, day } = dateParts(draft);
    const firstYear = dateParts(minDate).year;

    const months = Array.from({ length: 12 }, (_, index) => ({
      value: index + 1,
      label: new Date(Date.UTC(2026, index, 1)).toLocaleDateString("en-US", {
        month: "long",
        timeZone: "UTC",
      }),
    }));
    const days = Array.from(
      { length: new Date(Date.UTC(year, month, 0)).getUTCDate() },
      (_, index) => ({ value: index + 1, label: String(index + 1) }),
    );
    const years = pickerYears(firstYear);

    return (
      <div
        ref={ref}
        className={cn("min-w-0 space-y-4", size === "small" ? "p-3" : "p-4", className)}
        {...props}
      >
        <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <WheelColumn
            label="Month"
            options={months}
            value={month}
            onChange={(next) => setDraft(wheelDate(year, next, day, minDate, maxDate))}
          />
          <WheelColumn
            label="Day"
            options={days}
            value={day}
            onChange={(next) => setDraft(wheelDate(year, month, next, minDate, maxDate))}
          />
          <div className="min-w-0">
            <p className="mb-2 text-center font-label text-xs uppercase">Year</p>
            <div className="flex h-60 flex-col justify-center gap-2" role="group" aria-label="Year">
              {years.map((next) => (
                <Button
                  key={next}
                  type="button"
                  size="sm"
                  variant={next === year ? "filled" : "transparent"}
                  color={next === year ? "alpine-linen" : "dark"}
                  aria-pressed={next === year}
                  disabled={
                    (maxYear !== undefined && next > maxYear) ||
                    (maxDate !== undefined && next > dateParts(maxDate).year)
                  }
                  className="normal-case!"
                  onClick={() => setDraft(wheelDate(next, month, day, minDate, maxDate))}
                >
                  {next}
                </Button>
              ))}
            </div>
          </div>
        </div>
        <p className="text-center font-number text-sm tabular-nums" aria-live="polite">
          {new Date(`${draft}T12:00:00Z`).toLocaleDateString("en-US", {
            dateStyle: "long",
            timeZone: "UTC",
          })}
        </p>
        <Button
          type="button"
          variant="filled"
          color="dark"
          size="sm"
          fullWidth
          onClick={() => onChange(draft)}
        >
          {children ?? "Select Dates"}
        </Button>
      </div>
    );
  },
);
