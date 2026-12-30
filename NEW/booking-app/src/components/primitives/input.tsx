import * as React from "react";
import { Input as BaseInput } from "@base-ui/react/input";

export type InputSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<InputSize, string> = {
  xs: "min-h-[calc(var(--_space-unit)*8)] rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-[calc(var(--_space-unit)*9)] rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default:
    "min-h-(--bk-control-height) rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-[calc(var(--_space-unit)*10.5)] rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-[calc(var(--_space-unit)*11.5)] rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-[calc(var(--_space-unit)*13)] rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

const BASE_INPUT_CLASSES =
  "w-full border-(length:--bk-input-border-width) border-input bg-background px-(--bk-input-plr) py-(--bk-input-ptb) font-body leading-normal text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 placeholder:text-(--bk-muted-foreground) focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:outline-destructive file:border-0 file:bg-transparent file:font-medium file:text-sm file:text-foreground";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface InputProps extends Omit<BaseInput.Props, "size"> {
  size?: InputSize;
  rounded?: boolean;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  leadingAddon?: React.ReactNode;
  trailingAddon?: React.ReactNode;
  containerClassName?: string;
}

export function Input({
  id,
  size = "default",
  rounded = false,
  label,
  description,
  error,
  leadingAddon,
  trailingAddon,
  containerClassName,
  className,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: InputProps) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const descriptionId = description ? `${inputId}-description` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const baseControlClasses = joinClasses(
    BASE_INPUT_CLASSES,
    SIZE_CLASSES[size],
    rounded && "input-rounded",
    leadingAddon ? "pl-[calc(var(--bk-input-plr)+1.75rem)]" : undefined,
    trailingAddon ? "pr-[calc(var(--bk-input-plr)+1.75rem)]" : undefined,
  );

  const resolvedClassName: BaseInput.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseControlClasses, className(state))
      : joinClasses(baseControlClasses, className);

  const control = (
    <BaseInput
      id={inputId}
      data-slot="input"
      data-size={size}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      className={resolvedClassName}
      {...props}
    />
  );

  const controlWithAddons =
    leadingAddon || trailingAddon ? (
      <div className="relative flex w-full items-center">
        {leadingAddon ? (
          <span
            data-slot="leading-addon"
            className="pointer-events-none absolute left-(--bk-input-plr) inline-flex items-center text-(--bk-muted-foreground) [&_svg]:size-4"
          >
            {leadingAddon}
          </span>
        ) : null}
        {control}
        {trailingAddon ? (
          <span
            data-slot="trailing-addon"
            className="absolute right-(--bk-input-plr) inline-flex items-center text-(--bk-muted-foreground) [&_svg]:size-4"
          >
            {trailingAddon}
          </span>
        ) : null}
      </div>
    ) : (
      control
    );

  if (!label && !description && !error) {
    return controlWithAddons;
  }

  return (
    <div
      data-slot="input-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {label ? (
        <label
          htmlFor={inputId}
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
      {controlWithAddons}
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

Input.displayName = "Input";
