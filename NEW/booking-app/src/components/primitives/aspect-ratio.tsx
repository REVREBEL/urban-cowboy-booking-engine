import * as React from "react";

export type AspectRatioPreset =
  | "1/1"
  | "16/9"
  | "4/3"
  | "3/2"
  | "21/9"
  | "9/16"
  | "3/4";

export type AspectRatioRadius =
  | "none"
  | "xs"
  | "sm"
  | "default"
  | "md"
  | "lg"
  | "xl"
  | "full";

const RADIUS_CLASSES: Record<AspectRatioRadius, string> = {
  none: "rounded-none",
  xs: "rounded-card-xs",
  sm: "rounded-card-sm",
  default: "rounded-card",
  md: "rounded-card-md",
  lg: "rounded-card-lg",
  xl: "rounded-card-xl",
  full: "rounded-full",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface AspectRatioProps extends React.ComponentPropsWithoutRef<"div"> {
  ratio?: number | AspectRatioPreset | (string & {});
  radius?: AspectRatioRadius;
}

export function AspectRatio({
  ratio = 16 / 9,
  radius = "none",
  style,
  className,
  children,
  ...props
}: AspectRatioProps) {
  return (
    <div
      data-slot="aspect-ratio"
      data-ratio={String(ratio)}
      style={{ aspectRatio: String(ratio), ...style }}
      className={joinClasses("relative w-full overflow-hidden", RADIUS_CLASSES[radius], className)}
      {...props}
    >
      {children}
    </div>
  );
}

AspectRatio.displayName = "AspectRatio";
