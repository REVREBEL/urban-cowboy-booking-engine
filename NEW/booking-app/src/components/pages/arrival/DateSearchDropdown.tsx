import { useEffect, useRef, type RefObject } from "react";
import { IconX } from "@tabler/icons-react";
import { Button, IconButton } from "@primitives";
import { InlineDateRangePicker, type DailyRate } from "./InlineDateRangePicker";

const QUICK_DATE_RANGES = [
  ["Fall Foliage (Oct 14–17)", "2026-10-14", "2026-10-17"],
  ["Summer Solstice (Jun 2–5)", "2027-06-02", "2027-06-05"],
  ["Cozy Fireside Weekend (Nov 5–8)", "2026-11-05", "2026-11-08"],
] as const;

export interface DateSearchDropdownProps {
  variant?: "confirm" | "external-actions";
  checkIn: string;
  checkOut: string;
  dailyRates: Record<string, DailyRate>;
  showQuickSelect?: boolean;
  onChange: (checkIn: string, checkOut: string) => void;
  onClose: () => void;
  onVisibleRangeChange: (startDate: string, endDate: string) => void;
  triggerRef?: RefObject<HTMLElement | null>;
}

export function DateSearchDropdown({
  variant = "confirm",
  checkIn,
  checkOut,
  dailyRates,
  showQuickSelect = true,
  onChange,
  onClose,
  onVisibleRangeChange,
  triggerRef: externalTriggerRef,
}: DateSearchDropdownProps) {
  const hasCompleteRange = Boolean(checkIn && checkOut && checkOut > checkIn);
  const dialogRef = useRef<HTMLDivElement>(null);
  const internalTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (externalTriggerRef?.current) {
      internalTriggerRef.current = externalTriggerRef.current;
    } else {
      internalTriggerRef.current =
        document.querySelector<HTMLElement>('button[aria-expanded="true"]') ||
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }

    dialogRef.current?.focus();
  }, [externalTriggerRef]);

  const handleDismiss = () => {
    onClose();
    if (internalTriggerRef.current?.isConnected) {
      internalTriggerRef.current.focus();
    }
  };

  useEffect(() => {
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      const active = document.activeElement;
      const isInside =
        active instanceof HTMLElement &&
        (dialogRef.current?.contains(active) || active === dialogRef.current);
      if (isInside && internalTriggerRef.current?.isConnected) {
        internalTriggerRef.current.focus();
      }
    };

    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleDocumentKeyDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Select dates of stay"
      className="w-full rounded-3xl border-(length:--bk-button-border-width) border-(--bk-border) bg-card p-4 text-card-foreground shadow-2xl focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between border-b border-(--bk-border)/40 pb-3 text-left">
        <span className="font-number text-sm font-bold uppercase tracking-widest text-card-foreground">
          Select dates of stay
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="transparent"
            color="smoke"
            size="xs"
            className="font-normal underline underline-offset-4"
            disabled={!checkIn && !checkOut}
            onClick={() => onChange("", "")}
          >
            Clear
          </Button>
          <IconButton
            type="button"
            rounded
            aria-label="Close date picker"
            variant="transparent"
            color="smoke"
            size="xs"
            icon={<IconX className="size-4" />}
            onClick={handleDismiss}
          />
        </div>
      </div>

      <InlineDateRangePicker
        checkIn={checkIn}
        checkOut={checkOut}
        onChange={onChange}
        dailyRates={dailyRates}
        onVisibleRangeChange={onVisibleRangeChange}
      />

      {(showQuickSelect || variant === "confirm") && (
        <div className="mt-4 flex flex-col gap-4 border-t border-(--bk-border)/30 pt-4 text-left sm:flex-row sm:items-end sm:justify-between">
          {showQuickSelect && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-number text-xxs font-bold uppercase tracking-widest text-card-foreground/65">
                Quick Select
              </span>
              <div className="flex flex-wrap gap-2">
                {QUICK_DATE_RANGES.map(([rangeLabel, rangeCheckIn, rangeCheckOut]) => (
                  <Button
                    key={rangeLabel}
                    type="button"
                    variant="outline"
                    color="dark"
                    size="xs"
                    rounded
                    className="normal-case!"
                    onClick={() => onChange(rangeCheckIn, rangeCheckOut)}
                  >
                    {rangeLabel}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {variant === "confirm" && (
            <Button
              type="button"
              disabled={!hasCompleteRange}
              onClick={handleDismiss}
              variant="filled"
              color="cowboy-umber"
              size="sm"
              rounded
              className="self-end sm:shrink-0"
            >
              Confirm dates
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
