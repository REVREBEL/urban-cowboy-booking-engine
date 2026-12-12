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
 * Enforces uppercase HEX format, provides live swatch preview, and displays field errors.
 */
export const HexColorField = React.forwardRef<HTMLInputElement, HexColorFieldProps>(
  (
    {
      className,
      value = "",
      onChange,
      label,
      error: externalError,
      helperText,
      required,
      id: customId,
      disabled,
      ...props
    },
    ref,
  ) => {
    const generatedId = React.useId();
    const id = customId ?? generatedId;

    const [localValue, setLocalValue] = React.useState(value);
    const [localError, setLocalError] = React.useState<string | null>(null);

    React.useEffect(() => {
      setLocalValue(value);
    }, [value]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      setLocalValue(raw);

      if (!raw.trim()) {
        if (required) {
          setLocalError("Color hex code is required.");
        } else {
          setLocalError(null);
          onChange?.("");
        }
        return;
      }

      const res = validateHexColor(raw);
      if (res.isValid && res.normalized) {
        setLocalError(null);
        onChange?.(res.normalized);
      } else {
        setLocalError(res.error ?? "Invalid hex code");
      }
    };

    const handleBlur = () => {
      if (!localValue.trim()) {
        if (required) setLocalError("Color hex code is required.");
        return;
      }

      try {
        const normalized = normalizeUppercaseHex(localValue);
        setLocalValue(normalized);
        setLocalError(null);
        onChange?.(normalized);
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : "Invalid hex color format (e.g. #FFFFFF).",
        );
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
            className="absolute left-2.5 h-4 w-4 rounded border border-border shadow-2xs transition-colors"
            style={{ backgroundColor: swatchBackground }}
          />

          <input
            ref={ref}
            id={id}
            type="text"
            value={localValue}
            onChange={handleChange}
            onBlur={handleBlur}
            disabled={disabled}
            placeholder="#FFFFFF"
            maxLength={9}
            aria-invalid={Boolean(displayError) ? "true" : undefined}
            aria-describedby={
              displayError ? `${id}-error` : helperText ? `${id}-helper` : undefined
            }
            className={cn(
              "flex h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 py-1 font-mono text-xs uppercase text-foreground shadow-2xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
              displayError && "border-destructive focus-visible:ring-destructive",
            )}
            {...props}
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
