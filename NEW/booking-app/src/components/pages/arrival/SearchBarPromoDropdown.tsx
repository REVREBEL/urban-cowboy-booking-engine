import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { IconCheck, IconLoader2, IconX } from "@tabler/icons-react";
import { Button, IconButton, Input } from "@primitives";
import { cn } from "@lib/utils";

export interface SearchBarPromoDropdownProps {
  value?: string;
  initialValue?: string;
  onChange?: (val: string) => void;
  onApply?: (val: string, signal?: AbortSignal) => Promise<void> | void;
  onClose?: () => void;
  /** Opt in when the dropdown, rather than onApply, should own successful dismissal. */
  closeOnApply?: boolean;
  className?: string;
  triggerRef?: RefObject<HTMLElement | null>;
}

interface PromoValidationResult {
  isValid: boolean;
  discountDescription?: string;
  errorMessage?: string;
}

export function SearchBarPromoDropdown({
  value: controlledValue,
  initialValue = "",
  onChange,
  onApply,
  onClose,
  closeOnApply = false,
  className,
  triggerRef: externalTriggerRef,
}: SearchBarPromoDropdownProps) {
  const [internalValue, setInternalValue] = useState<string>(initialValue);
  const [isVerifying, setIsVerifying] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<PromoValidationResult | null>(null);
  const [internallyDismissed, setInternallyDismissed] = useState(false);

  const isControlled = controlledValue !== undefined;
  const currentValue = isControlled ? controlledValue : internalValue;

  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const internalTriggerRef = useRef<HTMLElement | null>(null);
  const applyRequestRef = useRef(0);
  const applyAbortRef = useRef<AbortController | null>(null);

  const cancelPendingApply = () => {
    applyRequestRef.current += 1;
    applyAbortRef.current?.abort();
    applyAbortRef.current = null;
  };

  const focusTrigger = () => {
    const trigger = internalTriggerRef.current;
    if (trigger?.isConnected) trigger.focus();
  };

  const dismiss = () => {
    if (onClose) onClose();
    else setInternallyDismissed(true);
  };

  useEffect(() => {
    if (externalTriggerRef?.current) {
      internalTriggerRef.current = externalTriggerRef.current;
    } else {
      internalTriggerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    inputRef.current?.focus();
  }, [externalTriggerRef]);

  useEffect(() => () => cancelPendingApply(), []);

  useEffect(() => {
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();

      const active = document.activeElement;
      const focusWasInside =
        active instanceof HTMLElement &&
        (dialogRef.current?.contains(active) || active === dialogRef.current);
      const focusWasLost =
        active === document.body || active === document.documentElement || active === null;

      cancelPendingApply();
      dismiss();
      if (focusWasInside || focusWasLost) focusTrigger();
    };

    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleDocumentKeyDown, true);
    };
  }, [onClose]);

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value;
    if (!isControlled) setInternalValue(text);
    setStatusFeedback(null);
    onChange?.(text);
  };

  const handleClear = () => {
    if (!isControlled) setInternalValue("");
    setStatusFeedback(null);
    onChange?.("");
    inputRef.current?.focus();
  };

  const handleApply = async () => {
    const trimmed = currentValue.trim();
    if (!trimmed) {
      setStatusFeedback({ isValid: false, errorMessage: "Please enter a code" });
      return;
    }

    const activeBeforeApply = document.activeElement;
    const startedInsideDialog =
      activeBeforeApply instanceof HTMLElement &&
      (dialogRef.current?.contains(activeBeforeApply) || activeBeforeApply === dialogRef.current);

    const requestId = applyRequestRef.current + 1;
    applyRequestRef.current = requestId;
    applyAbortRef.current?.abort();
    const controller = new AbortController();
    applyAbortRef.current = controller;

    setIsVerifying(true);
    setStatusFeedback(null);

    try {
      if (onApply) {
        const applyResult = onApply(trimmed, controller.signal);

        if (!closeOnApply && startedInsideDialog) {
          await Promise.resolve();
          if (!dialogRef.current?.isConnected) focusTrigger();
        }

        await applyResult;
        if (controller.signal.aborted || requestId !== applyRequestRef.current) return;

        const activeAfterApply = document.activeElement;
        const focusWasLost =
          activeAfterApply === document.body ||
          activeAfterApply === document.documentElement ||
          activeAfterApply === null;
        const focusStillInside =
          activeAfterApply instanceof HTMLElement &&
          (dialogRef.current?.contains(activeAfterApply) || activeAfterApply === dialogRef.current);
        const shouldRestoreFocus = startedInsideDialog && (focusWasLost || focusStillInside);

        if (closeOnApply) {
          dismiss();
          if (shouldRestoreFocus) focusTrigger();
        }
      } else {
        // Without a live validator callback, commit the entered code so live search validates it.
        if (!isControlled) setInternalValue(trimmed);
        onChange?.(trimmed);
        setStatusFeedback({ isValid: true, discountDescription: "Code saved for search" });
        if (closeOnApply) {
          dismiss();
          if (startedInsideDialog) focusTrigger();
        }
      }
    } catch {
      if (controller.signal.aborted || requestId !== applyRequestRef.current) return;
      setStatusFeedback({ isValid: false, errorMessage: "Failed to apply code" });
    } finally {
      if (requestId === applyRequestRef.current) {
        if (applyAbortRef.current === controller) applyAbortRef.current = null;
        setIsVerifying(false);
      }
    }
  };

  if (internallyDismissed) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Promo code entry"
      className={cn(
        "relative flex w-72 max-w-full select-none flex-col gap-2 rounded-card border-(length:--bk-button-border-width) border-(--bk-border) bg-card p-6 text-card-foreground shadow-xl focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      <label
        htmlFor={inputId}
        className="font-label text-sm uppercase tracking-wider text-card-foreground"
      >
        PROMO
      </label>

      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          id={inputId}
          type="text"
          size="sm"
          value={currentValue}
          onChange={handleInputChange}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleApply();
            }
          }}
          disabled={isVerifying}
          placeholder="Promo/Group Code"
          aria-invalid={statusFeedback ? !statusFeedback.isValid : undefined}
          trailingAddon={
            isVerifying ? (
              <IconLoader2 className="size-4 animate-spin text-muted-foreground" aria-label="Verifying code" />
            ) : currentValue ? (
              <IconButton
                type="button"
                variant="transparent"
                color="dark"
                size="xs"
                aria-label="Clear promo code input"
                icon={<IconX className="size-3.5" />}
                onClick={handleClear}
              />
            ) : statusFeedback?.isValid ? (
              <IconCheck className="size-4 text-primary" aria-hidden="true" />
            ) : undefined
          }
        />

        {!isVerifying && currentValue && !statusFeedback?.isValid ? (
          <Button
            type="button"
            variant="filled"
            color="smoke"
            size="sm"
            aria-label="Apply promo code"
            onClick={() => void handleApply()}
          >
            Apply
          </Button>
        ) : null}
      </div>

      <div className="min-h-4 flex items-center" aria-live="polite">
        {statusFeedback?.errorMessage ? (
          <span className="font-body text-xs font-medium text-destructive">
            {statusFeedback.errorMessage}
          </span>
        ) : null}
        {statusFeedback?.discountDescription ? (
          <span className="font-body text-xs font-semibold text-primary">
            {statusFeedback.discountDescription}
          </span>
        ) : null}
      </div>
    </div>
  );
}
