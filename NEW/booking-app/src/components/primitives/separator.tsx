import * as React from "react";
import { Separator as BaseSeparator } from "@base-ui/react/separator";

export type SeparatorOrientation = "horizontal" | "vertical";

export type SeparatorVariant = "solid" | "dashed" | "dotted";

export type SeparatorSize = "hairline" | "thin" | "thick";

const VARIANT_CLASSES: Record<SeparatorVariant, string> = {
  solid: "border-solid",
  dashed: "border-dashed",
  dotted: "border-dotted",
};

const SIZE_CLASSES: Record<SeparatorSize, string> = {
  hairline: "data-[orientation=horizontal]:border-t data-[orientation=vertical]:border-l",
  thin: "data-[orientation=horizontal]:border-t-(length:--bk-input-border-width) data-[orientation=vertical]:border-l-(length:--bk-input-border-width)",
  thick: "data-[orientation=horizontal]:border-t-(length:--bk-button-border-width) data-[orientation=vertical]:border-l-(length:--bk-button-border-width)",
};

const BASE_CLASSES =
  "shrink-0 border-0 border-(--bk-border) data-[orientation=horizontal]:h-0 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-auto data-[orientation=vertical]:w-0 data-[orientation=vertical]:self-stretch";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface SeparatorProps extends BaseSeparator.Props {
  variant?: SeparatorVariant;
  size?: SeparatorSize;
  decorative?: boolean;
  label?: React.ReactNode;
}

export function Separator({
  orientation = "horizontal",
  variant = "solid",
  size = "hairline",
  decorative = false,
  label,
  className,
  ...props
}: SeparatorProps) {
  const lineBaseClasses = joinClasses(
    BASE_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
  );

  const resolvedClassName: BaseSeparator.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(lineBaseClasses, className(state))
      : joinClasses(lineBaseClasses, className);

  if (label && orientation === "horizontal") {
    return (
      <div
        data-slot="separator-wrapper"
        data-orientation={orientation}
        className={joinClasses("flex w-full items-center gap-3", typeof className === "string" && className)}
      >
        <BaseSeparator
          data-slot="separator"
          orientation="horizontal"
          role={decorative ? "none" : undefined}
          aria-hidden={decorative || undefined}
          className={joinClasses(lineBaseClasses, "flex-1")}
          {...props}
        />
        <span
          data-slot="separator-label"
          className="shrink-0 font-eyebrow text-(length:--text-xs) uppercase tracking-wider text-(--bk-muted-foreground)"
        >
          {label}
        </span>
        <BaseSeparator
          data-slot="separator"
          orientation="horizontal"
          role="none"
          aria-hidden="true"
          className={joinClasses(lineBaseClasses, "flex-1")}
        />
      </div>
    );
  }

  return (
    <BaseSeparator
      data-slot="separator"
      data-variant={variant}
      data-size={size}
      orientation={orientation}
      role={decorative ? "none" : undefined}
      aria-hidden={decorative || undefined}
      className={resolvedClassName}
      {...props}
    />
  );
}

Separator.displayName = "Separator";
