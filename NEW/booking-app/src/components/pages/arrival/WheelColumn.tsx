import { forwardRef, useEffect, useRef, type HTMLAttributes } from "react";
import { Button } from "@primitives";
import { cn } from "@lib/utils";

export interface WheelColumnProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  label: string;
  options: readonly { value: number; label: string }[];
  value: number;
  onChange: (value: number) => void;
}

export const WheelColumn = forwardRef<HTMLDivElement, WheelColumnProps>(function WheelColumn(
  { label, options, value, onChange, className, ...props },
  ref,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = selected * (node.clientHeight / 5);
  }, [selected]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <div ref={ref} className={cn("min-w-0", className)} {...props}>
      <p className="mb-2 text-center font-label text-xs uppercase">{label}</p>
      <div
        ref={scrollRef}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={options[0]?.value}
        aria-valuemax={options[options.length - 1]?.value}
        aria-valuenow={value}
        aria-valuetext={options[selected]?.label}
        className="no-scrollbar h-60 snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-field py-24 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onKeyDown={(event) => {
          const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          const index =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? options.length - 1
                : selected + delta;
          if (delta || event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const option = options[Math.max(0, Math.min(options.length - 1, index))];
            if (option) onChange(option.value);
          }
        }}
        onScroll={() => {
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            const node = scrollRef.current;
            if (!node) return;
            const option = options[Math.round(node.scrollTop / (node.clientHeight / 5))];
            if (option) changeRef.current(option.value);
          }, 120);
        }}
      >
        {options.map((option, index) => (
          <div
            key={option.value}
            className={cn(
              "flex h-12 snap-center items-center justify-center",
              Math.abs(index - selected) > 1 && "opacity-70",
            )}
          >
            <Button
              type="button"
              tabIndex={-1}
              variant={option.value === value ? "filled" : "transparent"}
              color={option.value === value ? "alpine-linen" : "dark"}
              size="sm"
              fullWidth
              className="normal-case!"
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
});
