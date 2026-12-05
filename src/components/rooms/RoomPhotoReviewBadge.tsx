import * as React from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { GuestReviewQuoteCard, type GuestReviewQuoteCardProps } from "./GuestReviewQuoteCard";

export interface RoomPhotoReviewBadgeProps
  extends Pick<GuestReviewQuoteCardProps, "quote" | "reviewer" | "date" | "site" | "sourceUrl"> {
  /** Corner of the photo the badge sits in. */
  position?: "top-right" | "top-left" | "bottom-right" | "bottom-left";
  /** Optional short label beside the icon, e.g. a rating. */
  label?: string | null;
  className?: string;
}

const positionClass: Record<NonNullable<RoomPhotoReviewBadgeProps["position"]>, string> = {
  "top-right": "top-3 right-3",
  "top-left": "top-3 left-3",
  "bottom-right": "bottom-3 right-3",
  "bottom-left": "bottom-3 left-3",
};

/**
 * Discreet quote badge overlaid on a room photo. Place inside a `relative`
 * photo container; opens the GuestReviewQuoteCard in a popover.
 * Renders nothing when there is no quote.
 */
export const RoomPhotoReviewBadge: React.FC<RoomPhotoReviewBadgeProps> = ({
  quote,
  reviewer,
  date,
  site,
  sourceUrl,
  position = "bottom-right",
  label = null,
  className,
}) => {
  if (!quote?.trim()) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Read a guest review of this room"
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "absolute z-10 inline-flex h-9 items-center gap-1.5 rounded-full px-3",
            "bg-background/85 text-foreground shadow-sm backdrop-blur-sm",
            "transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            positionClass[position],
            className,
          )}
        >
          <span
            aria-hidden
            style={{ fontFamily: "var(--font-blockquote)" }}
            className="text-2xl leading-none translate-y-[3px]"
          >
            &ldquo;
          </span>
          {label ? (
            <span className="font-label text-[11px] uppercase tracking-[0.18em]">{label}</span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={10}
        onClick={(e) => e.stopPropagation()}
        // Keep focus on the badge so it never fights a surrounding dialog's focus trap.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        className="w-[min(22rem,calc(100vw-2rem))] rounded-2xl border-0 bg-background p-0 text-foreground"
      >
        <GuestReviewQuoteCard
          quote={quote}
          reviewer={reviewer}
          date={date}
          site={site}
          sourceUrl={sourceUrl}
          size="sm"
          className="border-0 shadow-none"
        />
      </PopoverContent>
    </Popover>
  );
};

export default RoomPhotoReviewBadge;
