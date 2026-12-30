import * as React from "react";
import { Switch as BaseSwitch } from "@base-ui/react/switch";

export type SwitchVariant = "filled" | "outline" | "transparent";

export type SwitchSize = "sm" | "md" | "lg";

export type SwitchColor = "primary" | "secondary" | "light" | "dark";

const VARIANT_CLASSES: Record<SwitchVariant, string> = {
  filled: "switch-filled",
  outline: "switch-outline",
  transparent: "switch-transparent",
};

const SIZE_CLASSES: Record<SwitchSize, string> = {
  sm: "switch-sm",
  md: "switch-md",
  lg: "switch-lg",
};

const LABEL_SIZE_CLASSES: Record<SwitchSize, string> = {
  sm: "switch-label-sm",
  md: "switch-label-md",
  lg: "switch-label-lg",
};

const DESCRIPTION_SIZE_CLASSES: Record<SwitchSize, string> = {
  sm: "text-xs",
  md: "text-xs",
  lg: "text-sm",
};

const COLOR_CLASSES: Record<SwitchColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

const BASE_TRACK_CLASSES =
  "peer relative box-border inline-flex shrink-0 cursor-pointer items-center rounded-full transition-[background-color,border-color,box-shadow,opacity] duration-150 aria-[invalid=true]:outline-1 aria-[invalid=true]:outline-destructive";

const BASE_THUMB_CLASSES = "switch-thumb pointer-events-none block";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface SwitchProps extends Omit<BaseSwitch.Root.Props, "children" | "color"> {
  variant?: SwitchVariant;
  switchStyle?: SwitchVariant;
  size?: SwitchSize;
  color?: SwitchColor;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  labelPosition?: "right" | "left";
  containerClassName?: string;
}

export function Switch({
  id,
  variant,
  switchStyle,
  size = "md",
  color = "primary",
  label,
  description,
  error,
  labelPosition = "right",
  containerClassName,
  className,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: SwitchProps) {
  const generatedId = React.useId();
  const switchId = id ?? generatedId;
  const descriptionId = description ? `${switchId}-description` : undefined;
  const errorId = error ? `${switchId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const resolvedVariant = switchStyle ?? variant ?? "filled";
  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const trackBaseClasses = joinClasses(
    BASE_TRACK_CLASSES,
    VARIANT_CLASSES[resolvedVariant],
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseSwitch.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(trackBaseClasses, className(state))
      : joinClasses(trackBaseClasses, className);

  const switchControl = (
    <BaseSwitch.Root
      id={switchId}
      data-slot="switch"
      data-variant={resolvedVariant}
      data-size={size}
      data-color={color}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      className={resolvedClassName}
      {...props}
    >
      <BaseSwitch.Thumb data-slot="switch-thumb" className={BASE_THUMB_CLASSES} />
    </BaseSwitch.Root>
  );

  if (!label && !description && !error) {
    return switchControl;
  }

  return (
    <div
      data-slot="switch-field"
      className={joinClasses("flex flex-col gap-1", containerClassName)}
    >
      <label
        className={joinClasses(
          "inline-flex items-center gap-3 select-none",
          labelPosition === "left" ? "flex-row-reverse justify-between" : "flex-row justify-start",
          props.disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer",
        )}
      >
        {switchControl}
        {(label || description) && (
          <span className="flex flex-col gap-0.5">
            {label ? (
              <span
                data-slot="label"
                className={joinClasses(
                  "font-medium text-foreground",
                  LABEL_SIZE_CLASSES[size],
                )}
              >
                {label}
                {props.required ? (
                  <span aria-hidden="true" className="ml-1 text-destructive">
                    *
                  </span>
                ) : null}
              </span>
            ) : null}
            {description ? (
              <span
                id={descriptionId}
                data-slot="description"
                className={joinClasses(
                  "font-body text-(--bk-muted-foreground)",
                  DESCRIPTION_SIZE_CLASSES[size],
                )}
              >
                {description}
              </span>
            ) : null}
          </span>
        )}
      </label>
      {error ? (
        <p
          id={errorId}
          role="alert"
          data-slot="error"
          className="font-body text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

Switch.displayName = "Switch";
