import * as React from "react";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";

export type BadgeStyle =
  | "filled"
  | "outline"
  | "pill-outline"
  | "translucent"
  | "transparent";

export type BadgeSize = "xs" | "sm" | "default" | "lg";

export type BadgeColor =
  | "primary"
  | "secondary"
  | "dark"
  | "light"
  | "alpine-linen"
  | "cowboy-umber"
  | "smoke"
  | "lake-forest"
  | "copper"
  | "oxblood"
  | "oxidized-teal"
  | "bandana-red"
  | "whiskey-sour"
  | "lodge-yellow"
  | "nude-ember"
  | "paper";

export type BadgeBorderIntent = "background" | "foreground" | "faded";

const STYLE_CLASSES: Record<BadgeStyle, string> = {
  filled: "control-filled",
  outline: "control-outline",
  "pill-outline": "control-pill-outline",
  translucent: "control-translucent",
  transparent: "control-transparent",
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  xs: "pill-xs [&_svg]:size-3",
  sm: "pill-sm [&_svg]:size-3",
  default: "pill-default [&_svg]:size-3.5",
  lg: "pill-lg [&_svg]:size-4",
};

const COLOR_CLASSES: Record<BadgeColor, string> = {
  primary: "primary",
  secondary: "secondary",
  dark: "control-color-dark",
  light: "control-color-light",
  "alpine-linen": "control-color-alpine-linen",
  "cowboy-umber": "control-color-cowboy-umber",
  smoke: "control-color-smoke",
  "lake-forest": "control-color-lake-forest",
  copper: "control-color-copper",
  oxblood: "control-color-oxblood",
  "oxidized-teal": "control-color-oxidized-teal",
  "bandana-red": "control-color-bandana-red",
  "whiskey-sour": "control-color-whiskey-sour",
  "lodge-yellow": "control-color-lodge-yellow",
  "nude-ember": "control-color-nude-ember",
  paper: "control-color-paper",
};

const BORDER_INTENT_CLASSES: Record<BadgeBorderIntent, string> = {
  background: "control-border-background",
  foreground: "control-border-foreground",
  faded: "control-border-faded",
};

const BASE_CLASSES =
  "inline-flex w-fit shrink-0 items-center justify-center gap-1.5 whitespace-nowrap font-label font-medium leading-none tracking-[0.04em] select-none transition-[background-color,border-color,color,box-shadow,opacity] duration-150 [&_svg]:pointer-events-none [&_svg]:shrink-0";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface BadgeProps extends Omit<useRender.ComponentProps<"span">, "color"> {
  label?: string;
  badgeStyle?: BadgeStyle;
  variant?: BadgeStyle;
  size?: BadgeSize;
  color?: BadgeColor;
  borderIntent?: BadgeBorderIntent;
  rounded?: boolean;
  dot?: boolean;
  interactive?: boolean;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

export function Badge({
  label,
  children,
  badgeStyle,
  variant,
  size = "default",
  color = "primary",
  borderIntent,
  rounded = true,
  dot = false,
  interactive,
  leadingIcon,
  trailingIcon,
  className,
  onClick,
  render,
  ...props
}: BadgeProps) {
  const resolvedStyle = badgeStyle ?? variant ?? "filled";
  const isInteractive = interactive ?? Boolean(onClick || render);

  const badgeClasses = joinClasses(
    BASE_CLASSES,
    STYLE_CLASSES[resolvedStyle],
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
    borderIntent && BORDER_INTENT_CLASSES[borderIntent],
    rounded && "pill-rounded",
    !isInteractive && "control-not-clickable",
    isInteractive && "cursor-pointer",
    className,
  );

  const defaultProps: useRender.ElementProps<"span"> = {
    className: badgeClasses,
    onClick,
    children: (
      <>
        {dot ? (
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
        ) : null}
        {leadingIcon}
        {children ?? label}
        {trailingIcon}
      </>
    ),
  };

  return useRender({
    defaultTagName: "span",
    render,
    props: mergeProps<"span">(defaultProps, {
      ...{ "data-slot": "badge" },
      ...{ "data-variant": resolvedStyle },
      ...{ "data-size": size },
      ...{ "data-color": color },
      ...{ "data-clickable": isInteractive ? undefined : "false" },
      ...props,
    }),
  });
}

Badge.displayName = "Badge";
