import * as React from "react";
import { Toggle as BaseToggle } from "@base-ui/react/toggle";

export type ToggleStyle = "outline" | "pill-outline" | "translucent" | "transparent" | "filled";

export type ToggleSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type ToggleColor = "primary" | "secondary";

export type ToggleBorderIntent = "background" | "foreground" | "faded";

const STYLE_CLASSES: Record<ToggleStyle, string> = {
  outline:
    "control-outline data-[pressed]:bg-(--_ctrl-bg) data-[pressed]:text-(--_ctrl-fg) data-[pressed]:border-(--_ctrl-bg) data-[pressed]:hover:bg-[color-mix(in_oklch,var(--_ctrl-bg)_85%,var(--_ctrl-border))]",
  "pill-outline":
    "control-pill-outline data-[pressed]:bg-(--_ctrl-bg) data-[pressed]:text-(--_ctrl-fg) data-[pressed]:border-(--_ctrl-bg) data-[pressed]:hover:bg-[color-mix(in_oklch,var(--_ctrl-bg)_85%,var(--_ctrl-border))]",
  translucent:
    "control-translucent data-[pressed]:bg-(--_ctrl-bg) data-[pressed]:text-(--_ctrl-fg) data-[pressed]:border-(--_ctrl-bg) data-[pressed]:hover:bg-[color-mix(in_oklch,var(--_ctrl-bg)_85%,var(--_ctrl-border))]",
  transparent:
    "control-transparent data-[pressed]:bg-(--_ctrl-muted) data-[pressed]:text-(--_ctrl-bg)",
  filled:
    "control-filled data-[pressed]:ring-2 data-[pressed]:ring-(--_ctrl-ring-filled,var(--ring)) data-[pressed]:ring-offset-2",
};

const SIZE_CLASSES: Record<ToggleSize, string> = {
  xs: "btn-xs",
  sm: "btn-sm",
  default: "btn",
  md: "btn-md",
  lg: "btn-lg",
  xl: "btn-xl",
};

const COLOR_CLASSES: Record<ToggleColor, string> = {
  primary: "primary",
  secondary: "secondary",
};

const BORDER_INTENT_CLASSES: Record<ToggleBorderIntent, string> = {
  background: "control-border-background",
  foreground: "control-border-foreground",
  faded: "control-border-faded",
};

const BASE_CLASSES =
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap transition-[background-color,border-color,color,box-shadow,opacity] duration-150 [&_svg]:pointer-events-none [&_svg]:shrink-0";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ToggleProps extends Omit<BaseToggle.Props, "color"> {
  label?: string;
  buttonStyle?: ToggleStyle;
  variant?: ToggleStyle;
  size?: ToggleSize;
  color?: ToggleColor;
  borderIntent?: ToggleBorderIntent;
  rounded?: boolean;
  iconOnly?: boolean;
  icon?: React.ReactNode;
  ariaLabel?: string;
}

export function Toggle({
  label,
  children,
  buttonStyle,
  variant,
  size = "default",
  color = "primary",
  borderIntent,
  rounded = false,
  iconOnly = false,
  icon,
  ariaLabel,
  className,
  ...props
}: ToggleProps) {
  const resolvedStyle = buttonStyle ?? variant ?? "outline";
  const content = children ?? label;

  const baseClassString = joinClasses(
    BASE_CLASSES,
    STYLE_CLASSES[resolvedStyle],
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
    borderIntent && BORDER_INTENT_CLASSES[borderIntent],
    rounded && "btn-rounded",
    iconOnly && "p-(--bk-button-icon-padding)! aspect-square",
  );

  const resolvedClassName: BaseToggle.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClassString, className(state))
      : joinClasses(baseClassString, className);

  return (
    <BaseToggle
      data-slot="toggle"
      data-style={resolvedStyle}
      data-size={size}
      data-color={color}
      aria-label={ariaLabel ?? props["aria-label"] ?? (typeof content === "string" ? undefined : label)}
      className={resolvedClassName}
      {...props}
    >
      {icon ? (
        <span data-slot="icon" aria-hidden="true" className="inline-flex shrink-0 items-center">
          {icon}
        </span>
      ) : null}
      {content ? <span>{content}</span> : null}
    </BaseToggle>
  );
}

Toggle.displayName = "Toggle";
