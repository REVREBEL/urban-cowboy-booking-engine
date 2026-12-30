import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

export type ClusterGap = "none" | "xs" | "sm" | "default" | "md" | "lg";

export type ClusterAlign = "start" | "center" | "end" | "stretch" | "baseline";

export type ClusterJustify = "start" | "center" | "end" | "between" | "around";

const GAP_CLASSES: Record<ClusterGap, string> = {
  none: "gap-0",
  xs: "gap-1",
  sm: "gap-(--bk-form-label-gap)",
  default: "gap-3",
  md: "gap-(--bk-form-column-gap)",
  lg: "gap-(--bk-card-plr)",
};

const ALIGN_CLASSES: Record<ClusterAlign, string> = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
  baseline: "items-baseline",
};

const JUSTIFY_CLASSES: Record<ClusterJustify, string> = {
  start: "justify-start",
  center: "justify-center",
  end: "justify-end",
  between: "justify-between",
  around: "justify-around",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ClusterProps extends useRender.ComponentProps<"div"> {
  gap?: ClusterGap;
  align?: ClusterAlign;
  justify?: ClusterJustify;
  wrap?: boolean;
}

export function Cluster({
  gap = "default",
  align = "center",
  justify = "start",
  wrap = true,
  className,
  render,
  ...props
}: ClusterProps) {
  const clusterClasses = joinClasses(
    "flex flex-row",
    wrap ? "flex-wrap" : "flex-nowrap",
    GAP_CLASSES[gap],
    ALIGN_CLASSES[align],
    JUSTIFY_CLASSES[justify],
    className,
  );

  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      { className: clusterClasses },
      {
        "data-slot": "cluster",
        ...props,
      },
    ),
  });
}

Cluster.displayName = "Cluster";
