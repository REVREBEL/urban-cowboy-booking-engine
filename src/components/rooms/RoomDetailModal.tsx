import { SmartImage } from "@components/global";
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { RoomType, SearchCriteria } from '@/types';
import type { RoomTypeCmsReview } from '@/types/room-type-cms';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogClose, DialogPortal } from '@/components/ui/dialog';
import { GuestReviewQuoteCard } from './GuestReviewQuoteCard';
import { formatReviewDate } from '@/lib/reviewDate';
import { cn } from '@/lib/utils';
import { X, ArrowRight, ChevronLeft, ChevronRight, BedDouble, Users, Check } from 'lucide-react';

export interface RoomDetailModalProps extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, 'children'> {
  room: RoomType | null;
  criteria: SearchCriteria;
  onClose: () => void;
  onProceedToRates: (room: RoomType) => void;
  review?: RoomTypeCmsReview | null;
  /** Wide adapts to large monitors; standard provides a more compact desktop spread. */
  size?: 'standard' | 'wide';
  /** Optional footer action, composed with the shared Button primitive. */
  actionSlot?: React.ReactNode;
}

/**
 * Inspect a room without leaving availability results. Photography and factual
 * room information form a side-by-side spread on desktop; the rate action remains visible.
 * @example <RoomDetailModal room={room} criteria={criteria} onClose={close} onProceedToRates={selectRoom} />
 * Avoid supplying unverified amenities or using this starting rate as a final booking total.
 */
