import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { IconLoader2 } from "@tabler/icons-react";

export type IconButtonStyle =
  | "filled"
  | "outline"
  | "pill-outline"
  | "translucent"
  | "transparent";

export type IconButtonSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type IconButtonColor =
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

export type IconButtonBorderIntent = "background" | "foreground" | "faded";

const STYLE_CLASSES: Record<IconButtonStyle, string> = {
  filled: "control-filled",
  outline: "control-outline",
  "pill-outline": "control-pill-outline",
  translucent: "control-translucent",
  transparent: "control-transparent",
};

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  xs: "btn-xs p-[calc(var(--_ctrl-unit)*1.5)]! aspect-square",
  sm: "btn-sm p-(--bk-button-icon-padding)! aspect-square",
  default: "btn p-(--bk-button-icon-padding)! aspect-square",
  md: "btn-md p-[calc(var(--_ctrl-unit)*2.5)]! aspect-square",
  lg: "btn-lg p-[calc(var(--_ctrl-unit)*3)]! aspect-square",
  xl: "btn-xl p-[calc(var(--_ctrl-unit)*3.5)]! aspect-square",
};

const COLOR_CLASSES: Record<IconButtonColor, string> = {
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

const BORDER_INTENT_CLASSES: Record<IconButtonBorderIntent, string> = {
  background: "control-border-background",
  foreground: "control-border-foreground",
  faded: "control-border-faded",
};

const ICON_DIMENSION_CLASSES: Record<IconButtonSize, string> = {
  xs: "[&_svg]:size-3.5",
  sm: "[&_svg]:size-4",
  default: "[&_svg]:size-4",
  md: "[&_svg]:size-5",
  lg: "[&_svg]:size-5",
  xl: "[&_svg]:size-6",
};

const SPINNER_SIZE_CLASSES: Record<IconButtonSize, string> = {
  xs: "size-3.5",
  sm: "size-4",
  default: "size-4",
  md: "size-5",
  lg: "size-5",
  xl: "size-6",
};

const BASE_CLASSES =
  "inline-flex shrink-0 cursor-pointer select-none items-center justify-center leading-none transition-[background-color,border-color,color,box-shadow,opacity] duration-150 [&_svg]:pointer-events-none [&_svg]:shrink-0";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

type AccessibleName =
  | { "aria-label": string; ariaLabel?: string; "aria-labelledby"?: string }
  | { "aria-label"?: string; ariaLabel: string; "aria-labelledby"?: string }
  | { "aria-label"?: string; ariaLabel?: string; "aria-labelledby": string };

export type IconButtonProps = Omit<BaseButton.Props, "color" | "aria-label" | "aria-labelledby"> &
  AccessibleName & {
    icon?: React.ReactNode;
    buttonStyle?: IconButtonStyle;
    variant?: IconButtonStyle;
    size?: IconButtonSize;
    color?: IconButtonColor;
    borderIntent?: IconButtonBorderIntent;
    rounded?: boolean;
    loading?: boolean;
  };

export function IconButton({
  icon,
  children,
  buttonStyle,
  variant,
  size = "default",
  color = "dark",
  borderIntent,
  rounded = false,
  loading = false,
  ariaLabel,
  "aria-label": ariaLabelProp,
  "aria-labelledby": ariaLabelledByProp,
  disabled = false,
  focusableWhenDisabled,
  nativeButton = true,
  type,
  className,
  ...props
}: IconButtonProps) {
  const resolvedStyle = buttonStyle ?? variant ?? "outline";
  const resolvedDisabled = Boolean(disabled || loading);
  const resolvedLabel = ariaLabelProp ?? ariaLabel;

  const baseClassString = joinClasses(
    BASE_CLASSES,
    STYLE_CLASSES[resolvedStyle],
    SIZE_CLASSES[size],
    ICON_DIMENSION_CLASSES[size],
    COLOR_CLASSES[color],
    borderIntent && BORDER_INTENT_CLASSES[borderIntent],
    rounded && "btn-rounded",
  );

  const resolvedClassName: BaseButton.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClassString, className(state))
      : joinClasses(baseClassString, className);

  return (
    <BaseButton
      data-slot="icon-button"
      data-style={resolvedStyle}
      data-size={size}
      data-color={color}
      data-loading={loading ? "" : undefined}
      type={nativeButton ? (type ?? "button") : undefined}
      nativeButton={nativeButton}
      disabled={resolvedDisabled}
      focusableWhenDisabled={focusableWhenDisabled ?? loading}
      aria-label={resolvedLabel}
      aria-labelledby={ariaLabelledByProp}
      aria-busy={loading || undefined}
      className={resolvedClassName}
      {...props}
    >
      {loading ? (
        <IconLoader2
          data-slot="icon"
          aria-hidden="true"
          className={joinClasses(SPINNER_SIZE_CLASSES[size], "animate-spin")}
        />
      ) : (
        <span data-slot="icon" aria-hidden="true" className="inline-flex items-center justify-center">
          {icon ?? children}
        </span>
      )}
    </BaseButton>
  );
}

IconButton.displayName = "IconButton";
