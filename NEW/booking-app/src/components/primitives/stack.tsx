import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

export type StackDirection = "vertical" | "horizontal" | "vertical-reverse" | "horizontal-reverse";

export type StackGap = "none" | "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type StackAlign = "start" | "center" | "end" | "stretch" | "baseline";

export type StackJustify = "start" | "center" | "end" | "between" | "around" | "evenly";

const DIRECTION_CLASSES: Record<StackDirection, string> = {
  vertical: "flex-col",
  horizontal: "flex-row",
  "vertical-reverse": "flex-col-reverse",
  "horizontal-reverse": "flex-row-reverse",
};

const GAP_CLASSES: Record<StackGap, string> = {
  none: "gap-0",
  xs: "gap-1",
  sm: "gap-(--bk-form-label-gap)",
  default: "gap-(--bk-form-row-gap)",
  md: "gap-(--bk-section-gap)",
  lg: "gap-(--bk-card-ptb)",
  xl: "gap-(--bk-section-major-gap)",
};

const ALIGN_CLASSES: Record<StackAlign, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
  baseline: "items-baseline",
};

const JUSTIFY_CLASSES: Record<StackJustify, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
  around: "justify-around",
  evenly: "justify-evenly",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface StackProps extends useRender.ComponentProps<"div"> {
  direction?: StackDirection;
  gap?: StackGap;
  align?: StackAlign;
  justify?: StackJustify;
  wrap?: boolean;
}

export function Stack({
  direction = "vertical",
  gap = "default",
  align = "stretch",
  justify = "start",
  wrap = false,
  className,
  render,
  ...props
}: StackProps) {
  const stackClasses = joinClasses(
    "flex",
    DIRECTION_CLASSES[direction],
    GAP_CLASSES[gap],
    ALIGN_CLASSES[align],
    JUSTIFY_CLASSES[justify],
    wrap && "flex-wrap",
    className,
  );

  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      { className: stackClasses },
      {
        "data-slot": "stack",
        "data-direction": direction,
        ...props,
      },
    ),
  });
}

Stack.displayName = "Stack";
