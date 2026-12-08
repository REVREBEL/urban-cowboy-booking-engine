import React from "react";

export type FormLabelProps = Omit<
  React.LabelHTMLAttributes<HTMLLabelElement>,
  "htmlFor"
> & {
  htmlFor: string;
  required?: boolean;
};

export const FormLabel = React.forwardRef<HTMLLabelElement, FormLabelProps>(
  ({ required, className = "", htmlFor, children, ...props }, ref) => (
    <label
      ref={ref}
      htmlFor={htmlFor}
      className={`ap-form-label ${className}`.trim()}
      {...props}
    >
      {children}
      {required ? <span aria-hidden="true"> *</span> : null}
      {required ? <span className="sr-only"> (required)</span> : null}
    </label>
  ),
);
FormLabel.displayName = "FormLabel";

export type NormalFormFieldProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "id"
> & {
  id: string;
  label: React.ReactNode;
  helperText?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
};

export const NormalFormField = React.forwardRef<
  HTMLInputElement,
  NormalFormFieldProps
>(
  (
    { id, label, helperText, error, required, className = "", ...inputProps },
    ref,
  ) => {
    const helperId = helperText ? `${id}-helper` : undefined;
    const errorId = error ? `${id}-error` : undefined;
    const describedBy =
      [helperId, errorId, inputProps["aria-describedby"]]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <div className={`ap-form-field ${className}`.trim()}>
        <FormLabel htmlFor={id} required={required}>
          {label}
        </FormLabel>
        <input
          {...inputProps}
          ref={ref}
          id={id}
          required={required}
          aria-invalid={error ? true : inputProps["aria-invalid"]}
          aria-describedby={describedBy}
          className="ap-form-control"
        />
        {helperText ? (
          <p id={helperId} className="ap-form-helper">
            {helperText}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="ap-form-error">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);
NormalFormField.displayName = "NormalFormField";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type DropdownFormFieldProps = Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  "id" | "children"
> & {
  id: string;
  label: React.ReactNode;
  options: readonly SelectOption[];
  placeholder?: string;
  helperText?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
};

export const DropdownFormField = React.forwardRef<
  HTMLSelectElement,
  DropdownFormFieldProps
>(
  (
    {
      id,
      label,
      options,
      placeholder,
      helperText,
      error,
      required,
      className = "",
      ...selectProps
    },
    ref,
  ) => {
    const helperId = helperText ? `${id}-helper` : undefined;
    const errorId = error ? `${id}-error` : undefined;
    const describedBy =
      [helperId, errorId, selectProps["aria-describedby"]]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <div className={`ap-form-field ${className}`.trim()}>
        <FormLabel htmlFor={id} required={required}>
          {label}
        </FormLabel>
        <select
          {...selectProps}
          ref={ref}
          id={id}
          required={required}
          aria-invalid={error ? true : selectProps["aria-invalid"]}
          aria-describedby={describedBy}
          className="ap-form-control"
        >
          {placeholder ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option
              key={option.value}
              value={option.value}
              disabled={option.disabled}
            >
              {option.label}
            </option>
          ))}
        </select>
        {helperText ? (
          <p id={helperId} className="ap-form-helper">
            {helperText}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="ap-form-error">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);
DropdownFormField.displayName = "DropdownFormField";

export type TermsAcceptanceProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "id"
> & {
  id?: string;
  /** Required: a real policy destination. A missing URL must not render "#". */
  termsHref: string;
  /** Required: a real policy destination. A missing URL must not render "#". */
  privacyHref: string;
  termsLabel?: React.ReactNode;
  privacyLabel?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
};

export const TermsAcceptance = React.forwardRef<
  HTMLInputElement,
  TermsAcceptanceProps
>(
  (
    {
      id,
      termsHref,
      privacyHref,
      termsLabel = "Terms of Service",
      privacyLabel = "Privacy Policy",
      error,
      required = true,
      className = "",
      ...inputProps
    },
    ref,
  ) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = error ? `${inputId}-error` : undefined;
    const describedBy =
      [errorId, inputProps["aria-describedby"]].filter(Boolean).join(" ") ||
      undefined;
    return (
      <div className={`ap-form-field ${className}`.trim()}>
        <div className="ap-form-terms">
          <input
            {...inputProps}
            ref={ref}
            type="checkbox"
            id={inputId}
            required={required}
            aria-invalid={error ? true : inputProps["aria-invalid"]}
            aria-describedby={describedBy}
            className="ap-form-terms__control"
          />
          <label htmlFor={inputId} className="ap-form-terms__text">
            I agree to the <a href={termsHref}>{termsLabel}</a> and the{" "}
            <a href={privacyHref}>{privacyLabel}</a>.
          </label>
        </div>
        {error ? (
          <p id={errorId} role="alert" className="ap-form-error">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);
TermsAcceptance.displayName = "TermsAcceptance";
