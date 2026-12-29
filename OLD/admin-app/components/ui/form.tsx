"use client";

import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { Slot } from "@radix-ui/react-slot";
import { AlertCircle, AlertTriangle, RefreshCw } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import { SchemaHelpTooltip } from "./schema-help.tsx";

/* ========================================================================= */
/* FORM CONTEXT & ITEM PROVIDER                                              */
/* ========================================================================= */

type FormFieldContextValue = {
  name: string;
};

const FormFieldContext = React.createContext<FormFieldContextValue>(
  {} as FormFieldContextValue,
);

type FormItemContextValue = {
  id: string;
  error?: string | null;
  descriptionId?: string;
  messageId?: string;
};

const FormItemContext = React.createContext<FormItemContextValue>(
  {} as FormItemContextValue,
);

export const useFormField = () => {
  const fieldContext = React.useContext(FormFieldContext);
  const itemContext = React.useContext(FormItemContext);

  const { id, error } = itemContext;

  return {
    id,
    name: fieldContext.name,
    formItemId: `${id}-form-item`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    error,
  };
};

/* ========================================================================= */
/* FORM COMPONENTS                                                           */
/* ========================================================================= */

export interface FormProps extends React.FormHTMLAttributes<HTMLFormElement> {
  readonly isSubmitting?: boolean;
}

export const Form = React.forwardRef<HTMLFormElement, FormProps>(
  ({ className, isSubmitting, children, ...props }, ref) => {
    return (
      <form
        ref={ref}
        aria-busy={isSubmitting ? "true" : undefined}
        className={cn("space-y-6", className)}
        {...props}
      >
        {children}
      </form>
    );
  },
);
Form.displayName = "Form";

export interface FormFieldProps {
  readonly name: string;
  readonly children: React.ReactNode;
}

export function FormField({ name, children }: FormFieldProps) {
  return (
    <FormFieldContext.Provider value={{ name }}>
      {children}
    </FormFieldContext.Provider>
  );
}

export interface FormItemProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly error?: string | null;
}

export const FormItem = React.forwardRef<HTMLDivElement, FormItemProps>(
  ({ className, error, id: customId, children, ...props }, ref) => {
    const generatedId = React.useId();
    const id = customId ?? generatedId;

    return (
      <FormItemContext.Provider
        value={{
          id,
          error,
          descriptionId: `${id}-form-item-description`,
          messageId: `${id}-form-item-message`,
        }}
      >
        <div ref={ref} className={cn("space-y-2", className)} {...props}>
          {children}
        </div>
      </FormItemContext.Provider>
    );
  },
);
FormItem.displayName = "FormItem";

export interface FormLabelProps
  extends React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> {
  readonly required?: boolean;
  readonly tooltip?: React.ReactNode;
  readonly schemaTable?: string;
  readonly schemaColumn?: string;
  readonly schemaDescription?: string;
}

export const FormLabel = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  FormLabelProps
>(
  (
    {
      className,
      required,
      tooltip,
      schemaTable,
      schemaColumn,
      schemaDescription,
      children,
      ...props
    },
    ref,
  ) => {
    const { error, formItemId } = useFormField();

    const hasSchemaHelp = schemaTable || schemaColumn || schemaDescription;

    return (
      <div className="flex items-center gap-1.5">
        <LabelPrimitive.Root
          ref={ref}
          htmlFor={formItemId}
          className={cn(
            "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
            error ? "text-destructive" : "text-foreground",
            className,
          )}
          {...props}
        >
          {children}
          {required ? (
            <span className="text-destructive ml-0.5" aria-hidden="true">
              *
            </span>
          ) : null}
          {required ? <span className="sr-only"> (required)</span> : null}
        </LabelPrimitive.Root>

        {tooltip ? (
          <span className="inline-flex shrink-0">{tooltip}</span>
        ) : hasSchemaHelp ? (
          <SchemaHelpTooltip
            tableName={schemaTable}
            column={schemaColumn}
            description={schemaDescription}
            label={typeof children === "string" ? children : undefined}
            required={required}
          />
        ) : null}
      </div>
    );
  },
);
FormLabel.displayName = "FormLabel";

export const FormControl = React.forwardRef<
  React.ElementRef<typeof Slot>,
  React.ComponentPropsWithoutRef<typeof Slot>
>(({ ...props }, ref) => {
  const { error, formItemId, formDescriptionId, formMessageId } = useFormField();

  const describedBy = error
    ? `${formDescriptionId} ${formMessageId}`
    : formDescriptionId;

  return (
    <Slot
      ref={ref}
      id={formItemId}
      aria-describedby={describedBy}
      aria-invalid={!!error}
      {...props}
    />
  );
});
FormControl.displayName = "FormControl";

export const FormDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => {
  const { formDescriptionId } = useFormField();

  return (
    <p
      ref={ref}
      id={formDescriptionId}
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
});
FormDescription.displayName = "FormDescription";

export const FormMessage = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, children, ...props }, ref) => {
  const { error, formMessageId } = useFormField();
  const body = error ? String(error) : children;

  if (!body) {
    return null;
  }

  return (
    <p
      ref={ref}
      id={formMessageId}
      role="alert"
      aria-live="polite"
      className={cn(
        "flex items-center gap-1.5 text-xs font-medium text-destructive animate-in fade-in-50",
        className,
      )}
      {...props}
    >
      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{body}</span>
    </p>
  );
});
FormMessage.displayName = "FormMessage";

/* ========================================================================= */
/* FORM LOADING & EMPTY STATES                                               */
/* ========================================================================= */

export interface FormSkeletonProps {
  readonly fields?: number;
  readonly label?: string;
  readonly className?: string;
}

/**
 * Accessible loading skeleton for forms and field groups.
 */
export function FormSkeleton({
  fields = 3,
  label = "Loading form fields...",
  className,
}: FormSkeletonProps) {
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      className={cn("space-y-4 animate-pulse", className)}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="h-4 w-28 rounded bg-muted/80" />
          <div className="h-10 w-full rounded-md border border-border/40 bg-muted/40" />
          <div className="h-3 w-44 rounded bg-muted/50" />
        </div>
      ))}
    </div>
  );
}

export interface FormEmptyStateProps {
  readonly title?: string;
  readonly message?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly className?: string;
}

/**
 * Accessible empty state for forms, selects, or choice collections.
 */
export function FormEmptyState({
  title = "No options available",
  message = "There are no selectable options found for this field.",
  actionLabel,
  onAction,
  className,
}: FormEmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center",
        className,
      )}
    >
      <AlertTriangle className="h-8 w-8 text-muted-foreground/70 mb-2" aria-hidden="true" />
      <h4 className="text-sm font-medium text-foreground">{title}</h4>
      <p className="mt-1 text-xs text-muted-foreground max-w-sm">{message}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
