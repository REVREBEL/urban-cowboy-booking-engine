import type { HTMLAttributes } from "react";
export type BookingPillProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: "lake-forest" | "copper" | "oxblood" | "linen";
  variant?: "filled" | "outline";
};
export function BookingPill({
  tone = "lake-forest",
  variant = "filled",
  className = "",
  ...props
}: BookingPillProps) {
  const tones = {
    "lake-forest": "border-[#0e301a] text-[#0e301a]",
    copper: "border-[#9a5636] text-[#9a5636]",
    oxblood: "border-[#69253a] text-[#69253a]",
    linen: "border-[#ebe8e0] text-[#4e332d]",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${variant === "filled" ? `${tones[tone]} bg-current/10` : `bg-transparent ${tones[tone]}`} ${className}`}
      {...props}
    />
  );
}
