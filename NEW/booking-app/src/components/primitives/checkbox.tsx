import * as React from "react";
import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { IconCheck, IconMinus } from "@tabler/icons-react";

export type CheckboxSize = "sm" | "md" | "lg";

export type CheckboxColor = "primary" | "secondary" | "light" | "dark";

const SIZE_CLASSES: Record<CheckboxSize, string> = {
  sm: "checkbox-sm",
  md: "checkbox-md",
  lg: "checkbox-lg",
};

const COLOR_CLASSES: Record<CheckboxColor, string> = {
  primary: "primary",
  secondary: "secondary",
  light: "control-color-light",
  dark: "control-color-dark",
};

const BASE_ROOT_CLASSES =
  "peer checkbox-box inline-flex shrink-0 cursor-pointer items-center justify-center";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface CheckboxProps extends Omit<BaseCheckbox.Root.Props, "children" | "color"> {
  size?: CheckboxSize;
  color?: CheckboxColor;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  containerClassName?: string;
}

export function Checkbox({
  id,
  size = "md",
  color = "primary",
  label,
  description,
  error,
  indeterminate = false,
  containerClassName,
  className,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: CheckboxProps) {
  const generatedId = React.useId();
  const checkboxId = id ?? generatedId;
  const descriptionId = description ? `${checkboxId}-description` : undefined;
  const errorId = error ? `${checkboxId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const rootBaseClasses = joinClasses(
    BASE_ROOT_CLASSES,
    SIZE_CLASSES[size],
    COLOR_CLASSES[color],
  );

  const resolvedClassName: BaseCheckbox.Root.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(rootBaseClasses, className(state))
      : joinClasses(rootBaseClasses, className);

  const checkboxControl = (
    <BaseCheckbox.Root
      id={checkboxId}
      data-slot="checkbox"
      data-size={size}
      data-color={color}
      indeterminate={indeterminate}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      className={resolvedClassName}
      {...props}
    >
      <BaseCheckbox.Indicator
        data-slot="checkbox-indicator"
        className="inline-flex items-center justify-center text-current data-[unchecked]:hidden"
      >
        {indeterminate ? (
          <IconMinus
            data-slot="icon"
            aria-hidden="true"
            className="checkbox-icon"
            stroke={2.5}
          />
        ) : (
          <IconCheck
            data-slot="icon"
            aria-hidden="true"
            className="checkbox-icon"
            stroke={2.5}
          />
        )}
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );

  if (!label && !description && !error) {
    return checkboxControl;
  }

  return (
    <div
      data-slot="checkbox-field"
      data-size={size}
      data-color={color}
      className={joinClasses("flex flex-col gap-1", SIZE_CLASSES[size], containerClassName)}
    >
      <label
        className={joinClasses(
          "inline-flex items-start gap-2.5 select-none",
          props.disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer",
        )}
      >
        <span className="mt-0.5 inline-flex">{checkboxControl}</span>
        {(label || description) && (
          <span className="flex flex-col gap-0.5">
            {label ? (
              <span
                data-slot="label"
                className="checkbox-label font-medium text-foreground"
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
                className="checkbox-description text-(--bk-muted-foreground)"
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
          className="checkbox-description text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

Checkbox.displayName = "Checkbox";
