import { useEffect, useState } from "react";
import { SmartImage } from "@components/global/ui";
import { formatReviewDate } from "@lib/rooms/reviewDate";
import { money } from "@lib/formatting/format";
import {
  Button,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogPopup,
  DialogPortal,
  DialogTitle,
  DialogViewport,
} from "@primitives";
import {
  IconArrowRight,
  IconBed,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconUsers,
  IconX,
} from "@tabler/icons-react";
import type { RoomType, SearchCriteria } from "@/types/mews";
import type { RoomTypeCmsReview } from "@/types/room-type-cms";
import { GuestReviewQuoteCard } from "./GuestReviewQuoteCard";

export interface RoomDetailModalProps {
  room: RoomType | null;
  criteria: SearchCriteria;
  review?: RoomTypeCmsReview | null;
  currency?: string;
  onClose: () => void;
  onProceedToRates: (room: RoomType) => void;
}

export function RoomDetailModal({
  room,
  criteria,
  review = null,
  currency = "USD",
  onClose,
  onProceedToRates,
}: RoomDetailModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [room?.id]);

  if (!room) return null;

  const index = activeIndex < room.images.length ? activeIndex : 0;
  const activeImage = room.images[index];
  const changeImage = (dir: number) => {
    if (!room.images.length) return;
    setActiveIndex((cur) => (cur + dir + room.images.length) % room.images.length);
  };
  const features = Array.from(new Set(room.features.filter((f) => f.trim())));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogViewport>
          <DialogPopup
            size="full"
            className="max-h-[calc(100dvh-2rem)] max-w-6xl gap-0 overflow-hidden p-0!"
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                changeImage(-1);
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                changeImage(1);
              }
            }}
          >
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-(--bk-border)/20 bg-secondary/40 px-5 py-3">
              <p className="font-label text-xs uppercase tracking-wider text-card-foreground/75">
                {room.buildingName}
              </p>
              <DialogClose render={<Button type="button" variant="outline" color="dark" size="xs" aria-label={`Close details for ${room.name}`} className="size-8 rounded-full p-0!" />}>
                <IconX className="size-4" aria-hidden="true" />
              </DialogClose>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-12">
                <section aria-label={`${room.name} photographs`} className="space-y-3 lg:col-span-6">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-card bg-smoke/10">
                    {activeImage ? (
                      <SmartImage
                        src={activeImage}
                        alt={`${room.name} photo ${index + 1}`}
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        className="size-full object-cover"
                      />
                    ) : null}
                    {room.images.length > 1 ? (
                      <>
                        <Button
                          type="button"
                          variant="filled"
                          color="dark"
                          size="xs"
                          aria-label={`Previous photo of ${room.name}`}
                          onClick={() => changeImage(-1)}
                          className="absolute left-3 top-1/2 size-8 -translate-y-1/2 rounded-full p-0!"
                        >
                          <IconChevronLeft className="size-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="filled"
                          color="dark"
                          size="xs"
                          aria-label={`Next photo of ${room.name}`}
                          onClick={() => changeImage(1)}
                          className="absolute right-3 top-1/2 size-8 -translate-y-1/2 rounded-full p-0!"
                        >
                          <IconChevronRight className="size-4" aria-hidden="true" />
                        </Button>
                      </>
                    ) : null}
                    <span className="absolute bottom-3 left-3 rounded-full bg-smoke/85 px-3 py-1 font-number text-xs uppercase text-paper">
                      {index + 1} / {Math.max(1, room.images.length)}
                    </span>
                  </div>

                  {room.images.length > 1 ? (
                    <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                      {room.images.map((image, thumbIdx) => (
                        <Button
                          key={`${image}-${thumbIdx}`}
                          type="button"
                          variant={thumbIdx === index ? "outline" : "transparent"}
                          color="primary"
                          size="xs"
                          aria-label={`View photo ${thumbIdx + 1}`}
                          aria-current={thumbIdx === index ? "true" : undefined}
                          onClick={() => setActiveIndex(thumbIdx)}
                          className="h-14 w-20 shrink-0 overflow-hidden rounded-card p-0.5!"
                        >
                          <SmartImage src={image} alt="" className="size-full rounded-sm object-cover" />
                        </Button>
                      ))}
                    </div>
                  ) : null}

                  {review?.quote?.trim() ? (
                    <GuestReviewQuoteCard
                      quote={review.quote}
                      reviewer={review.reviewer}
                      date={formatReviewDate(review.reviewDate)}
                      site={review.source}
                      sourceUrl={review.sourceUrl}
                      size="sm"
                    />
                  ) : null}
                </section>

                <section className="space-y-5 lg:col-span-6">
                  <div>
                    <DialogTitle className="font-heading text-3xl uppercase leading-tight">
                      {room.name}
                    </DialogTitle>
                    {room.tagline ? (
                      <p className="mt-1 font-body text-sm italic text-accent">{room.tagline}</p>
                    ) : null}
                    <ul className="mt-4 flex flex-wrap gap-5 font-label text-xs uppercase text-card-foreground/80">
                      <li className="flex items-center gap-1.5">
                        <IconBed className="size-4" aria-hidden="true" />
                        {room.bedType}
                      </li>
                      <li className="flex items-center gap-1.5">
                        <IconUsers className="size-4" aria-hidden="true" />
                        Up to {room.maxGuests} {room.maxGuests === 1 ? "guest" : "guests"}
                      </li>
                    </ul>
                  </div>

                  <div className="space-y-2 border-t border-(--bk-border)/20 pt-4">
                    <h3 className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
                      The Experience
                    </h3>
                    <p className="whitespace-pre-line font-body text-sm leading-relaxed text-card-foreground">
                      {room.longDescription}
                    </p>
                  </div>

                  {features.length > 0 ? (
                    <div className="space-y-3 border-t border-(--bk-border)/20 pt-4">
                      <h3 className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
                        Room Features
                      </h3>
                      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {features.map((feature) => (
                          <li key={feature} className="flex items-start gap-2 font-label text-xs">
                            <IconCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </section>
              </div>
            </div>

            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-(--bk-border)/20 bg-secondary/40 px-5 py-4">
              <div className="flex items-baseline gap-2">
                <span className="font-label text-xs uppercase text-card-foreground/65">From</span>
                <span className="font-number text-2xl">{money(room.basePrice, currency)}</span>
                <span className="font-label text-xs uppercase text-card-foreground/65">/ night</span>
              </div>
              <p className="font-number text-xs text-card-foreground/75">
                {criteria.checkIn} – {criteria.checkOut} · {criteria.nights}{" "}
                {criteria.nights === 1 ? "night" : "nights"}
              </p>
              <Button
                type="button"
                variant="filled"
                color="primary"
                size="md"
                onClick={() => onProceedToRates(room)}
                trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
              >
                Proceed to Rate Selection
              </Button>
            </footer>
          </DialogPopup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
