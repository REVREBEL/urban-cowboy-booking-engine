"use client";

import * as React from "react";
import { ChevronDown, AlertCircle } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import {
  resolveDisplayLabel,
  isReferenceSelectableForNewWrite,
  NAME_UNAVAILABLE_LABEL,
  type ReferenceDomain,
  type ReferenceEntry,
  type ScopedReferenceStore,
} from "../../lib/display-resolver.ts";

export interface HumanSelectOption {
  readonly value: string;
  readonly label?: string;
  readonly description?: string;
  readonly disabled?: boolean;
}

export interface HumanSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "children"> {
  readonly domain?: ReferenceDomain | string;
  readonly options: readonly (string | HumanSelectOption)[];
  readonly customDictionary?: Record<string, string | ReferenceEntry>;
  readonly store?: ScopedReferenceStore;
  readonly tenantId?: string;
  readonly placeholder?: string;
  readonly isLoading?: boolean;
  readonly error?: string | null;
  readonly helperText?: string;
}

/**
 * Accessible Select component that enforces human-readable primary labels.
 *
 * Implements COW-145 and D07:
 * - Primary option label is ALWAYS human-readable or "Name unavailable".
 * - Raw IDs are NEVER displayed as primary labels.
 * - Underlying value retains the raw ID internally.
 * - Unresolved keys are explicitly flagged as "Name unavailable" with raw key in secondary text.
 */
export const HumanSelect = React.forwardRef<HTMLSelectElement, HumanSelectProps>(
  (
    {
      className,
      domain = "general",
      options,
      customDictionary,
      store,
      tenantId,
      placeholder = "Select an option...",
      isLoading = false,
      error,
      helperText,
      disabled,
      value,
      id: customId,
      ...props
    },
    ref,
  ) => {
    const generatedId = React.useId();
    const id = customId ?? generatedId;
    const hasError = Boolean(error);

    // Resolve all options to guarantee human-readable labels
    const resolvedOptions = React.useMemo(() => {
      return options.map((opt) => {
        const rawValue = typeof opt === "string" ? opt : opt.value;
        const explicitLabel = typeof opt === "string" ? undefined : opt.label;
        const isDisabled = typeof opt === "string" ? false : Boolean(opt.disabled);

        if (explicitLabel && domain === "general" && !tenantId && !store) {
          return {
            value: rawValue,
            label: explicitLabel,
            isUnavailable: false,
            disabled: isDisabled,
          };
        }

        const resolved = resolveDisplayLabel(rawValue, domain, {
          store,
          tenantId,
          customDictionary,
        });

        // If unavailable, primary label is strictly "Name unavailable" and raw key is secondary.
        // Per D07: Unresolved options cannot be selected for new writes.
        const displayLabel = resolved.isUnavailable
          ? `${NAME_UNAVAILABLE_LABEL} (${rawValue})`
          : resolved.label;

        return {
          value: rawValue,
          label: displayLabel,
          isUnavailable: resolved.isUnavailable,
          disabled: isDisabled || !isReferenceSelectableForNewWrite(resolved),
        };
      });
    }, [options, domain, customDictionary, store, tenantId]);

    if (isLoading) {
      return (
        <div
          role="status"
          aria-busy="true"
          className={cn(
            "flex h-9 w-full items-center justify-between rounded-md border border-input bg-muted/40 px-3 py-1 text-sm text-muted-foreground animate-pulse",
            className,
          )}
        >
          <span>Loading options...</span>
        </div>
      );
    }

    if (resolvedOptions.length === 0) {
      return (
        <div
          role="status"
          className={cn(
            "flex h-9 w-full items-center justify-between rounded-md border border-dashed border-input bg-muted/20 px-3 py-1 text-xs text-muted-foreground",
            className,
          )}
        >
          <span>No options available</span>
        </div>
      );
    }

    return (
      <div className="relative w-full">
        <select
          ref={ref}
          id={id}
          value={value}
          disabled={disabled || isLoading}
          aria-invalid={hasError ? "true" : undefined}
          aria-describedby={
            error ? `${id}-error` : helperText ? `${id}-helper` : undefined
          }
          className={cn(
            "flex h-9 w-full appearance-none items-center justify-between rounded-md border border-input bg-background px-3 py-1.5 pr-8 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
            hasError && "border-destructive focus-visible:ring-destructive",
            className,
          )}
          {...props}
        >
          {placeholder ? (
            <option value="" disabled hidden={Boolean(value)}>
              {placeholder}
            </option>
          ) : null}

          {resolvedOptions.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              disabled={opt.disabled || opt.isUnavailable}
              className={opt.isUnavailable ? "text-muted-foreground italic" : "text-foreground"}
            >
              {opt.label}
            </option>
          ))}
        </select>

        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-muted-foreground"
          aria-hidden="true"
        />

        {error ? (
          <p
            id={`${id}-error`}
            role="alert"
            className="mt-1 flex items-center gap-1 text-xs font-medium text-destructive"
          >
            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : helperText ? (
          <p id={`${id}-helper`} className="mt-1 text-xs text-muted-foreground">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  },
);
HumanSelect.displayName = "HumanSelect";
