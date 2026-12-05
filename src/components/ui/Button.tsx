// src/components/ui/Button.tsx

import React, {
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { Slot, Slottable } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

export type ButtonStyle = "filled" | "outline" | "transparent";
export type ButtonVariant = ButtonStyle | "translucent";
export type ControlBorderColor = "background" | "foreground" | "faded";
export const CONTROL_BORDER_CLASSES: Record<ControlBorderColor, string> = {
  background: "control-border-background",
  foreground: "control-border-foreground",
  faded: "control-border-faded",
};
export type TextCase = "uppercase" | "title" | "lowercase";
export const TEXT_CASE_CLASSES: Record<TextCase, string> = {
  uppercase: "text-case-uppercase",
  title: "text-case-title",
  lowercase: "text-case-lowercase",
};

export type ButtonColor =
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

export type ButtonSize =
  | "xsmall"
  | "small"
  | "default"
  | "medium"
  | "large"
  | "xlarge"
  | "room-card"
  | "room-card-fitted";

export type Palette = {
  bg: string;
  text: string;
  border: string;
};

export const COLOR_PALETTE: Record<ButtonColor, Palette> = {
  dark: {
    bg: "var(--lake-forest, #0e301a)",
    text: "var(--paper, #faf9f9)",
    border: "var(--lake-forest-fade, #3e5948)",
  },
  light: {
    bg: "var(--paper, #faf9f9)",
    text: "var(--lake-forest, #0e301a)",
    border: "var(--paper, #faf9f9)",
  },
  "alpine-linen": {
    bg: "var(--color-alpine-linen, #ebe8e0)",
    text: "var(--color-lake-forest, #0e301a)",
    border: "var(--color-alpine-linen-fade, #ebe8e0)",
  },
  "cowboy-umber": {
    bg: "var(--cowboy-umber, #4e332d)",
    text: "var(--alpine-linen, #ebe8e0)",
    border: "var(--cowboy-umber-fade, #4e332d)",
  },
  smoke: {
    bg: "var(--smoke, #343833)",
    text: "var(--paper, #faf9f9)",
    border: "var(--smoke-fade, #343833)",
  },
  "lake-forest": {
    bg: "var(--lake-forest, #0e301a)",
    text: "var(--alpine-linen, #ebe8e0)",
    border: "var(--lake-forest-fade, #3e5948)",
  },
  copper: {
    bg: "var(--copper, #9a5636)",
    text: "var(--alpine-linen-200, #f1efe9)",
    border: "var(--copper-fade, #9a5636)",
  },
  oxblood: {
    bg: "var(--oxblood, #69253a)",
    text: "var(--alpine-linen-200, #f1efe9)",
    border: "var(--oxblood-fade, #69253a)",
  },
  "oxidized-teal": {
    bg: "var(--oxidized-teal, #236b7d)",
    text: "var(--paper, #faf9f9)",
    border: "var(--oxidized-teal-fade, #236b7d)",
  },
  "bandana-red": {
    bg: "var(--bandana-red, #d65241)",
    text: "var(--paper, #faf9f9)",
    border: "var(--bandana-red-fade, #d65241)",
  },
  "whiskey-sour": {
    bg: "var(--whiskey-sour, #ddc5a4)",
    text: "var(--cowboy-umber, #4e332d)",
    border: "var(--whiskey-sour-fade, #ddc5a4)",
  },
  "lodge-yellow": {
    bg: "var(--lodge-yellow, #fddc4e)",
    text: "var(--lake-forest, #0e301a)",
    border: "var(--lodge-yellow-fade, #fddc4e)",
  },
  "nude-ember": {
    bg: "var(--nude-ember, #f2aaa9)",
    text: "var(--lake-forest, #0e301a)",
    border: "var(--nude-ember-fade, #f2aaa9)",
  },
  paper: {
    bg: "var(--paper, #faf9f9)",
    text: "var(--smoke, #343833)",
    border: "var(--smoke-fade, #343833)",
  },
};

export const CONTROL_COLOR_CLASSES: Record<ButtonColor, string> = {
  "dark": "control-color-dark",
  "light": "control-color-light",
  "alpine-linen": "control-color-alpine-linen",
  "cowboy-umber": "control-color-cowboy-umber",
  "smoke": "control-color-smoke",
  "lake-forest": "control-color-lake-forest",
  "copper": "control-color-copper",
  "oxblood": "control-color-oxblood",
  "oxidized-teal": "control-color-oxidized-teal",
  "bandana-red": "control-color-bandana-red",
  "whiskey-sour": "control-color-whiskey-sour",
  "lodge-yellow": "control-color-lodge-yellow",
  "nude-ember": "control-color-nude-ember",
  "paper": "control-color-paper",
};

const CONTROL_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  filled: "control-filled",
  outline: "control-outline",
  transparent: "control-transparent",
  translucent: "control-translucent",
};

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 select-none tracking-wider transition-all duration-200 ease-in-out disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        filled: "",
        outline: "",
        transparent: "",
        translucent: "",
      },
      size: {
        xsmall: "btn-xs",
        "room-card": "btn-room-card",
        "room-card-fitted": "btn-room-card-fitted",
        small: "btn-sm",
        default: "btn",
        medium: "btn-md",
        large: "btn-lg",
        xlarge: "btn-xl",
      },
    },
    defaultVariants: {
      variant: "filled",
      size: "default",
    },
  }
);

