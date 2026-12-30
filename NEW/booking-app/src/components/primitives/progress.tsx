import * as React from "react";
import { Progress as BaseProgress } from "@base-ui/react/progress";

export type ProgressSize = "sm" | "md" | "lg";

export type ProgressColor = "primary" | "secondary" | "light" | "dark";

const SIZE_CLASSES: Record<ProgressSize, string> = {
  sm: "progress-sm",
  md: "progress-md",
  lg: "progress-lg",
};

const COLOR_CLASSES: Record<ProgressColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

const DESCRIPTION_SIZE_CLASSES: Record<ProgressSize, string> = {
  sm: "text-xs",
  md: "text-xs",
  lg: "text-sm",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface ProgressProps extends Omit<BaseProgress.Root.Props, "color"> {
  size?: ProgressSize;
  color?: ProgressColor;
  label?: React.ReactNode;
  description?: React.ReactNode;
  showValue?: boolean;
}

export function Progress({
  size = "md",
  color = "primary",
  label,
  description,
  showValue = false,
  value,
  className,
  children,
  ...props
}: ProgressProps) {
  const rootBaseClasses = joinClasses(
    "flex w-full flex-col gap-(--bk-form-label-gap)",
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseProgress.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  return (
    <BaseProgress.Root
      data-slot="progress"
      data-size={size}
      data-color={color}
      value={value}
      className={resolvedClassName}
      {...props}
    >
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2">
          {label ? (
            <BaseProgress.Label
              data-slot="label"
              className="progress-label font-medium text-foreground"
            >
              {label}
            </BaseProgress.Label>
          ) : (
            <span />
          )}
          {showValue ? (
            <BaseProgress.Value
              data-slot="progress-value"
              className="progress-value font-medium text-(--bk-muted-foreground)"
            />
          ) : null}
        </div>
      )}

      {children ?? (
        <BaseProgress.Track data-slot="progress-track" className="progress-track">
          <BaseProgress.Indicator
            data-slot="progress-indicator"
            className="progress-indicator data-[indeterminate]:animate-pulse"
          />
        </BaseProgress.Track>
      )}

      {description ? (
        <p
          data-slot="description"
          className={joinClasses(
            "font-body text-(--bk-muted-foreground)",
            DESCRIPTION_SIZE_CLASSES[size],
          )}
        >
          {description}
        </p>
      ) : null}
    </BaseProgress.Root>
  );
}

export const ProgressLabel = BaseProgress.Label;
export const ProgressValue = BaseProgress.Value;
export const ProgressTrack = BaseProgress.Track;
export const ProgressIndicator = BaseProgress.Indicator;

Progress.displayName = "Progress";
