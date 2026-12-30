import * as React from "react";
import {
  Controller,
  FormProvider,
  useFormContext,
  useFormState,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";
import { Label } from "@components/primitives";
import type { LabelSize } from "@components/primitives";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const Form = FormProvider;

interface FormFieldContextValue<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
> {
  name: TName;
}

const FormFieldContext = React.createContext<FormFieldContextValue | null>(null);

interface FormItemContextValue {
  id: string;
}

const FormItemContext = React.createContext<FormItemContextValue | null>(null);

export function FormField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>({ ...props }: ControllerProps<TFieldValues, TName>) {
  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  );
}

export function useFormField() {
  const fieldContext = React.useContext(FormFieldContext);
  const itemContext = React.useContext(FormItemContext);
  const { getFieldState } = useFormContext();
  const formState = useFormState({ name: fieldContext?.name });

  if (!fieldContext) {
    throw new Error("useFormField should be used within <FormField>");
  }

  const fieldState = getFieldState(fieldContext.name, formState);
  const id = itemContext?.id ?? fieldContext.name;

  return {
    id,
    name: fieldContext.name,
    formItemId: `${id}-form-item`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    ...fieldState,
  };
}

export interface FormItemProps extends React.ComponentPropsWithoutRef<"div"> {}

export function FormItem({ className, ...props }: FormItemProps) {
  const id = React.useId();
  return (
    <FormItemContext.Provider value={{ id }}>
      <div
        data-slot="form-item"
        className={joinClasses("flex w-full flex-col gap-(--bk-form-label-gap)", className)}
        {...props}
      />
    </FormItemContext.Provider>
  );
}

export interface FormLabelProps extends React.ComponentPropsWithoutRef<typeof Label> {
  size?: LabelSize;
}

export function FormLabel({ className, ...props }: FormLabelProps) {
  const { error, formItemId } = useFormField();
  return (
    <Label
      htmlFor={formItemId}
      error={Boolean(error)}
      data-slot="form-label"
      className={className}
      {...props}
    />
  );
}

export interface FormControlProps {
  children: React.ReactElement<Record<string, unknown>>;
}

export function FormControl({ children }: FormControlProps) {
  const { error, formItemId, formDescriptionId, formMessageId } = useFormField();
  const describedBy = error
    ? `${formDescriptionId} ${formMessageId}`
    : formDescriptionId;

  return React.cloneElement(children, {
    id: formItemId,
    "aria-describedby": describedBy,
    "aria-invalid": Boolean(error) || undefined,
  });
}

export interface FormDescriptionProps extends React.ComponentPropsWithoutRef<"p"> {}

export function FormDescription({ className, ...props }: FormDescriptionProps) {
  const { formDescriptionId } = useFormField();
  return (
    <p
      id={formDescriptionId}
      data-slot="form-description"
      className={joinClasses(
        "font-body text-(length:--text-xs) text-(--bk-muted-foreground)",
        className,
      )}
      {...props}
    />
  );
}

export interface FormMessageProps extends React.ComponentPropsWithoutRef<"p"> {}

export function FormMessage({ className, children, ...props }: FormMessageProps) {
  const { error, formMessageId } = useFormField();
  const body = error ? String(error.message ?? "") : children;

  if (!body) {
    return null;
  }

  return (
    <p
      id={formMessageId}
      role="alert"
      data-slot="form-message"
      className={joinClasses("font-body text-(length:--text-xs) text-destructive", className)}
      {...props}
    >
      {body}
    </p>
  );
}

export interface FormActionsProps extends React.ComponentPropsWithoutRef<"div"> {}

export function FormActions({ className, ...props }: FormActionsProps) {
  return (
    <div
      data-slot="form-actions"
      className={joinClasses(
        "flex flex-wrap items-center justify-end gap-(--bk-form-column-gap) pt-2",
        className,
      )}
      {...props}
    />
  );
}

FormField.displayName = "FormField";
FormItem.displayName = "FormItem";
FormLabel.displayName = "FormLabel";
FormControl.displayName = "FormControl";
FormDescription.displayName = "FormDescription";
FormMessage.displayName = "FormMessage";
FormActions.displayName = "FormActions";
