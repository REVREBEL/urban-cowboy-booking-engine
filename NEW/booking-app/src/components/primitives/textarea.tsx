import * as React from "react";

export type TextareaSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

export type TextareaResize = "none" | "vertical" | "horizontal" | "both";

const SIZE_CLASSES: Record<TextareaSize, string> = {
  xs: "min-h-16 rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-20 rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default: "min-h-24 rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-28 rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-32 rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-36 rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

const RESIZE_CLASSES: Record<TextareaResize, string> = {
  none: "resize-none",
  vertical: "resize-y",
  horizontal: "resize-x",
  both: "resize",
};

const BASE_TEXTAREA_CLASSES =
  "w-full border-(length:--bk-input-border-width) border-input bg-background px-(--bk-input-plr) py-(--bk-input-ptb) font-body leading-relaxed text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 placeholder:text-(--bk-muted-foreground) focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:outline-destructive";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface TextareaProps extends React.ComponentProps<"textarea"> {
  size?: TextareaSize;
  resize?: TextareaResize;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  containerClassName?: string;
}

export function Textarea({
  id,
  size = "default",
  resize = "vertical",
  label,
  description,
  error,
  containerClassName,
  className,
  "aria-invalid": ariaInvalidProp,
  "aria-describedby": ariaDescribedByProp,
  ...props
}: TextareaProps) {
  const generatedId = React.useId();
  const textareaId = id ?? generatedId;
  const descriptionId = description ? `${textareaId}-description` : undefined;
  const errorId = error ? `${textareaId}-error` : undefined;
  const isInvalid = Boolean(error) || ariaInvalidProp === true || ariaInvalidProp === "true";

  const describedBy = joinClasses(ariaDescribedByProp, descriptionId, errorId) || undefined;

  const textarea = (
    <textarea
      id={textareaId}
      data-slot="textarea"
      data-size={size}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      className={joinClasses(
        BASE_TEXTAREA_CLASSES,
        SIZE_CLASSES[size],
        RESIZE_CLASSES[resize],
        className,
      )}
      {...props}
    />
  );

  if (!label && !description && !error) {
    return textarea;
  }

  return (
    <div
      data-slot="textarea-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", containerClassName)}
    >
      {label ? (
        <label
          htmlFor={textareaId}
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
      {textarea}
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

Textarea.displayName = "Textarea";
