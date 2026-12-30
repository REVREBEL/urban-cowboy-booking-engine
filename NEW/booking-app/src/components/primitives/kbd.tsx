import * as React from "react";

export type KbdSize = "xs" | "sm" | "md" | "lg";

export type KbdVariant = "outline" | "filled" | "subtle";

const SIZE_CLASSES: Record<KbdSize, string> = {
  xs: "min-w-4 px-1 py-0.5 text-(length:--text-xxs) rounded-hairline",
  sm: "min-w-5 px-1.5 py-0.5 text-(length:--text-xs) rounded-field",
  md: "min-w-6 px-2 py-0.5 text-(length:--text-sm) rounded-field",
  lg: "min-w-7 px-2.5 py-1 text-(length:--text-base) rounded-input-xs",
};

const VARIANT_CLASSES: Record<KbdVariant, string> = {
  outline:
    "border-(length:--bk-input-border-width) border-border border-b-2 bg-background text-foreground shadow-2xs",
  filled:
    "border-(length:--bk-input-border-width) border-foreground/20 bg-foreground text-background shadow-2xs",
  subtle:
    "border-(length:--bk-input-border-width) border-transparent bg-muted text-(--bk-muted-foreground)",
};

const BASE_CLASSES =
  "inline-flex shrink-0 items-center justify-center gap-1 font-eyebrow font-medium leading-none select-none [&_svg]:pointer-events-none [&_svg]:size-3";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface KbdProps extends React.ComponentPropsWithoutRef<"kbd"> {
  size?: KbdSize;
  variant?: KbdVariant;
}

export function Kbd({
  size = "sm",
  variant = "outline",
  className,
  children,
  ...props
}: KbdProps) {
  return (
    <kbd
      data-slot="kbd"
      data-size={size}
      data-variant={variant}
      className={joinClasses(BASE_CLASSES, SIZE_CLASSES[size], VARIANT_CLASSES[variant], className)}
      {...props}
    >
      {children}
    </kbd>
  );
}

export interface KbdGroupProps extends React.ComponentPropsWithoutRef<"kbd"> {}

export function KbdGroup({ className, children, ...props }: KbdGroupProps) {
  return (
    <kbd
      data-slot="kbd-group"
      className={joinClasses("inline-flex items-center gap-1", className)}
      {...props}
    >
      {children}
    </kbd>
  );
}

Kbd.displayName = "Kbd";
KbdGroup.displayName = "KbdGroup";
