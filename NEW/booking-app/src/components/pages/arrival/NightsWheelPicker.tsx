import { forwardRef, useState, type HTMLAttributes } from "react";
import { Button } from "@primitives";
import { cn } from "@lib/utils";
import { WheelColumn } from "./WheelColumn";

export interface NightsWheelPickerProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: number;
  max: number;
  onChange: (nights: number) => void;
  size?: "small" | "standard";
}

/** Confirmed length-of-stay entry; dismissing the containing dialog does not commit a draft. */
export const NightsWheelPicker = forwardRef<HTMLDivElement, NightsWheelPickerProps>(
  function NightsWheelPicker({ value, max, onChange, size = "standard", className, ...props }, ref) {
    const [draft, setDraft] = useState(Math.max(1, Math.min(Math.max(1, max), value || 1)));
    const options = Array.from({ length: Math.max(0, max) }, (_, index) => ({
      value: index + 1,
      label: String(index + 1),
    }));

    return (
      <div
        ref={ref}
        className={cn("min-w-0 space-y-4", size === "small" ? "p-3" : "p-4", className)}
        {...props}
      >
        <WheelColumn label="Nights" options={options} value={draft} onChange={setDraft} />
        <p className="text-center font-number text-sm tabular-nums" aria-live="polite">
          {draft} {draft === 1 ? "night" : "nights"}
        </p>
        <Button
          type="button"
          variant="filled"
          color="dark"
          size="sm"
          fullWidth
          disabled={max < 1}
          onClick={() => onChange(draft)}
        >
          Select Nights
        </Button>
      </div>
    );
  },
);
