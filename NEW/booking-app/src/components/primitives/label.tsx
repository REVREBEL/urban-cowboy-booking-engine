import * as React from "react";

export type LabelSize = "sm" | "md" | "lg";

const SIZE_CLASSES: Record<LabelSize, string> = {
  sm: "text-(length:--bk-input-font-size-sm)",
  md: "text-(length:--bk-input-font-size)",
  lg: "text-(length:--bk-input-font-size-lg)",
};

const BASE_CLASSES =
  "inline-flex items-center font-label font-medium leading-snug text-foreground select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-55";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface LabelProps extends React.ComponentPropsWithoutRef<"label"> {
  size?: LabelSize;
  required?: boolean;
  disabled?: boolean;
  error?: boolean;
}

export function Label({
  size = "md",
  required = false,
  disabled = false,
  error = false,
  className,
  children,
  ...props
}: LabelProps) {
  return (
    <label
      data-slot="label"
      data-size={size}
      data-disabled={disabled || undefined}
      data-invalid={error || undefined}
      className={joinClasses(
        BASE_CLASSES,
        SIZE_CLASSES[size],
        disabled && "cursor-not-allowed opacity-55",
        error && "text-destructive",
        className,
      )}
      {...props}
    >
      {children}
      {required ? (
        <span aria-hidden="true" className="ml-1 text-destructive">
          *
        </span>
      ) : null}
    </label>
  );
}

Label.displayName = "Label";
