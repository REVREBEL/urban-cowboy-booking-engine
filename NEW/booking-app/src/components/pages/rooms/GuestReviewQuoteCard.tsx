import { formatReviewDate } from "@lib/rooms/reviewDate";
import { Card } from "@primitives";
import { IconQuote } from "@tabler/icons-react";
import type { RoomTypeCmsReview } from "@/types/room-type-cms";

export interface GuestReviewQuoteCardProps {
  quote: string;
  reviewer?: string | null;
  date?: string | null;
  site?: string | null;
  sourceUrl?: string | null;
  size?: "sm" | "md";
  className?: string;
}

export function GuestReviewQuoteCard({
  quote,
  reviewer,
  date,
  site,
  sourceUrl,
  size = "md",
  className = "",
}: GuestReviewQuoteCardProps) {
  const attribution = [reviewer, site, date].filter(Boolean).join(" · ");
  return (
    <Card
      className={[
        "flex flex-col gap-2 border-(length:--bk-card-border-width) border-(--bk-border) bg-card text-card-foreground",
        size === "sm" ? "p-4" : "p-6",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <IconQuote className="size-4 text-card-foreground/50" aria-hidden="true" />
      <blockquote
        className={
          size === "sm"
            ? "font-body text-xs leading-relaxed text-card-foreground"
            : "font-body text-sm leading-relaxed text-card-foreground"
        }
      >
        “{quote}”
      </blockquote>
      {attribution ? (
        <p className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
          {sourceUrl && /^https:\/\//i.test(sourceUrl) ? (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 hover:underline"
            >
              {attribution}
            </a>
          ) : (
            attribution
          )}
        </p>
      ) : null}
    </Card>
  );
}

export function RoomPhotoReviewBadge({
  review,
  className = "",
}: {
  review: RoomTypeCmsReview | null | undefined;
  className?: string;
}) {
  if (!review?.quote?.trim()) return null;
  return (
    <GuestReviewQuoteCard
      quote={review.quote}
      reviewer={review.reviewer}
      date={formatReviewDate(review.reviewDate)}
      site={review.source}
      sourceUrl={review.sourceUrl}
      size="sm"
      className={className}
    />
  );
}