export const RoomDetailModal = React.forwardRef<HTMLDivElement, RoomDetailModalProps>(function RoomDetailModal({
  room, criteria, onClose, onProceedToRates, review = null, size = 'wide', actionSlot, className,
  onCloseAutoFocus, onOpenAutoFocus, onKeyDown, ...contentProps
}, ref) {
  const [activeImageIndex, setActiveImageIndex] = React.useState(0);
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);
  const previousFocus = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => { setActiveImageIndex(0); }, [room?.id]);
  if (!room) return null;

  // Clamp immediately when callers switch rooms before the reset effect runs.
  const imageIndex = activeImageIndex < room.images.length ? activeImageIndex : 0;
  const activeImage = room.images[imageIndex];
  const changeImage = (direction: number) => {
    if (!room.images.length) return;
    setActiveImageIndex((current) => (current + direction + room.images.length) % room.images.length);
  };
  const features = Array.from(new Set(room.features.filter((feature) => feature.trim())));
  const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(room.basePrice);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPortal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-smoke/80 backdrop-blur-xs" />
        <DialogPrimitive.Content
          {...contentProps}
          ref={ref}
          aria-describedby={undefined}
          data-slot="room-detail-modal"
          data-size={size}
          className={cn(
            'fixed inset-x-3 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-1.5rem)] -translate-y-1/2 flex-col overflow-hidden rounded-control-xs border border-border/20 bg-background text-foreground shadow-float sm:inset-x-6 sm:max-h-[calc(100dvh-3rem)] lg:inset-x-10',
            size === 'wide' ? 'max-w-screen-2xl min-[1760px]:max-w-[120rem]' : 'max-w-5xl',
            className,
          )}
          onOpenAutoFocus={(event) => {
            previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            onOpenAutoFocus?.(event);
            if (!event.defaultPrevented) { event.preventDefault(); closeButtonRef.current?.focus(); }
          }}
          onCloseAutoFocus={(event) => {
            onCloseAutoFocus?.(event);
            if (!event.defaultPrevented) { event.preventDefault(); previousFocus.current?.focus(); }
          }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.defaultPrevented) return;
            if (event.key === 'ArrowLeft') { event.preventDefault(); changeImage(-1); }
            if (event.key === 'ArrowRight') { event.preventDefault(); changeImage(1); }
          }}
        >
          <header className="flex shrink-0 items-center justify-between gap-4 border-b border-border/15 bg-secondary px-4 py-3 text-secondary-foreground sm:px-6 lg:px-8">
            <p className="font-label text-xs uppercase">
              {room.buildingName}{room.eyebrow && room.eyebrow !== room.buildingName ? ` · ${room.eyebrow}` : ''}
            </p>
            <DialogClose asChild>
              <Button ref={closeButtonRef} data-slot="close" type="button" variant="outline" colorScheme="light" size="xsmall" iconOnly icon={<X className="size-5" aria-hidden="true" />} aria-label={`Close details for ${room.name}`} />
            </DialogClose>
          </header>

          <div data-slot="room-detail-body" className="min-h-0 overflow-y-auto overscroll-contain">
            <div className="grid gap-6 p-4 sm:gap-8 sm:p-6 lg:grid-cols-2 lg:p-8 xl:grid-cols-12">
              <section aria-label={`${room.name} photographs`} className="min-w-0 lg:self-start xl:col-span-6">
                <div className="relative aspect-[4/3] overflow-hidden rounded-field bg-muted">
                  {activeImage && <SmartImage sizes="100vw" src={activeImage} alt={`${room.name} photo ${imageIndex + 1}`} className="size-full object-cover" />}
                  {room.images.length > 1 && <>
                    <div className="absolute left-3 top-1/2 -translate-y-1/2"><Button data-slot="previous-photo" type="button" variant="filled" colorScheme="smoke" size="xsmall" iconOnly icon={<ChevronLeft className="size-5" aria-hidden="true" />} onClick={() => changeImage(-1)} aria-label={`Previous photo of ${room.name}`} /></div>
                    <div className="absolute right-3 top-1/2 -translate-y-1/2"><Button data-slot="next-photo" type="button" variant="filled" colorScheme="smoke" size="xsmall" iconOnly icon={<ChevronRight className="size-5" aria-hidden="true" />} onClick={() => changeImage(1)} aria-label={`Next photo of ${room.name}`} /></div>
                  </>}
                  <p className="absolute bottom-3 left-3 rounded-field bg-smoke/90 px-3 py-2 font-label text-xs text-paper" role="status" aria-live="polite" aria-atomic="true">Photo {imageIndex + 1} of {room.images.length}</p>
                </div>
                {room.images.length > 1 && <div aria-label="Room photos" className="mt-3 flex gap-3 overflow-x-auto p-1">
                  {room.images.map((image, index) => <Button key={`${image}-${index}`} data-slot="photo-thumbnail" type="button" variant={imageIndex === index ? 'outline' : 'transparent'} colorScheme="lake-forest" size="large" iconOnly icon={<SmartImage sizes="44px" src={image} alt="" loading="lazy" className="size-11 rounded-field object-cover" />} onClick={() => setActiveImageIndex(index)} aria-label={`View photo ${index + 1} of ${room.images.length}`} aria-current={imageIndex === index ? 'true' : undefined} className="shrink-0" />)}
                </div>}
                {review?.quote?.trim() && <div className="mt-6 border-t border-border/15 pt-4">
                  <GuestReviewQuoteCard quote={review.quote} reviewer={review.reviewer} date={formatReviewDate(review.reviewDate)} site={review.source} sourceUrl={review.sourceUrl} size="sm" className="border-0 px-0 py-2 text-foreground sm:px-2 sm:py-2 [&_blockquote]:tracking-[0] [&_p]:tracking-[0]" />
                </div>}
              </section>

              <section className="min-w-0 space-y-6 xl:col-span-6">
                <div className="space-y-3">
                  <DialogPrimitive.Title className="text-balance font-heading text-3xl font-normal uppercase leading-tight tracking-[0] xl:text-4xl">{room.name}</DialogPrimitive.Title>
                  {room.tagline && <p className="font-body text-sm italic text-emphasis">{room.tagline}</p>}
                  <ul className="flex flex-wrap gap-x-6 gap-y-3 font-label text-xs uppercase">
                    <li className="flex items-center gap-2"><BedDouble className="size-5" aria-hidden="true" />{room.bedType}</li>
                    <li className="flex items-center gap-2"><Users className="size-5" aria-hidden="true" />Up to {room.maxGuests} guests</li>
                    {room.squareFeet > 0 && <li className="font-number tabular-nums">{room.squareFeet} sq ft</li>}
                  </ul>
                </div>
                <div className="space-y-3 border-t border-border/15 pt-5">
                  <h3 className="font-label text-sm uppercase">The experience</h3>
                  <p className="max-w-prose whitespace-pre-line font-body text-sm leading-relaxed xl:text-base">{room.longDescription}</p>
                </div>
                {features.length > 0 && <div className="space-y-4 border-t border-border/15 pt-5">
                  <h3 className="font-label text-sm uppercase">Room features</h3>
                  <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                    {features.map((feature) => <li key={feature} className="flex items-start gap-2 font-label text-xs"><Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{feature}</li>)}
                  </ul>
                </div>}
              </section>
            </div>
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-t border-border/15 bg-secondary-foreground px-4 py-4 sm:px-6 lg:px-8">
            <div data-slot="room-detail-rate" className="flex items-baseline gap-2">
              <span className="font-label text-xs uppercase">From</span>
              <span className="font-number text-2xl tabular-nums leading-none sm:text-3xl">{price}</span>
              <span className="font-label text-xs">/ night</span>
            </div>
            <p className="font-number text-xs tabular-nums">{criteria.checkIn} — {criteria.checkOut} · {criteria.nights} {criteria.nights === 1 ? 'night' : 'nights'}</p>
            <div data-slot="room-detail-actions" className="w-full sm:w-auto">
              {actionSlot ?? <Button data-slot="proceed-to-rates" type="button" variant="filled" colorScheme="lake-forest" size="medium" icon={<ArrowRight className="size-4" aria-hidden="true" />} iconPosition="right" onClick={() => onProceedToRates(room)} className="w-full">Proceed to Rate Selection</Button>}
            </div>
          </footer>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
});
