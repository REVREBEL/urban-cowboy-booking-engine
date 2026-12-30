import * as React from "react";
import { Slider as BaseSlider } from "@base-ui/react/slider";

export type SliderSize = "sm" | "md" | "lg";

export type SliderColor = "primary" | "secondary" | "light" | "dark";

const SIZE_CLASSES: Record<SliderSize, string> = {
  sm: "slider-sm",
  md: "slider-md",
  lg: "slider-lg",
};

const COLOR_CLASSES: Record<SliderColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

const DESCRIPTION_SIZE_CLASSES: Record<SliderSize, string> = {
  sm: "text-xs",
  md: "text-xs",
  lg: "text-sm",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface SliderProps extends Omit<BaseSlider.Root.Props, "color"> {
  size?: SliderSize;
  color?: SliderColor;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  showValue?: boolean;
  thumbLabels?: string[];
}

export function Slider({
  id,
  size = "md",
  color = "primary",
  label,
  description,
  error,
  showValue = false,
  thumbLabels,
  orientation = "horizontal",
  value,
  defaultValue,
  className,
  children,
  "aria-label": ariaLabelProp,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: SliderProps) {
  const generatedId = React.useId();
  const sliderId = id ?? generatedId;
  const descriptionId = description ? `${sliderId}-description` : undefined;
  const errorId = error ? `${sliderId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";
  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const thumbSource = value ?? defaultValue;
  const thumbCount = Array.isArray(thumbSource) ? Math.max(1, thumbSource.length) : 1;

  const rootBaseClasses = joinClasses(
    "flex w-full flex-col gap-(--bk-form-label-gap) data-[disabled]:cursor-not-allowed data-[disabled]:opacity-55",
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseSlider.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  return (
    <BaseSlider.Root
      id={sliderId}
      data-slot="slider"
      data-size={size}
      data-color={color}
      orientation={orientation}
      value={value}
      defaultValue={defaultValue}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      className={resolvedClassName}
      {...props}
    >
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2">
          {label ? (
            <BaseSlider.Label
              data-slot="label"
              className="slider-label font-medium text-foreground"
            >
              {label}
            </BaseSlider.Label>
          ) : (
            <span />
          )}
          {showValue ? (
            <BaseSlider.Value
              data-slot="slider-value"
              className="slider-value font-medium text-(--bk-muted-foreground)"
            />
          ) : null}
        </div>
      )}

      {children ?? (
        <BaseSlider.Control
          data-slot="slider-control"
          className={joinClasses(
            "relative flex touch-none select-none items-center",
            orientation === "vertical" ? "h-40 w-7 flex-col py-2" : "w-full py-2",
          )}
        >
          <BaseSlider.Track data-slot="slider-track" className="slider-track">
            <BaseSlider.Indicator data-slot="slider-indicator" className="slider-indicator" />
            {Array.from({ length: thumbCount }, (_, idx) => (
              <BaseSlider.Thumb
                key={idx}
                index={thumbCount > 1 ? idx : undefined}
                aria-label={
                  thumbLabels?.[idx] ?? (thumbCount === 1 && !label ? ariaLabelProp : undefined)
                }
                data-slot="slider-thumb"
                className="slider-thumb"
              />
            ))}
          </BaseSlider.Track>
        </BaseSlider.Control>
      )}

      {description ? (
        <p
          id={descriptionId}
          data-slot="description"
          className={joinClasses(
            "font-body text-(--bk-muted-foreground)",
            DESCRIPTION_SIZE_CLASSES[size],
          )}
        >
          {description}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          data-slot="error"
          className={joinClasses("font-body text-destructive", DESCRIPTION_SIZE_CLASSES[size])}
        >
          {error}
        </p>
      ) : null}
    </BaseSlider.Root>
  );
}

export const SliderLabel = BaseSlider.Label;
export const SliderValue = BaseSlider.Value;
export const SliderControl = BaseSlider.Control;
export const SliderTrack = BaseSlider.Track;
export const SliderIndicator = BaseSlider.Indicator;
export const SliderThumb = BaseSlider.Thumb;

Slider.displayName = "Slider";
