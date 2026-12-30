import * as React from "react";
import { IconChevronDown } from "@tabler/icons-react";

export type NativeSelectSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export interface NativeSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

const SIZE_CLASSES: Record<NativeSelectSize, string> = {
  xs: "min-h-[calc(var(--_space-unit)*8)] rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-[calc(var(--_space-unit)*9)] rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default:
    "min-h-(--bk-control-height) rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-[calc(var(--_space-unit)*10.5)] rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-[calc(var(--_space-unit)*11.5)] rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-[calc(var(--_space-unit)*13)] rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

const BASE_SELECT_CLASSES =
  "w-full appearance-none border-(length:--bk-input-border-width) border-input bg-background py-(--bk-input-ptb) pl-(--bk-input-plr) pr-[calc(var(--bk-input-plr)+1.75rem)] font-body leading-normal text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:outline-destructive";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface NativeSelectProps extends Omit<React.ComponentProps<"select">, "size"> {
  size?: NativeSelectSize;
  rounded?: boolean;
  placeholder?: string;
  options?: NativeSelectOption[];
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  containerClassName?: string;
}

export function NativeSelect({
  id,
  size = "default",
  rounded = false,
  placeholder,
  options,
  label,
  description,
  error,
  containerClassName,
  className,
  children,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: NativeSelectProps) {
  const generatedId = React.useId();
  const selectId = id ?? generatedId;
  const descriptionId = description ? `${selectId}-description` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const selectControl = (
    <div className="relative w-full">
      <select
        id={selectId}
        data-slot="native-select"
        data-size={size}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        className={joinClasses(
          BASE_SELECT_CLASSES,
          SIZE_CLASSES[size],
          rounded && "input-rounded",
          className,
        )}
        {...props}
      >
        {placeholder ? (
          <option value="" disabled={props.required}>
            {placeholder}
          </option>
        ) : null}
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      <IconChevronDown
        data-slot="icon"
        aria-hidden="true"
        className="pointer-events-none absolute right-(--bk-input-plr) top-1/2 size-4 -translate-y-1/2 text-(--bk-muted-foreground)"
      />
    </div>
  );

  if (!label && !description && !error) {
    return selectControl;
  }

  return (
    <div
      data-slot="native-select-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {label ? (
        <label
          htmlFor={selectId}
          data-slot="label"
          className="font-label text-sm font-medium text-foreground"
        >
          {label}
          {props.required ? (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {selectControl}
      {description ? (
        <p
          id={descriptionId}
          data-slot="description"
          className="font-body text-xs text-(--bk-muted-foreground)"
        >
          {description}
        </p>
      ) : null}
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

NativeSelect.displayName = "NativeSelect";