const ICON_ONLY_SIZE_CLASSES: Record<ButtonSize, string> = {
  xsmall: "size-11 rounded-full p-0",
  "room-card": "size-11 rounded-full p-0",
  "room-card-fitted": "size-10 rounded-full p-0",
  small: "size-12 rounded-full p-0",
  default: "size-13 rounded-full p-0",
  medium: "size-14 rounded-full p-0",
  large: "size-15 rounded-full p-0",
  xlarge: "size-16 rounded-full p-0",
};

export const Spinner: React.FC<{ size?: number; color?: string }> = ({
  size = 16,
  color = "currentColor",
}) => (
  <svg
    className="-ml-1 mr-2 inline-block animate-spin"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke={color} strokeWidth="4" />
    <path
      className="opacity-75"
      fill={color}
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
    />
  </svg>
);

export const ChevronRight: React.FC<{ color?: string; size?: number }> = ({
  color = "currentColor",
  size = 14,


}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 10 14"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="relative -top-[2px] inline-block transition-transform duration-150 group-hover:translate-x-0.5"
    aria-hidden="true"
  >
    <path
      d="M2 2L8 7L2 12"
      stroke={color}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color"> {
  variant?: ButtonVariant;
  colorScheme?: ButtonColor;
  borderColor?: ControlBorderColor;
  clickable?: boolean;
  size?: ButtonSize;
  textCase?: TextCase;
  hasIcon?: boolean;
  icon?: ReactNode;
  iconPosition?: "left" | "right";
  /** Square, circular control for an icon with an accessible label. */
  iconOnly?: boolean;
  isLoading?: boolean;
  children?: ReactNode;
  asChild?: boolean;
  buttonName?: string;
  buttonPage?: string;
  buttonContent?: string;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "filled",
      colorScheme,
      borderColor = "faded",
      clickable = true,
      size = "default",
      textCase = "uppercase",
      hasIcon = false,
      icon,
      iconPosition = "right",
      iconOnly = false,
      isLoading = false,
      disabled = false,
      children,
      asChild = false,
      className = "",
      style,
      buttonName,
      buttonPage,
      buttonContent,
      ...restProps
    },
    ref
  ) => {
    const resolvedColor = colorScheme ?? "dark";
    const isDisabledOrLoading = disabled || isLoading;
    const Comp = asChild ? Slot : "button";

    const colorClasses = `${CONTROL_COLOR_CLASSES[resolvedColor]} ${CONTROL_BORDER_CLASSES[borderColor]} ${CONTROL_VARIANT_CLASSES[variant]}`;

    const iconSize =
      size === "xlarge"
        ? 20
        : size === "large"
        ? 18
        : size === "medium"
        ? 16
        : size === "small" || size === "xsmall"
        ? 12
        : 14;

    const iconNode =
      icon ??
      (hasIcon ? <ChevronRight color="currentColor" size={iconSize} /> : null);

    return (
      <Comp
        ref={ref}
        disabled={asChild ? undefined : isDisabledOrLoading}
        aria-busy={isLoading || undefined}
        className={cn(
          buttonVariants({ variant, size }),
          colorClasses,
          !clickable && "control-not-clickable",
          TEXT_CASE_CLASSES[textCase],
          iconOnly && ICON_ONLY_SIZE_CLASSES[size],
          isDisabledOrLoading
            ? "transform-none cursor-not-allowed"
            : clickable ? "active:scale-[0.98]" : "cursor-default",
          className
        )}
        style={style}
        data-clickable={clickable}
        data-button-name={buttonName}
        data-button-page={buttonPage}
        data-button-content={buttonContent}
        data-icon-only={iconOnly || undefined}
        {...restProps}
      >
        {isLoading ? (
          <Spinner size={iconSize} color="currentColor" />
        ) : iconPosition === "left" && iconNode ? (
          <span className="inline-flex items-center justify-center">{iconNode}</span>
        ) : null}

        {iconOnly && iconNode ? null : asChild ? (
          <Slottable>{children}</Slottable>
        ) : (
          <span className={iconPosition === "left" && iconNode && !isLoading ? "pr-1" : undefined}>{children}</span>
        )}

        {!isLoading && iconPosition === "right" && iconNode ? (
          <span className="inline-flex items-center justify-center">{iconNode}</span>
        ) : null}
      </Comp>
    );
  }
);

Button.displayName = "Button";

export default Button;
