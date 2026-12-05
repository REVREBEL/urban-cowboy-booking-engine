import { forwardRef, useId, type HTMLAttributes } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "../../ui/Button";
import { cn } from "../../../lib/utils";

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

/** Inline guest count using the shared circular action buttons, with explicit count bounds. */
export const GuestCounter = forwardRef<HTMLDivElement, GuestCounterProps>(function GuestCounter(
  { label, description, value, min = 0, max = Infinity, size = "standard", variant = "standard", onChange, className, ...props }, ref,
) {
  const id = useId();
  return (
    <div ref={ref} role="group" aria-labelledby={id} className={cn("flex items-center justify-between gap-3", size === "small" ? "py-2" : "py-3", variant === "on-photo" && "text-paper", className)} {...props}>
      <div className="min-w-0">
        <p id={id} className="font-label text-sm uppercase">{label}</p>
        {description && <p className={cn("font-body text-xs", variant === "on-photo" ? "text-paper/80" : "text-input-foreground/80")}>{description}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" iconOnly icon={<Minus className="size-4" />} variant={variant === "on-photo" ? "translucent" : "outline"} colorScheme={variant === "on-photo" ? "light" : "dark"} borderColor={variant === "on-photo" ? "background" : "faded"} size="xsmall"
          aria-label={`Decrease ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} />
        <output className="w-6 text-center font-number text-base tabular-nums" aria-live="polite" aria-label={`${label} count`}>{value}</output>
        <Button type="button" iconOnly icon={<Plus className="size-4" />} variant={variant === "on-photo" ? "translucent" : "outline"} colorScheme={variant === "on-photo" ? "light" : "dark"} borderColor={variant === "on-photo" ? "background" : "faded"} size="xsmall"
          aria-label={`Increase ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} />
      </div>
    </div>
  );
});