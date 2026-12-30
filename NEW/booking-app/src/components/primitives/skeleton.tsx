import * as React from "react";

export type SkeletonVariant = "text" | "circular" | "rectangular" | "rounded";

export type SkeletonAnimation = "pulse" | "shimmer" | "none";

const VARIANT_CLASSES: Record<SkeletonVariant, string> = {
  text: "h-4 w-full rounded-field",
  circular: "rounded-full",
  rectangular: "rounded-none",
  rounded: "rounded-card-sm",
};

const ANIMATION_CLASSES: Record<SkeletonAnimation, string> = {
  pulse: "animate-pulse",
  shimmer:
    "relative overflow-hidden before:absolute before:inset-0 before:-translate-x-full before:animate-shimmer before:bg-gradient-to-r before:from-transparent before:via-background/45 before:to-transparent",
  none: "",
};

const BASE_CLASSES = "block bg-muted";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface SkeletonProps extends React.ComponentPropsWithoutRef<"div"> {
  variant?: SkeletonVariant;
  animation?: SkeletonAnimation;
  width?: number | string;
  height?: number | string;
  lines?: number;
}

export function Skeleton({
  variant = "rounded",
  animation = "pulse",
  width,
  height,
  lines = 1,
  style,
  className,
  ...props
}: SkeletonProps) {
  const inlineStyle: React.CSSProperties = {
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...style,
  };

  if (variant === "text" && lines > 1) {
    return (
      <div
        data-slot="skeleton-group"
        aria-hidden="true"
        className={joinClasses("flex w-full flex-col gap-2", className)}
      >
        {Array.from({ length: lines }, (_, idx) => (
          <div
            key={idx}
            data-slot="skeleton"
            data-variant={variant}
            data-animation={animation}
            style={inlineStyle}
            className={joinClasses(
              BASE_CLASSES,
              VARIANT_CLASSES[variant],
              ANIMATION_CLASSES[animation],
              idx === lines - 1 && "w-3/4",
            )}
            {...props}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      data-slot="skeleton"
      data-variant={variant}
      data-animation={animation}
      aria-hidden="true"
      style={inlineStyle}
      className={joinClasses(
        BASE_CLASSES,
        VARIANT_CLASSES[variant],
        ANIMATION_CLASSES[animation],
        className,
      )}
      {...props}
    />
  );
}

Skeleton.displayName = "Skeleton";
