import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { IconCheck } from "@tabler/icons-react";
import { Button, Separator } from "@primitives";
import { cn } from "@lib/utils";

export interface LocationOption {
  id: string;
  name: string;
  label: string;
}

export interface SearchBarLocationDropdownProps {
  locations?: readonly LocationOption[];
  value?: string;
  initialValue?: string;
  onChange?: (location: string) => void;
  onClose?: () => void;
  /** Focus the currently selected location when opened by an interactive trigger. */
  focusOnOpen?: boolean;
  className?: string;
}

export const DEFAULT_LOCATIONS: readonly LocationOption[] = [
  { id: "catskills", name: "CATSKILLS", label: "CATSKILLS" },
  { id: "nashville", name: "NASHVILLE", label: "NASHVILLE" },
  { id: "denver", name: "DENVER", label: "DENVER" },
];

function locationIndex(options: readonly LocationOption[], location: string): number {
  const index = options.findIndex((item) => item.name === location.toUpperCase());
  return index >= 0 ? index : 0;
}

export function SearchBarLocationDropdown({
  locations = DEFAULT_LOCATIONS,
  value: controlledValue,
  initialValue = "CATSKILLS",
  onChange,
  onClose,
  focusOnOpen = false,
  className,
}: SearchBarLocationDropdownProps) {
  const [internalValue, setInternalValue] = useState<string>(initialValue);
  const isControlled = controlledValue !== undefined;
  const activeLocation = isControlled ? controlledValue : internalValue;
  const [focusedIndex, setFocusedIndex] = useState<number>(() =>
    locationIndex(locations, activeLocation),
  );

  const headerId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setFocusedIndex(locationIndex(locations, activeLocation));
  }, [locations, activeLocation]);

  useLayoutEffect(() => {
    if (!focusOnOpen) return;
    const dropdownElement = rootRef.current;
    const index = locationIndex(locations, activeLocation);
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFocusedIndex(index);
    optionRefs.current[index]?.focus();

    return () => {
      const activeElement = document.activeElement;
      if (
        activeElement instanceof HTMLElement &&
        dropdownElement?.contains(activeElement) &&
        triggerRef.current?.isConnected
      ) {
        triggerRef.current.focus();
      }
    };
  }, [focusOnOpen]);

  const handleSelect = (locName: string) => {
    if (!isControlled) setInternalValue(locName);
    onChange?.(locName);
    onClose?.();
  };

  const focusOption = (index: number) => {
    const next = (index + locations.length) % locations.length;
    setFocusedIndex(next);
    optionRefs.current[next]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(focusedIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(focusedIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusOption(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusOption(locations.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
    }
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-labelledby={headerId}
      onKeyDown={handleKeyDown}
      className={cn(
        "relative flex w-90 max-w-full select-none flex-col gap-3 rounded-card border-(length:--bk-button-border-width) border-(--bk-border) bg-card p-6 text-card-foreground shadow-xl",
        className,
      )}
    >
      <div role="listbox" aria-labelledby={headerId} className="flex flex-col gap-2">
        <span
          id={headerId}
          className="font-label text-sm uppercase tracking-wider text-card-foreground/65"
        >
          SELECT A COWBOY
        </span>
        {locations.map((option, index) => {
          const selected = activeLocation.toUpperCase() === option.name.toUpperCase();
          return (
            <div key={option.id} className="flex flex-col gap-2">
              <Separator decorative />
              <Button
                ref={(node) => {
                  optionRefs.current[index] = node;
                }}
                type="button"
                role="option"
                tabIndex={focusedIndex === index ? 0 : -1}
                aria-selected={selected}
                variant="transparent"
                color="dark"
                size="sm"
                fullWidth
                className={cn(
                  "justify-between! border-0! px-1! font-heading text-base font-bold tracking-widest",
                  focusedIndex === index ? "bg-muted/60 opacity-100" : "opacity-90",
                )}
                trailingIcon={selected ? <IconCheck className="size-4" /> : undefined}
                onClick={() => handleSelect(option.name)}
                onFocus={() => setFocusedIndex(index)}
                onMouseEnter={() => setFocusedIndex(index)}
              >
                {option.label}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
