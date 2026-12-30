import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

export type BoxPadding = "none" | "xs" | "sm" | "default" | "md" | "lg";

export type BoxRadius =
  | "none"
  | "xs"
  | "sm"
  | "default"
  | "md"
  | "lg"
  | "xl"
  | "panel"
  | "full";

export type BoxSurface = "transparent" | "background" | "card" | "muted" | "popover";

export type BoxShadow =
  | "none"
  | "2xs"
  | "xs"
  | "sm"
  | "default"
  | "md"
  | "lg"
  | "card"
  | "float";

const PADDING_CLASSES: Record<BoxPadding, string> = {
  none: "",
  xs: "p-(--bk-form-label-gap)",
  sm: "px-(--bk-card-plr-compact) py-(--bk-card-ptb-compact)",
  default: "p-(--bk-section-gap)",
  md: "px-(--bk-card-plr) py-(--bk-card-ptb)",
  lg: "p-(--bk-section-major-gap)",
};

const RADIUS_CLASSES: Record<BoxRadius, string> = {
  none: "rounded-none",
  xs: "rounded-card-xs",
  sm: "rounded-card-sm",
  default: "rounded-card",
  md: "rounded-card-md",
  lg: "rounded-card-lg",
  xl: "rounded-card-xl",
  panel: "rounded-panel",
  full: "rounded-full",
};

const SURFACE_CLASSES: Record<BoxSurface, string> = {
  transparent: "bg-transparent",
  background: "bg-background text-foreground",
  card: "bg-card text-card-foreground",
  muted: "bg-muted text-foreground",
  popover: "bg-popover text-popover-foreground",
};

const SHADOW_CLASSES: Record<BoxShadow, string> = {
  none: "shadow-none",
  "2xs": "shadow-2xs",
  xs: "shadow-xs",
  sm: "shadow-sm",
  default: "shadow",
  md: "shadow-md",
  lg: "shadow-lg",
  card: "shadow-card",
  float: "shadow-float",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface BoxProps extends useRender.ComponentProps<"div"> {
  padding?: BoxPadding;
  radius?: BoxRadius;
  surface?: BoxSurface;
  border?: boolean;
  shadow?: BoxShadow;
}

export function Box({
  padding = "none",
  radius = "none",
  surface = "transparent",
  border = false,
  shadow = "none",
  className,
  render,
  ...props
}: BoxProps) {
  const boxClasses = joinClasses(
    PADDING_CLASSES[padding],
    RADIUS_CLASSES[radius],
    SURFACE_CLASSES[surface],
    border && "border-(length:--bk-card-border-width) border-(--bk-border)",
    SHADOW_CLASSES[shadow],
    className,
  );

  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      { className: boxClasses },
      {
        "data-slot": "box",
        ...props,
      },
    ),
  });
}

Box.displayName = "Box";
