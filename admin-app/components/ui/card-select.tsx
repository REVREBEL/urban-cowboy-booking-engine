"use client";

import * as React from "react";
import { Check, AlertCircle, HelpCircle } from "lucide-react";
import { cn } from "../../lib/utils.ts";
import {
  resolveDisplayLabel,
  isReferenceSelectableForNewWrite,
  NAME_UNAVAILABLE_LABEL,
  type ReferenceDomain,
  type ReferenceEntry,
  type ScopedReferenceStore,
} from "../../lib/display-resolver.ts";

export interface CardSelectOption {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly badge?: string;
  readonly disabled?: boolean;
  readonly metadata?: Record<string, unknown>;
}

export interface CardSelectProps {
  readonly name?: string;
  readonly value?: string | null;
  readonly onChange?: (value: string) => void;
  readonly options: readonly (string | CardSelectOption)[];
  readonly domain?: ReferenceDomain | string;
  readonly customDictionary?: Record<string, string | ReferenceEntry>;
  readonly store?: ScopedReferenceStore;
  readonly tenantId?: string;
  readonly label?: string;
  readonly error?: string | null;
  readonly helperText?: string;
  readonly isLoading?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
}

/**
 * Responsive Card Selection component ensuring human-readable labels and accessible keyboard navigation.
 *
 * Implements COW-145 and D07:
 * - Card title is strictly human-readable or "Name unavailable".
 * - Raw database IDs are NEVER primary card headers.
 * - Unresolved items display "Name unavailable" with raw ID in secondary metadata badge.
 * - Legacy unresolved references remain viewable if already selected, but are prevented from new selection.
 * - Retains raw ID internally as the selected value.
 * - Accessible radio group semantics with roving tabIndex and arrow-key navigation.
 */
