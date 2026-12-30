import * as React from "react";
import { DayPicker, getDefaultClassNames, type ChevronProps } from "react-day-picker";
import { IconChevronDown, IconChevronLeft, IconChevronRight } from "@tabler/icons-react";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export type CalendarProps = React.ComponentProps<typeof DayPicker>;

function CalendarChevron({ orientation, className }: ChevronProps) {
  if (orientation === "left") {
    return <IconChevronLeft aria-hidden="true" className={joinClasses("size-4", className)} />;
  }
  if (orientation === "right") {
    return <IconChevronRight aria-hidden="true" className={joinClasses("size-4", className)} />;
  }
  return <IconChevronDown aria-hidden="true" className={joinClasses("size-4", className)} />;
}

export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  captionLayout = "label",
  components,
  ...props
}: CalendarProps) {
  const defaults = getDefaultClassNames();

  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      captionLayout={captionLayout}
      data-slot="calendar"
      className={joinClasses(
        "rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-3 text-card-foreground shadow-2xs select-none",
        className,
      )}
      classNames={{
        root: joinClasses(defaults.root, "w-fit"),
        months: joinClasses(defaults.months, "relative flex flex-col gap-4 sm:flex-row"),
        month: joinClasses(defaults.month, "flex w-full flex-col gap-3"),
        month_caption: joinClasses(
          defaults.month_caption,
          "relative flex h-8 w-full items-center justify-center px-8",
        ),
        caption_label: joinClasses(
          defaults.caption_label,
          "inline-flex items-center gap-1 font-label text-(length:--bk-input-font-size-sm) font-semibold text-foreground",
        ),
        dropdowns: joinClasses(defaults.dropdowns, "flex items-center gap-1.5"),
        dropdown_root: joinClasses(
          defaults.dropdown_root,
          "relative rounded-field border-(length:--bk-input-border-width) border-input bg-background px-2 py-0.5 text-(length:--text-xs)",
        ),
        dropdown: joinClasses(defaults.dropdown, "bg-transparent font-label outline-none"),
        nav: joinClasses(
          defaults.nav,
          "absolute inset-x-0 top-0 flex h-8 items-center justify-between",
        ),
        button_previous: joinClasses(
          defaults.button_previous,
          "inline-flex size-7 cursor-pointer items-center justify-center rounded-button-sm border-(length:--bk-input-border-width) border-input bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-45",
        ),
        button_next: joinClasses(
          defaults.button_next,
          "inline-flex size-7 cursor-pointer items-center justify-center rounded-button-sm border-(length:--bk-input-border-width) border-input bg-background text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-45",
        ),
        month_grid: joinClasses(defaults.month_grid, "w-full border-collapse"),
        weekdays: joinClasses(defaults.weekdays, "flex"),
        weekday: joinClasses(
          defaults.weekday,
          "w-9 font-eyebrow text-(length:--text-xs) font-medium uppercase text-(--bk-muted-foreground)",
        ),
        weeks: joinClasses(defaults.weeks, "mt-1 flex flex-col gap-1"),
        week: joinClasses(defaults.week, "flex w-full"),
        day: joinClasses(
          defaults.day,
          "group/day relative size-9 p-0 text-center font-number text-(length:--text-sm)",
        ),
        day_button: joinClasses(
          defaults.day_button,
          "inline-flex size-9 cursor-pointer items-center justify-center rounded-button-sm font-number text-(length:--text-sm) transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 group-data-[selected=true]/day:bg-primary group-data-[selected=true]/day:font-semibold group-data-[selected=true]/day:text-primary-foreground",
        ),
        selected:
          "bg-primary text-primary-foreground rounded-button-sm hover:bg-primary/90",
        today: "border-(length:--bk-input-border-width) border-accent text-accent font-semibold rounded-button-sm",
        outside: "text-(--bk-muted-foreground) opacity-50",
        disabled: "text-(--bk-muted-foreground) opacity-40 pointer-events-none",
        hidden: "invisible",
        range_start: "bg-primary text-primary-foreground rounded-l-button-sm rounded-r-none",
        range_middle: "bg-muted text-foreground rounded-none",
        range_end: "bg-primary text-primary-foreground rounded-r-button-sm rounded-l-none",
        ...classNames,
      }}
      components={{
        Chevron: CalendarChevron,
        ...components,
      }}
      {...props}
    />
  );
}

Calendar.displayName = "Calendar";
