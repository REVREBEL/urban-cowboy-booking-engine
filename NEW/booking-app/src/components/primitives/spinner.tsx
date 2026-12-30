import * as React from "react";
import { IconLoader2 } from "@tabler/icons-react";

export type SpinnerSize = "xs" | "sm" | "md" | "lg" | "xl";

export type SpinnerColor = "current" | "primary" | "secondary" | "light" | "dark" | "muted";

const SIZE_CLASSES: Record<SpinnerSize, string> = {
  xs: "size-3.5",
  sm: "size-4",
  md: "size-5",
  lg: "size-7",
  xl: "size-9",
};

const LABEL_SIZE_CLASSES: Record<SpinnerSize, string> = {
  xs: "text-xs",
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
  xl: "text-md",
};

const COLOR_CLASSES: Record<SpinnerColor, string> = {
  current: "text-current",
  primary: "primary text-(--_ctrl-bg)",
  secondary: "secondary text-(--_ctrl-bg)",
  light: "control-color-light text-(--_ctrl-bg)",
  dark: "control-color-dark text-(--_ctrl-bg)",
  muted: "text-(--bk-muted-foreground)",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface SpinnerProps extends Omit<React.ComponentPropsWithoutRef<"span">, "color"> {
  size?: SpinnerSize;
  color?: SpinnerColor;
  label?: React.ReactNode;
  srLabel?: string;
}

export function Spinner({
  size = "md",
  color = "current",
  label,
  srLabel = "Loading...",
  className,
  ...props
}: SpinnerProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      data-slot="spinner"
      data-size={size}
      data-color={color}
      className={joinClasses(
        "inline-flex items-center justify-center gap-2",
        COLOR_CLASSES[color],
        className,
      )}
      {...props}
    >
      <IconLoader2
        data-slot="icon"
        aria-hidden="true"
        className={joinClasses("shrink-0 animate-spin", SIZE_CLASSES[size])}
      />
      {label ? (
        <span
          data-slot="label"
          className={joinClasses("font-label font-medium", LABEL_SIZE_CLASSES[size])}
        >
          {label}
        </span>
      ) : (
        <span className="sr-only">{srLabel}</span>
      )}
    </span>
  );
}

Spinner.displayName = "Spinner";