export function CardSelect({
  name,
  value,
  onChange,
  options,
  domain = "general",
  customDictionary,
  store,
  tenantId,
  label,
  error,
  helperText,
  isLoading = false,
  disabled = false,
  className,
}: CardSelectProps) {
  const groupId = React.useId();
  const hasError = Boolean(error);
  const cardRefs = React.useRef<(HTMLDivElement | null)[]>([]);

  const resolvedCards = React.useMemo(() => {
    return options.map((opt) => {
      const rawId = typeof opt === "string" ? opt : opt.id;
      const explicitTitle = typeof opt === "string" ? undefined : opt.title;
      const explicitDesc = typeof opt === "string" ? undefined : opt.description;
      const explicitBadge = typeof opt === "string" ? undefined : opt.badge;
      const isDisabled = typeof opt === "string" ? false : Boolean(opt.disabled);
      const extraMetadata = typeof opt === "string" ? undefined : opt.metadata;

      if (explicitTitle && domain === "general" && !tenantId && !store) {
        return {
          id: rawId,
          title: explicitTitle,
          description: explicitDesc,
          badge: explicitBadge,
          isUnavailable: false,
          disabled: isDisabled,
          metadata: extraMetadata,
        };
      }

      const resolved = resolveDisplayLabel(rawId, domain, {
        store,
        tenantId,
        customDictionary,
      });

      // Per D07: Unresolved references remain viewable for reconciliation,
      // but cannot be selected for writes (always disabled).
      const itemDisabled = isDisabled || !isReferenceSelectableForNewWrite(resolved);

      return {
        id: rawId,
        title: resolved.label,
        description: explicitDesc ?? resolved.description,
        badge: resolved.isUnavailable
          ? `Raw key: ${rawId}`
          : explicitBadge,
        isUnavailable: resolved.isUnavailable,
        disabled: itemDisabled,
        metadata: { ...resolved.metadata, ...extraMetadata },
      };
    });
  }, [options, domain, customDictionary, store, tenantId, value]);

  // Indices of all enabled options
  const enabledIndices = React.useMemo(() => {
    return resolvedCards
      .map((card, idx) => (!disabled && !card.disabled ? idx : -1))
      .filter((idx) => idx !== -1);
  }, [resolvedCards, disabled]);

  // Selected index if enabled
  const selectedIndex = React.useMemo(() => {
    return resolvedCards.findIndex(
      (card) => card.id === value && !disabled && !card.disabled,
    );
  }, [resolvedCards, value, disabled]);

  // Roving tabIndex target: selected option if enabled, else first enabled option, else -1
  const activeTabIndex =
    selectedIndex !== -1
      ? selectedIndex
      : (enabledIndices[0] ?? -1);

  const focusAndSelectIndex = (targetIdx: number) => {
    const targetCard = resolvedCards[targetIdx];
    if (targetCard && !disabled && !targetCard.disabled) {
      onChange?.(targetCard.id);
      cardRefs.current[targetIdx]?.focus();
    }
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    currentIndex: number,
  ) => {
    if (disabled || enabledIndices.length === 0) return;

    const currentPosInEnabled = enabledIndices.indexOf(currentIndex);

    switch (e.key) {
      case "ArrowDown":
      case "ArrowRight": {
        e.preventDefault();
        const nextPos =
          currentPosInEnabled === -1 || currentPosInEnabled === enabledIndices.length - 1
            ? 0
            : currentPosInEnabled + 1;
        focusAndSelectIndex(enabledIndices[nextPos]);
        break;
      }

      case "ArrowUp":
      case "ArrowLeft": {
        e.preventDefault();
        const prevPos =
          currentPosInEnabled <= 0
            ? enabledIndices.length - 1
            : currentPosInEnabled - 1;
        focusAndSelectIndex(enabledIndices[prevPos]);
        break;
      }

      case "Home": {
        e.preventDefault();
        focusAndSelectIndex(enabledIndices[0]);
        break;
      }

      case "End": {
        e.preventDefault();
        focusAndSelectIndex(enabledIndices[enabledIndices.length - 1]);
        break;
      }

      case " ":
      case "Enter": {
        e.preventDefault();
        const targetCard = resolvedCards[currentIndex];
        if (targetCard && !disabled && !targetCard.disabled) {
          onChange?.(targetCard.id);
        }
        break;
      }

      default:
        break;
    }
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-busy="true"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 animate-pulse"
      >
        <span className="sr-only">Loading selection cards...</span>
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="h-24 rounded-lg border border-border/50 bg-muted/30 p-3"
          />
        ))}
      </div>
    );
  }

  if (resolvedCards.length === 0) {
    return (
      <div
        role="status"
        className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground"
      >
        No selectable cards available.
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      {label ? (
        <span id={`${groupId}-label`} className="text-sm font-medium text-foreground">
          {label}
        </span>
      ) : null}

      <div
        role="radiogroup"
        aria-labelledby={label ? `${groupId}-label` : undefined}
        aria-invalid={hasError ? "true" : undefined}
        aria-describedby={
          error ? `${groupId}-error` : helperText ? `${groupId}-helper` : undefined
        }
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {resolvedCards.map((card, index) => {
          const isSelected = value === card.id;
          const isItemDisabled = disabled || card.disabled;
          // Roving tabindex: exactly one item has tabIndex=0 when options exist
          const tabIndex = isItemDisabled ? -1 : index === activeTabIndex ? 0 : -1;

          return (
            <div
              key={card.id}
              ref={(el) => {
                cardRefs.current[index] = el;
              }}
              role="radio"
              aria-checked={isSelected}
              aria-disabled={isItemDisabled ? "true" : undefined}
              tabIndex={tabIndex}
              onClick={() => {
                if (!isItemDisabled && onChange) {
                  onChange(card.id);
                }
              }}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                "group relative flex flex-col justify-between rounded-lg border p-3.5 text-left transition-all outline-none cursor-pointer",
                "hover:border-foreground/40 hover:bg-muted/10",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                isSelected
                  ? "border-primary bg-primary/5 shadow-xs"
                  : "border-border bg-card",
                isItemDisabled && "cursor-not-allowed opacity-50 hover:border-border hover:bg-card",
                card.isUnavailable && "border-dashed border-amber-500/40 bg-amber-500/5",
              )}
            >
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {card.isUnavailable ? (
                      <HelpCircle
                        className="h-3.5 w-3.5 text-amber-500 shrink-0"
                        aria-hidden="true"
                      />
                    ) : null}
                    <h4
                      className={cn(
                        "text-sm font-medium",
                        card.isUnavailable
                          ? "text-amber-600 dark:text-amber-400 font-semibold"
                          : "text-foreground",
                      )}
                    >
                      {card.title}
                    </h4>
                  </div>

                  <div
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-muted-foreground/30",
                    )}
                  >
                    {isSelected ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
                  </div>
                </div>

                {card.description ? (
                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                    {card.description}
                  </p>
                ) : null}
              </div>

              {card.badge ? (
                <div className="mt-3 flex items-center gap-1">
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px]",
                      card.isUnavailable
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {card.badge}
                  </span>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {error ? (
        <p
          id={`${groupId}-error`}
          role="alert"
          className="flex items-center gap-1 text-xs font-medium text-destructive"
        >
          <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : helperText ? (
        <p id={`${groupId}-helper`} className="text-xs text-muted-foreground">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
