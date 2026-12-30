import * as React from "react";
import type { DateRange } from "react-day-picker";
import { IconCalendar, IconX } from "@tabler/icons-react";
import { Label, Popover, PopoverContent, PopoverTrigger } from "@components/primitives";
import { Calendar, type CalendarProps } from "./calendar";

export type DatePickerSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

const TRIGGER_SIZE_CLASSES: Record<DatePickerSize, string> = {
  xs: "min-h-[calc(var(--_space-unit)*8)] rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-[calc(var(--_space-unit)*9)] rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default:
    "min-h-(--bk-control-height) rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-[calc(var(--_space-unit)*10.5)] rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-[calc(var(--_space-unit)*11.5)] rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-[calc(var(--_space-unit)*13)] rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

function defaultFormatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface DatePickerProps {
  id?: string;
  value?: Date;
  defaultValue?: Date;
  onValueChange?: (date: Date | undefined) => void;
  placeholder?: string;
  formatDate?: (date: Date) => string;
  size?: DatePickerSize;
  rounded?: boolean;
  clearable?: boolean;
  disabled?: boolean;
  required?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  calendarProps?: Omit<CalendarProps, "mode" | "selected" | "onSelect">;
  className?: string;
  containerClassName?: string;
}

export function DatePicker({
  id,
  value: valueProp,
  defaultValue,
  onValueChange,
  placeholder = "Pick a date",
  formatDate = defaultFormatDate,
  size = "default",
  rounded = false,
  clearable = true,
  disabled = false,
  required = false,
  label,
  description,
  error,
  calendarProps,
  className,
  containerClassName,
}: DatePickerProps) {
  const generatedId = React.useId();
  const pickerId = id ?? generatedId;
  const descriptionId = description ? `${pickerId}-description` : undefined;
  const errorId = error ? `${pickerId}-error` : undefined;
  const isInvalid = Boolean(error);
  const describedBy = joinClasses(descriptionId, errorId) || undefined;

  const [open, setOpen] = React.useState(false);
  const [internalDate, setInternalDate] = React.useState<Date | undefined>(defaultValue);

  const selectedDate = valueProp !== undefined ? valueProp : internalDate;

  const updateDate = (next: Date | undefined) => {
    if (valueProp === undefined) {
      setInternalDate(next);
    }
    onValueChange?.(next);
    if (next) {
      setOpen(false);
    }
  };

  const trigger = (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative flex w-full items-center">
        <PopoverTrigger
          id={pickerId}
          disabled={disabled}
          aria-invalid={isInvalid || undefined}
          aria-describedby={describedBy}
          data-slot="date-picker-trigger"
          data-size={size}
          className={joinClasses(
            "flex w-full cursor-pointer items-center justify-between gap-2 border-(length:--bk-input-border-width) border-input bg-background px-(--bk-input-plr) py-(--bk-input-ptb) text-left font-body leading-normal text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-destructive",
            TRIGGER_SIZE_CLASSES[size],
            rounded && "input-rounded",
            clearable && selectedDate && "pr-9",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <IconCalendar aria-hidden="true" className="size-4 shrink-0 text-(--bk-muted-foreground)" />
            <span
              className={joinClasses(
                "truncate",
                selectedDate ? "font-number tabular-nums" : "text-(--bk-muted-foreground)",
              )}
            >
              {selectedDate ? formatDate(selectedDate) : placeholder}
            </span>
          </span>
        </PopoverTrigger>
        {clearable && selectedDate && !disabled ? (
          <button
            type="button"
            aria-label="Clear date"
            onClick={(e) => {
              e.stopPropagation();
              updateDate(undefined);
            }}
            className="absolute right-2.5 inline-flex size-5 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) hover:bg-muted hover:text-foreground"
          >
            <IconX aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}
      </div>
      <PopoverContent align="start" className="w-auto border-0 bg-transparent p-0 shadow-none">
        <Calendar
          mode="single"
          selected={selectedDate}
          onSelect={updateDate}
          {...calendarProps}
        />
      </PopoverContent>
    </Popover>
  );

  if (!label && !description && !error && !containerClassName) {
    return trigger;
  }

  return (
    <div
      data-slot="date-picker-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {label ? (
        <Label htmlFor={pickerId} required={required} disabled={disabled} error={isInvalid}>
          {label}
        </Label>
      ) : null}
      {trigger}
      {description ? (
        <p id={descriptionId} data-slot="description" className="font-body text-xs text-(--bk-muted-foreground)">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" data-slot="error" className="font-body text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface DateRangePickerProps {
  id?: string;
  value?: DateRange;
  defaultValue?: DateRange;
  onValueChange?: (range: DateRange | undefined) => void;
  placeholder?: string;
  formatDate?: (date: Date) => string;
  size?: DatePickerSize;
  rounded?: boolean;
  clearable?: boolean;
  disabled?: boolean;
  required?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  numberOfMonths?: number;
  calendarProps?: Omit<CalendarProps, "mode" | "selected" | "onSelect" | "numberOfMonths">;
  className?: string;
  containerClassName?: string;
}

export function DateRangePicker({
  id,
  value: valueProp,
  defaultValue,
  onValueChange,
  placeholder = "Pick a date range",
  formatDate = defaultFormatDate,
  size = "default",
  rounded = false,
  clearable = true,
  disabled = false,
  required = false,
  label,
  description,
  error,
  numberOfMonths = 2,
  calendarProps,
  className,
  containerClassName,
}: DateRangePickerProps) {
  const generatedId = React.useId();
  const pickerId = id ?? generatedId;
  const descriptionId = description ? `${pickerId}-description` : undefined;
  const errorId = error ? `${pickerId}-error` : undefined;
  const isInvalid = Boolean(error);
  const describedBy = joinClasses(descriptionId, errorId) || undefined;

  const [open, setOpen] = React.useState(false);
  const [internalRange, setInternalRange] = React.useState<DateRange | undefined>(defaultValue);

  const selectedRange = valueProp !== undefined ? valueProp : internalRange;

  const updateRange = (next: DateRange | undefined) => {
    if (valueProp === undefined) {
      setInternalRange(next);
    }
    onValueChange?.(next);
  };

  const displayValue = selectedRange?.from
    ? selectedRange.to
      ? `${formatDate(selectedRange.from)} – ${formatDate(selectedRange.to)}`
      : formatDate(selectedRange.from)
    : placeholder;

  const trigger = (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative flex w-full items-center">
        <PopoverTrigger
          id={pickerId}
          disabled={disabled}
          aria-invalid={isInvalid || undefined}
          aria-describedby={describedBy}
          data-slot="date-range-picker-trigger"
          data-size={size}
          className={joinClasses(
            "flex w-full cursor-pointer items-center justify-between gap-2 border-(length:--bk-input-border-width) border-input bg-background px-(--bk-input-plr) py-(--bk-input-ptb) text-left font-body leading-normal text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-destructive",
            TRIGGER_SIZE_CLASSES[size],
            rounded && "input-rounded",
            clearable && selectedRange?.from && "pr-9",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <IconCalendar aria-hidden="true" className="size-4 shrink-0 text-(--bk-muted-foreground)" />
            <span
              className={joinClasses(
                "truncate",
                selectedRange?.from ? "font-number tabular-nums" : "text-(--bk-muted-foreground)",
              )}
            >
              {displayValue}
            </span>
          </span>
        </PopoverTrigger>
        {clearable && selectedRange?.from && !disabled ? (
          <button
            type="button"
            aria-label="Clear date range"
            onClick={(e) => {
              e.stopPropagation();
              updateRange(undefined);
            }}
            className="absolute right-2.5 inline-flex size-5 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) hover:bg-muted hover:text-foreground"
          >
            <IconX aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}
      </div>
      <PopoverContent align="start" className="w-auto border-0 bg-transparent p-0 shadow-none">
        <Calendar
          mode="range"
          numberOfMonths={numberOfMonths}
          selected={selectedRange}
          onSelect={updateRange}
          {...calendarProps}
        />
      </PopoverContent>
    </Popover>
  );

  if (!label && !description && !error && !containerClassName) {
    return trigger;
  }

  return (
    <div
      data-slot="date-range-picker-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {label ? (
        <Label htmlFor={pickerId} required={required} disabled={disabled} error={isInvalid}>
          {label}
        </Label>
      ) : null}
      {trigger}
      {description ? (
        <p id={descriptionId} data-slot="description" className="font-body text-xs text-(--bk-muted-foreground)">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" data-slot="error" className="font-body text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

DatePicker.displayName = "DatePicker";
DateRangePicker.displayName = "DateRangePicker";
