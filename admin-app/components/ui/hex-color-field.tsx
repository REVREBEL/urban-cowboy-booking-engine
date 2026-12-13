"use client";

import * as React from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import {
  validateHexColor,
  normalizeUppercaseHex,
  isValidHex,
} from "../../lib/color-hex.ts";

export interface HexColorFieldProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  readonly value?: string;
  readonly onChange?: (normalizedValue: string) => void;
  /**
   * Notifies parent/form whether the current field value is valid or in error,
   * enabling submit blocking when visible input is invalid.
   */
  readonly onValidationChange?: (isValid: boolean, error: string | null) => void;
  readonly label?: string;
  readonly error?: string | null;
  readonly helperText?: string;
  readonly required?: boolean;
  readonly id?: string;
}

/**
 * Specialized Form Control for Hexadecimal Color inputs.
 *
 * Implements architectural decision D03:
 * "Normalize trim + uppercase #RRGGBB before writes; DDL already enforces uppercase."
 *
 * Enforces uppercase 6-digit HEX format, provides live swatch preview, displays field errors,
 * maintains separate editable text while typing, and prevents stale valid submissions when input is invalid.
 */
export const HexColorField = React.forwardRef<HTMLInputElement, HexColorFieldProps>(
  (
    {
      className,
      value = "",
      onChange,
      onValidationChange,
      label,
      error: externalError,
      helperText,
      required,
      id: customId,
      disabled,
      onFocus: externalOnFocus,
      onBlur: externalOnBlur,
      ...restProps
    },
    ref,
  ) => {
    const generatedId = React.useId();
    const id = customId ?? generatedId;

    const [localValue, setLocalValue] = React.useState(value);
    const [localError, setLocalError] = React.useState<string | null>(null);
    const isFocusedRef = React.useRef(false);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const lastEmitted = React.useRef<string | null>(null);
    const emit = (normalized: string) => { lastEmitted.current = normalized; onChange?.(normalized); };

    React.useImperativeHandle(ref, () => inputRef.current!);

    // Preserve in-progress typing when the parent echoes our own change.
    // A genuine external update is authoritative, even while focused.
    React.useEffect(() => {
      const echo = lastEmitted.current === value;
      lastEmitted.current = null;
      const visible = echo && isFocusedRef.current ? localValue : value;
      if (!echo || !isFocusedRef.current) setLocalValue(value);
      const result = visible.trim() ? validateHexColor(visible) : {isValid: !required,error: required ? "Color hex code is required." : undefined, normalized: ""};
      const message = result.isValid ? null : result.error ?? "Invalid hex code";
      setLocalError(message);
      inputRef.current?.setCustomValidity(message ?? "");
      onValidationChange?.(result.isValid, message);
      if (!echo && result.isValid && result.normalized !== undefined && result.normalized !== value) emit(result.normalized);
    }, [value, required]);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = true;
      externalOnFocus?.(e);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      setLocalValue(raw);

      if (!raw.trim()) {
        if (required) {
          const err = "Color hex code is required.";
          setLocalError(err);
          onValidationChange?.(false, err);
          inputRef.current?.setCustomValidity(err);
          emit("");
        } else {
          setLocalError(null);
          onValidationChange?.(true, null);
          inputRef.current?.setCustomValidity("");
          emit("");
        }
        return;
      }

      const res = validateHexColor(raw);
      if (res.isValid && res.normalized) {
        setLocalError(null);
        onValidationChange?.(true, null);
        inputRef.current?.setCustomValidity("");
        // Immediately notify parent with canonical #RRGGBB value so keyboard
        // Enter submissions without blur carry the normalized color.
        emit(res.normalized);
      } else {
        const err = res.error ?? "Invalid hex code";
        setLocalError(err);
        onValidationChange?.(false, err);
        inputRef.current?.setCustomValidity(err);
        // Invalidate parent state so stale previous valid color is not submitted
        emit("");
      }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = false;
      externalOnBlur?.(e);

      if (!localValue.trim()) {
        if (required) {
          const err = "Color hex code is required.";
          setLocalError(err);
          onValidationChange?.(false, err);
          inputRef.current?.setCustomValidity(err);
          emit("");
        } else {
          setLocalError(null);
          onValidationChange?.(true, null);
          inputRef.current?.setCustomValidity("");
          emit("");
        }
        return;
      }

      try {
        const normalized = normalizeUppercaseHex(localValue);
        setLocalValue(normalized);
        setLocalError(null);
        onValidationChange?.(true, null);
        inputRef.current?.setCustomValidity("");
        emit(normalized);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Invalid hex color format (e.g. #FFFFFF).";
        setLocalError(message);
        onValidationChange?.(false, message);
        inputRef.current?.setCustomValidity(message);
        emit("");
      }
    };

    const displayError = externalError ?? localError;
    const hasValidColor = isValidHex(localValue);
    const swatchBackground = hasValidColor
      ? localValue.startsWith("#")
        ? localValue
        : `#${localValue}`
      : "transparent";

    return (
      <div className={cn("space-y-1.5", className)}>
        {label ? (
          <label
            htmlFor={id}
            className="text-sm font-medium leading-none text-foreground flex items-center gap-1"
          >
            {label}
            {required ? (
              <span className="text-destructive ml-0.5" aria-hidden="true">
                *
              </span>
            ) : null}
          </label>
        ) : null}

        <div className="relative flex items-center">
          <div
            aria-hidden="true"
            data-testid="hex-swatch"
            className="absolute left-2.5 h-4 w-4 rounded border border-border shadow-2xs transition-colors"
            style={{ backgroundColor: swatchBackground }}
          />

          <input
            ref={inputRef}
            id={id}
            type="text"
            value={localValue}
            onChange={handleChange}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={disabled}
            required={required}
            placeholder="#FFFFFF"
            maxLength={32}
            aria-invalid={Boolean(displayError) ? "true" : undefined}
            aria-describedby={
              displayError ? `${id}-error` : helperText ? `${id}-helper` : undefined
            }
            className={cn(
              "flex h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 py-1 font-mono text-xs uppercase text-foreground shadow-2xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
              displayError && "border-destructive focus-visible:ring-destructive",
            )}
            {...restProps}
          />
        </div>

        {displayError ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="flex items-center gap-1 text-xs font-medium text-destructive"
          >
            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{displayError}</span>
          </p>
        ) : helperText ? (
          <p id={`${id}-helper`} className="text-xs text-muted-foreground">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
HexColorField.displayName = "HexColorField";
