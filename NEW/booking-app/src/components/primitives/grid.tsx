import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

export type GridColumns = 1 | 2 | 3 | 4 | 5 | 6 | 12 | "auto-fit" | "auto-fill";

export type GridGap = "none" | "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type GridAlign = "start" | "center" | "end" | "stretch";

export type GridColSpan = 1 | 2 | 3 | 4 | 5 | 6 | 12 | "full";

export type GridRowSpan = 1 | 2 | 3 | 4;

const COLUMN_CLASSES: Record<Exclude<GridColumns, "auto-fit" | "auto-fill">, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
  12: "grid-cols-12",
};

const MD_COLUMN_CLASSES: Record<Exclude<GridColumns, "auto-fit" | "auto-fill">, string> = {
  1: "md:grid-cols-1",
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-4",
  5: "md:grid-cols-5",
  6: "md:grid-cols-6",
  12: "md:grid-cols-12",
};

const LG_COLUMN_CLASSES: Record<Exclude<GridColumns, "auto-fit" | "auto-fill">, string> = {
  1: "lg:grid-cols-1",
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
  6: "lg:grid-cols-6",
  12: "lg:grid-cols-12",
};

const GAP_CLASSES: Record<GridGap, string> = {
  none: "gap-0",
  xs: "gap-1",
  sm: "gap-(--bk-form-label-gap)",
  default: "gap-(--bk-form-column-gap)",
  md: "gap-(--bk-section-gap)",
  lg: "gap-(--bk-card-plr)",
  xl: "gap-(--bk-section-major-gap)",
};

const ALIGN_CLASSES: Record<GridAlign, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
};

const COL_SPAN_CLASSES: Record<GridColSpan, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-3",
  4: "col-span-4",
  5: "col-span-5",
  6: "col-span-6",
  12: "col-span-12",
  full: "col-span-full",
};

const ROW_SPAN_CLASSES: Record<GridRowSpan, string> = {
  1: "row-span-1",
  2: "row-span-2",
  3: "row-span-3",
  4: "row-span-4",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface GridProps extends useRender.ComponentProps<"div"> {
  columns?: GridColumns;
  mdColumns?: Exclude<GridColumns, "auto-fit" | "auto-fill">;
  lgColumns?: Exclude<GridColumns, "auto-fit" | "auto-fill">;
  minItemWidth?: string;
  gap?: GridGap;
  align?: GridAlign;
}

export function Grid({
  columns = 1,
  mdColumns,
  lgColumns,
  minItemWidth = "16rem",
  gap = "default",
  align = "stretch",
  style,
  className,
  render,
  ...props
}: GridProps) {
  const isAuto = columns === "auto-fit" || columns === "auto-fill";
  const autoStyle: React.CSSProperties | undefined = isAuto
    ? {
        gridTemplateColumns: `repeat(${columns}, minmax(min(100%, ${minItemWidth}), 1fr))`,
        ...style,
      }
    : style;

  const gridClasses = joinClasses(
    "grid",
    !isAuto && COLUMN_CLASSES[columns],
    mdColumns && MD_COLUMN_CLASSES[mdColumns],
    lgColumns && LG_COLUMN_CLASSES[lgColumns],
    GAP_CLASSES[gap],
    ALIGN_CLASSES[align],
    className,
  );

  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      { className: gridClasses, style: autoStyle },
      {
        ...{ "data-slot": "grid" },
        ...props,
      },
    ),
  });
}

export interface GridItemProps extends useRender.ComponentProps<"div"> {
  colSpan?: GridColSpan;
  rowSpan?: GridRowSpan;
}

export function GridItem({
  colSpan,
  rowSpan,
  className,
  render,
  ...props
}: GridItemProps) {
  const itemClasses = joinClasses(
    colSpan && COL_SPAN_CLASSES[colSpan],
    rowSpan && ROW_SPAN_CLASSES[rowSpan],
    className,
  );

  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      { className: itemClasses },
      {
        ...{ "data-slot": "grid-item" },
        ...props,
      },
    ),
  });
}

Grid.displayName = "Grid";
GridItem.displayName = "GridItem";
