import type { ButtonHTMLAttributes } from "react";

type Variant = "filled" | "outline" | "transparent";
type Tone = "lake-forest" | "copper" | "oxblood" | "oxidized-teal" | "paper";
const tones: Record<Tone, string> = {
  "lake-forest": "bg-[#0e301a] text-[#ebe8e0] border-[#3e5948]",
  copper: "bg-[#9a5636] text-[#f1efe9] border-[#9a5636]",
  oxblood: "bg-[#69253a] text-[#f1efe9] border-[#69253a]",
  "oxidized-teal": "bg-[#236b7d] text-[#faf9f9] border-[#236b7d]",
  paper: "bg-[#faf9f9] text-[#343833] border-[#343833]",
};
const sizes = {
  small: "px-4 py-2 text-xs",
  default: "px-6 py-3 text-sm",
  large: "px-8 py-4 text-base",
};
export type BookingButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  tone?: Tone;
  size?: keyof typeof sizes;
};
export function BookingButton({
  variant = "filled",
  tone = "lake-forest",
  size = "default",
  className = "",
  ...props
}: BookingButtonProps) {
  const paint = tones[tone];
  const text = paint.split(" ").find((x) => x.startsWith("text-"));
  const style =
    variant === "filled"
      ? paint
      : variant === "outline"
        ? `bg-transparent border-current ${text}`
        : `bg-transparent border-transparent ${text}`;
  return (
    <button
      className={`inline-flex items-center justify-center rounded-full border font-semibold uppercase tracking-wider transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#9a5636] disabled:cursor-not-allowed disabled:opacity-50 ${sizes[size]} ${style} ${className}`}
      {...props}
    />
  );
}
