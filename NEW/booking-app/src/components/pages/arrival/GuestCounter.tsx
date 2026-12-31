import { forwardRef, useId, type HTMLAttributes } from "react";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { IconButton } from "@primitives";
import { cn } from "@lib/utils";

export interface GuestCounterProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  label: string;
  description?: string;
  value: number;
  min?: number;
  max?: number;
  size?: "small" | "standard";
  variant?: "standard" | "on-photo";
  onChange: (value: number) => void;
}

/** Inline guest count using shared circular IconButton primitives with explicit bounds. */
export const GuestCounter = forwardRef<HTMLDivElement, GuestCounterProps>(function GuestCounter(
  {
    label,
    description,
    value,
    min = 0,
    max = Infinity,
    size = "standard",
    variant = "standard",
    onChange,
    className,
    ...props
  },
  ref,
) {
  const id = useId();
  const onPhoto = variant === "on-photo";

  return (
    <div
      ref={ref}
      role="group"
      aria-labelledby={id}
      className={cn(
        "flex items-center justify-between gap-3",
        size === "small" ? "py-2" : "py-3",
        onPhoto && "text-paper",
        className,
      )}
      {...props}
    >
      <div className="min-w-0">
        <p id={id} className="font-label text-sm uppercase">
          {label}
        </p>
        {description ? (
          <p
            className={cn(
              "font-body text-xs",
              onPhoto ? "text-paper/80" : "text-muted-foreground",
            )}
          >
            {description}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <IconButton
          type="button"
          rounded
          size="xs"
          variant={onPhoto ? "translucent" : "outline"}
          color={onPhoto ? "light" : "dark"}
          borderIntent={onPhoto ? "background" : "faded"}
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          icon={<IconMinus className="size-4" />}
          onClick={() => onChange(Math.max(min, value - 1))}
        />
        <output
          className="w-6 text-center font-number text-base tabular-nums"
          aria-live="polite"
          aria-label={`${label} count`}
        >
          {value}
        </output>
        <IconButton
          type="button"
          rounded
          size="xs"
          variant={onPhoto ? "translucent" : "outline"}
          color={onPhoto ? "light" : "dark"}
          borderIntent={onPhoto ? "background" : "faded"}
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={value >= max}
          icon={<IconPlus className="size-4" />}
          onClick={() => onChange(Math.min(max, value + 1))}
        />
      </div>
    </div>
  );
});
