import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";

import { cn } from "@/lib/utils";

export interface SwitchProps extends React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root> {
  size?: "small" | "large";
  variant?: "standard" | "on-photo";
}

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  SwitchProps
>(({ className, size = "small", variant = "standard", ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      "peer inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 shadow-sm transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
      size === "large" ? "h-8 w-12.5" : "h-5 w-9",
      variant === "on-photo"
        ? "border-paper data-[state=unchecked]:bg-transparent data-[state=checked]:bg-accent focus-visible:ring-paper focus-visible:ring-offset-smoke"
        : cn("border-transparent data-[state=checked]:bg-primary focus-visible:ring-ring focus-visible:ring-offset-background", size === "large" ? "data-[state=unchecked]:bg-smoke" : "data-[state=unchecked]:bg-input"),
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block rounded-full shadow-lg ring-0 transition-transform motion-reduce:transition-none data-[state=unchecked]:translate-x-0",
        size === "large" ? "h-7 w-7 data-[state=checked]:translate-x-4.5" : "h-4 w-4 data-[state=checked]:translate-x-4",
        variant === "on-photo" ? "bg-paper" : size === "large" ? "bg-input" : "bg-background",
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
