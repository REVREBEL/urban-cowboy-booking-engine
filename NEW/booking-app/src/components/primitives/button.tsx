import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { IconLoader2 } from "@tabler/icons-react";

export type ButtonStyle =
  | "filled"
  | "outline"
  | "pill-outline"
  | "translucent"
  | "transparent";

export type ButtonSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type ButtonColor =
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

export type ButtonBorderIntent = "background" | "foreground" | "faded";

const STYLE_CLASSES: Record<ButtonStyle, string> = {
  filled: "control-filled",
  outline: "control-outline",
  "pill-outline": "control-pill-outline",
  translucent: "control-translucent",
  transparent: "control-transparent",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "btn-xs",
  sm: "btn-sm",
  default: "btn",
  md: "btn-md",
  lg: "btn-lg",
  xl: "btn-xl",
};

const COLOR_CLASSES: Record<ButtonColor, string> = {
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

const BORDER_INTENT_CLASSES: Record<ButtonBorderIntent, string> = {
  background: "control-border-background",
  foreground: "control-border-foreground",
  faded: "control-border-faded",
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "size-3.5",
  sm: "size-3.5",
  default: "size-4",
  md: "size-4",
  lg: "size-5",
  xl: "size-5",
};

const BASE_CLASSES =
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap transition-[background-color,border-color,color,box-shadow,opacity] duration-150 [&_svg]:pointer-events-none [&_svg]:shrink-0";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ButtonProps extends Omit<BaseButton.Props, "color"> {
  label?: string;
  buttonStyle?: ButtonStyle;
  variant?: ButtonStyle;
  size?: ButtonSize;
  color?: ButtonColor;
  borderIntent?: ButtonBorderIntent;
  rounded?: boolean;
  fullWidth?: boolean;
  loading?: boolean;
  ariaLabel?: string;
  icon?: React.ReactNode;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

export function Button({
  label,
  children,
  buttonStyle,
  variant,
  size = "default",
  color = "dark",
  borderIntent,
  rounded = false,
  fullWidth = false,
  loading = false,
  ariaLabel,
  icon,
  leadingIcon,
  trailingIcon,
  disabled = false,
  focusableWhenDisabled,
  nativeButton = true,
  type,
  className,
  ...props
}: ButtonProps) {
  const resolvedStyle = buttonStyle ?? variant ?? "filled";
  const resolvedDisabled = Boolean(disabled || loading);
  const resolvedLeadingIcon = icon ?? leadingIcon;
  const content = children ?? label;

  const baseClassString = joinClasses(
    BASE_CLASSES,
    STYLE_CLASSES[resolvedStyle],
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
    borderIntent && BORDER_INTENT_CLASSES[borderIntent],
    rounded && "btn-rounded",
    fullWidth && "w-full",
  );

  const resolvedClassName: BaseButton.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClassString, className(state))
      : joinClasses(baseClassString, className);

  return (
    <BaseButton
      data-slot="button"
      data-style={resolvedStyle}
      data-size={size}
      data-color={color}
      data-loading={loading ? "" : undefined}
      type={nativeButton ? (type ?? "button") : undefined}
      nativeButton={nativeButton}
      disabled={resolvedDisabled}
      focusableWhenDisabled={focusableWhenDisabled ?? loading}
      aria-label={ariaLabel ?? props["aria-label"] ?? (typeof content === "string" ? undefined : label)}
      aria-busy={loading || undefined}
      className={resolvedClassName}
      {...props}
    >
      {loading ? (
        <IconLoader2
          data-slot="icon"
          aria-hidden="true"
          className={joinClasses(ICON_SIZE_CLASSES[size], "animate-spin")}
        />
      ) : resolvedLeadingIcon ? (
        <span data-slot="icon" aria-hidden="true" className="inline-flex shrink-0 items-center">
          {resolvedLeadingIcon}
        </span>
      ) : null}
      {content ? <span>{content}</span> : null}
      {!loading && trailingIcon ? (
        <span data-slot="icon" aria-hidden="true" className="inline-flex shrink-0 items-center">
          {trailingIcon}
        </span>
      ) : null}
    </BaseButton>
  );
}

Button.displayName = "Button";
