import * as React from "react";
import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";

export type RadioGroupOrientation = "vertical" | "horizontal";

export type RadioGroupOptionSize = "sm" | "md" | "lg";

export type RadioGroupColor = "primary" | "secondary" | "light" | "dark";

export interface RadioGroupOption {
  value: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
}

const SIZE_CLASSES: Record<RadioGroupOptionSize, string> = {
  sm: "radio-sm",
  md: "radio-md",
  lg: "radio-lg",
};

const COLOR_CLASSES: Record<RadioGroupColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

const RADIO_ROOT_CLASSES =
  "radio-control inline-flex shrink-0 cursor-pointer items-center justify-center";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface RadioGroupProps extends Omit<BaseRadioGroup.Props, "color"> {
  orientation?: RadioGroupOrientation;
  size?: RadioGroupOptionSize;
  color?: RadioGroupColor;
  options?: RadioGroupOption[];
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  containerClassName?: string;
}

export function RadioGroup({
  id,
  orientation = "vertical",
  size = "md",
  color = "primary",
  options,
  label,
  description,
  error,
  containerClassName,
  className,
  children,
  "aria-labelledby": ariaLabelledByProp,
  "aria-describedby": ariaDescribedByProp,
  "aria-invalid": ariaInvalidProp,
  ...props
}: RadioGroupProps) {
  const generatedId = React.useId();
  const groupId = id ?? generatedId;
  const labelId = label ? `${groupId}-label` : undefined;
  const descriptionId = description ? `${groupId}-description` : undefined;
  const errorId = error ? `${groupId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const labelledBy = joinClasses(ariaLabelledByProp, labelId) || undefined;
  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const groupBaseClasses = joinClasses(
    "flex",
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
    orientation === "horizontal"
      ? "flex-row flex-wrap items-center gap-(--bk-form-column-gap)"
      : "flex-col gap-(--bk-form-label-gap)",
  );

  const resolvedClassName: BaseRadioGroup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(groupBaseClasses, className(state))
      : joinClasses(groupBaseClasses, className);

  const groupContent = (
    <BaseRadioGroup
      id={groupId}
      data-slot="radio-group"
      data-orientation={orientation}
      data-size={size}
      data-color={color}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-invalid={isInvalid || undefined}
      className={resolvedClassName}
      {...props}
    >
      {options
        ? options.map((option) => (
            <label
              key={option.value}
              data-slot="radio-item"
              className={joinClasses(
                "inline-flex items-start gap-2.5 select-none",
                option.disabled || props.disabled
                  ? "cursor-not-allowed opacity-55"
                  : "cursor-pointer",
              )}
            >
              <span className="mt-0.5 inline-flex">
                <BaseRadio.Root
                  value={option.value}
                  disabled={option.disabled}
                  data-slot="radio"
                  data-size={size}
                  data-color={color}
                  className={RADIO_ROOT_CLASSES}
                >
                  <BaseRadio.Indicator
                    data-slot="radio-indicator"
                    className="flex items-center justify-center data-[unchecked]:hidden"
                  >
                    <span aria-hidden="true" className="radio-dot block" />
                  </BaseRadio.Indicator>
                </BaseRadio.Root>
              </span>
              <span className="flex flex-col gap-0.5">
                <span
                  data-slot="label"
                  className="radio-label font-medium text-foreground"
                >
                  {option.label}
                </span>
                {option.description ? (
                  <span
                    data-slot="description"
                    className="radio-description text-(--bk-muted-foreground)"
                  >
                    {option.description}
                  </span>
                ) : null}
              </span>
            </label>
          ))
        : children}
    </BaseRadioGroup>
  );

  if (!label && !description && !error) {
    return groupContent;
  }

  return (
    <div
      data-slot="radio-group-field"
      data-size={size}
      data-color={color}
      className={joinClasses(
        "flex flex-col gap-(--bk-form-label-gap)",
        SIZE_CLASSES[size],
        COLOR_CLASSES[color],
        containerClassName,
      )}
    >
      {label ? (
        <div
          id={labelId}
          data-slot="label"
          className="radio-label font-medium text-foreground"
        >
          {label}
          {props.required ? (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          ) : null}
        </div>
      ) : null}
      {groupContent}
      {description ? (
        <p
          id={descriptionId}
          data-slot="description"
          className="radio-description text-(--bk-muted-foreground)"
        >
          {description}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          data-slot="error"
          className="radio-description text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

RadioGroup.displayName = "RadioGroup";
