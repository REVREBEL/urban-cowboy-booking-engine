import * as React from "react";
import { Button, Input, Label, Textarea } from "@components/primitives";
import type { ButtonProps, InputProps, TextareaProps } from "@components/primitives";

export type InputGroupSize = "xs" | "sm" | "default" | "md" | "lg" | "xl";

const GROUP_SIZE_CLASSES: Record<InputGroupSize, string> = {
  xs: "min-h-[calc(var(--_space-unit)*8)] rounded-input-xs text-(length:--bk-input-font-size-xs)",
  sm: "min-h-[calc(var(--_space-unit)*9)] rounded-input-sm text-(length:--bk-input-font-size-sm)",
  default:
    "min-h-(--bk-control-height) rounded-input text-(length:--bk-input-font-size)",
  md: "min-h-[calc(var(--_space-unit)*10.5)] rounded-input-md text-(length:--bk-input-font-size-md)",
  lg: "min-h-[calc(var(--_space-unit)*11.5)] rounded-input-lg text-(length:--bk-input-font-size-lg)",
  xl: "min-h-[calc(var(--_space-unit)*13)] rounded-input-xl text-(length:--bk-input-font-size-xl)",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface InputGroupProps extends React.ComponentPropsWithoutRef<"div"> {
  size?: InputGroupSize;
  rounded?: boolean;
  invalid?: boolean;
  disabled?: boolean;
}

export function InputGroup({
  size = "default",
  rounded = false,
  invalid = false,
  disabled = false,
  className,
  ...props
}: InputGroupProps) {
  return (
    <div
      role="group"
      data-slot="input-group"
      data-size={size}
      data-disabled={disabled || undefined}
      aria-invalid={invalid || undefined}
      className={joinClasses(
        "group/input-group relative flex w-full items-stretch overflow-hidden border-(length:--bk-input-border-width) border-input bg-background shadow-2xs transition-[border-color,box-shadow] duration-150 has-[input:focus-visible,textarea:focus-visible]:border-ring has-[input:focus-visible,textarea:focus-visible]:outline-2 has-[input:focus-visible,textarea:focus-visible]:outline-ring has-[input:focus-visible,textarea:focus-visible]:outline-offset-2 has-[[aria-invalid=true]]:border-destructive aria-[invalid=true]:border-destructive data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-55",
        GROUP_SIZE_CLASSES[size],
        rounded && "input-rounded",
        className,
      )}
      {...props}
    />
  );
}

export interface InputGroupAddonProps extends React.ComponentPropsWithoutRef<"div"> {
  align?: "inline-start" | "inline-end" | "block-start" | "block-end";
}

export function InputGroupAddon({
  align = "inline-start",
  className,
  ...props
}: InputGroupAddonProps) {
  return (
    <div
      data-slot="input-group-addon"
      data-align={align}
      className={joinClasses(
        "flex shrink-0 items-center gap-1.5 px-2.5 text-(--bk-muted-foreground) select-none [&_svg]:size-4 [&_svg]:shrink-0",
        align === "inline-start" && "order-first border-r border-input/60 bg-muted/40",
        align === "inline-end" && "order-last border-l border-input/60 bg-muted/40",
        align === "block-start" && "w-full border-b border-input/60 bg-muted/40 py-1.5",
        align === "block-end" && "w-full border-t border-input/60 bg-muted/40 py-1.5",
        className,
      )}
      {...props}
    />
  );
}

export interface InputGroupTextProps extends React.ComponentPropsWithoutRef<"span"> {}

export function InputGroupText({ className, ...props }: InputGroupTextProps) {
  return (
    <span
      data-slot="input-group-text"
      className={joinClasses(
        "inline-flex items-center gap-1.5 font-label text-(length:--text-xs) text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

export interface InputGroupInputProps extends Omit<InputProps, "label" | "description" | "error"> {}

export function InputGroupInput({ className, ...props }: InputGroupInputProps) {
  const resolvedClassName: InputProps["className"] =
    typeof className === "function"
      ? (state) =>
          joinClasses(
            "min-h-0 flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:outline-none",
            className(state),
          )
      : joinClasses(
          "min-h-0 flex-1 rounded-none border-0 bg-transparent shadow-none focus-visible:outline-none",
          className,
        );

  return <Input data-slot="input-group-control" className={resolvedClassName} {...props} />;
}

export interface InputGroupTextareaProps
  extends Omit<TextareaProps, "label" | "description" | "error"> {}

export function InputGroupTextarea({ className, ...props }: InputGroupTextareaProps) {
  return (
    <Textarea
      data-slot="input-group-control"
      className={joinClasses(
        "min-h-20 flex-1 resize-none rounded-none border-0 bg-transparent shadow-none focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
}

export interface InputGroupButtonProps extends ButtonProps {}

export function InputGroupButton({
  size = "xs",
  variant = "transparent",
  color = "primary",
  className,
  ...props
}: InputGroupButtonProps) {
  return (
    <Button
      size={size}
      variant={variant}
      color={color}
      className={typeof className === "function" ? (state) => joinClasses("h-full rounded-none border-0", className(state)) : joinClasses("h-full rounded-none border-0", className)}
      {...props}
    />
  );
}

export interface InputGroupFieldProps extends React.ComponentPropsWithoutRef<"div"> {
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  htmlFor?: string;
}

export function InputGroupField({
  label,
  description,
  error,
  required = false,
  htmlFor,
  className,
  children,
  ...props
}: InputGroupFieldProps) {
  return (
    <div
      data-slot="input-group-field"
      className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", className)}
      {...props}
    >
      {label ? (
        <Label htmlFor={htmlFor} required={required} error={Boolean(error)}>
          {label}
        </Label>
      ) : null}
      {children}
      {description ? (
        <p data-slot="description" className="font-body text-xs text-(--bk-muted-foreground)">
          {description}
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-slot="error" className="font-body text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

InputGroup.displayName = "InputGroup";
InputGroupAddon.displayName = "InputGroupAddon";
InputGroupText.displayName = "InputGroupText";
InputGroupInput.displayName = "InputGroupInput";
InputGroupTextarea.displayName = "InputGroupTextarea";
InputGroupButton.displayName = "InputGroupButton";
InputGroupField.displayName = "InputGroupField";
