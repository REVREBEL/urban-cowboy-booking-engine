import { useEffect, useId, useRef, useState } from "react";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { IconButton, Separator, Switch } from "@primitives";
import { cn } from "@lib/utils";

export interface GuestCounts {
  adults: number;
  children: number;
  infants: number;
  accessible: boolean;
}

export interface SearchBarGuestDropdownProps {
  counts?: GuestCounts;
  initialCounts?: Partial<GuestCounts>;
  onChange?: (counts: GuestCounts) => void;
  onClose?: () => void;
  className?: string;
}

export function SearchBarGuestDropdown({
  counts: controlledCounts,
  initialCounts,
  onChange,
  onClose,
  className,
}: SearchBarGuestDropdownProps) {
  const [internalCounts, setInternalCounts] = useState<GuestCounts>({
    adults: initialCounts?.adults ?? 2,
    children: initialCounts?.children ?? 0,
    infants: initialCounts?.infants ?? 0,
    accessible: initialCounts?.accessible ?? false,
  });

  const isControlled = controlledCounts !== undefined;
  const currentCounts = isControlled ? controlledCounts : internalCounts;

  const adultId = useId();
  const childrenId = useId();
  const infantsId = useId();
  const accessibleId = useId();

  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => {
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
    };
  }, []);

  const updateCounts = (updated: GuestCounts) => {
    if (!isControlled) setInternalCounts(updated);
    onChange?.(updated);
  };

  const rows = [
    {
      id: adultId,
      label: "Adults",
      description: "Age 13+",
      value: currentCounts.adults,
      min: 1,
      max: Infinity,
      decLabel: "Decrease adult guests",
      incLabel: "Increase adult guests",
      onDelta: (delta: number) =>
        updateCounts({ ...currentCounts, adults: Math.max(1, currentCounts.adults + delta) }),
    },
    {
      id: childrenId,
      label: "Children",
      description: "Ages 4–12",
      value: currentCounts.children,
      min: 0,
      max: Infinity,
      decLabel: "Decrease child guests",
      incLabel: "Increase child guests",
      onDelta: (delta: number) =>
        updateCounts({ ...currentCounts, children: Math.max(0, currentCounts.children + delta) }),
    },
    {
      id: infantsId,
      label: "Infants",
      description: "Under 4 · in a cot",
      value: currentCounts.infants,
      min: 0,
      max: 10,
      decLabel: "Decrease infant guests",
      incLabel: "Increase infant guests",
      onDelta: (delta: number) =>
        updateCounts({
          ...currentCounts,
          infants: Math.min(10, Math.max(0, currentCounts.infants + delta)),
        }),
    },
  ] as const;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-label="Guest selection"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose?.();
        }
      }}
      className={cn(
        "relative flex w-90 max-w-full select-none flex-col gap-3 rounded-card border-(length:--bk-button-border-width) border-(--bk-border) bg-card p-6 text-card-foreground shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {rows.map((row) => (
        <div key={row.id} className="flex flex-col gap-3">
          <div className="flex items-center justify-between py-1">
            <div className="flex flex-col gap-0.5">
              <p id={row.id} className="font-label text-sm uppercase text-card-foreground">
                {row.label}
              </p>
              <p className="font-body text-xs text-card-foreground/65">{row.description}</p>
            </div>
            <div className="flex items-center gap-2">
              <IconButton
                type="button"
                rounded
                size="xs"
                variant="outline"
                color="dark"
                borderIntent="faded"
                disabled={row.value <= row.min}
                aria-label={row.decLabel}
                icon={<IconMinus className="size-3.5" />}
                onClick={() => row.onDelta(-1)}
              />
              <output
                aria-live="polite"
                className="w-8 text-center font-number text-base tabular-nums text-card-foreground"
              >
                {row.value}
              </output>
              <IconButton
                type="button"
                rounded
                size="xs"
                variant="outline"
                color="dark"
                borderIntent="faded"
                disabled={row.value >= row.max}
                aria-label={row.incLabel}
                icon={<IconPlus className="size-3.5" />}
                onClick={() => row.onDelta(1)}
              />
            </div>
          </div>
          <Separator decorative />
        </div>
      ))}

      <div className="flex items-center justify-between py-1">
        <div className="flex flex-col gap-0.5">
          <p id={accessibleId} className="font-label text-sm uppercase text-card-foreground">
            Accessible
          </p>
          <p className="font-body text-xs text-card-foreground/65">ADA Rooms</p>
        </div>
        <Switch
          size="md"
          color="primary"
          checked={currentCounts.accessible}
          aria-labelledby={accessibleId}
          onCheckedChange={(checked) => updateCounts({ ...currentCounts, accessible: checked })}
        />
      </div>
    </div>
  );
}
