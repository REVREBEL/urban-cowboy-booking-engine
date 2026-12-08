import type { HTMLAttributes } from "react";
export function BookingCard({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <article
      className={`rounded-2xl border border-[#d8d2c7] bg-[#faf9f9] p-6 text-[#343833] shadow-[0_8px_24px_rgba(14,48,26,0.08)] ${className}`}
      {...props}
    />
  );
}
