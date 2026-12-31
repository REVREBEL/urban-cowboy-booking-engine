import { useMemo, useState } from "react";
import { money } from "@lib/formatting/format";
import { cmsHighlightsForPhoto, roomAmenities, type JourneyRoom } from "@lib/rooms/cmsTour";
import { Badge, Button, Card } from "@primitives";
import { IconArrowRight, IconChevronDown, IconChevronUp, IconInfoCircle, IconX } from "@tabler/icons-react";
import type { CmsPhotoHotspotMap } from "@/types/photo-hotspot-cms";
import type { RoomTypeCmsReview } from "@/types/room-type-cms";
import { CmsAmenityIcon } from "./CmsAmenityIcon";
import { RoomPhotoReviewBadge } from "./GuestReviewQuoteCard";
import { PhotoGallery } from "./PhotoGallery";
import { PhotoHotspots } from "./PhotoHotspots";
import { SideBarFocusAmenity, type SideFocusAmenityItem } from "./SideBarFocusAmenity";

const PHOTO_ROOM_TOUR_STYLES = `
.photo-room-tour {
  position: relative;
  width: 100%;
  height: 100dvh;
  min-height: 600px;
  overflow: hidden;
  scroll-snap-align: start;
  background: var(--smoke);
  color: var(--paper);
}
.photo-room-tour_details {
  transition: transform 280ms cubic-bezier(0.2, 0.7, 0.2, 1), opacity 220ms ease;
}
@media (prefers-reduced-motion: reduce) {
  .photo-room-tour_details {
    transition: none;
  }
}
`;

export interface PhotoRoomTourProps {
  room: JourneyRoom;
  hotspots: CmsPhotoHotspotMap;
  review?: RoomTypeCmsReview | null;
  nights: number;
  currency?: string;
  availableCount: number;
  isActive?: boolean;
  onSelectRoom: () => void;
  onPrevRoom?: () => void;
  onNextRoom?: () => void;
}

export function PhotoRoomTour({
  room,
  hotspots,
  review,
  nights,
  currency = "USD",
  availableCount,
  onSelectRoom,
  onPrevRoom,
  onNextRoom,
}: PhotoRoomTourProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [sideBarOpen, setSideBarOpen] = useState(false);

  const currentImage = room.images[activeIndex] ?? room.images[0] ?? "";

  const photoHighlights = useMemo(
    () => cmsHighlightsForPhoto(currentImage, room.cmsAmenities ?? [], hotspots),
    [currentImage, room.cmsAmenities, hotspots],
  );

  const hotspotAmenityIds = useMemo(
    () =>
      new Set(
        Object.values(hotspots)
          .flatMap((items) => items.map((item) => item.amenityId)),
      ),
    [hotspots],
  );

  const currentHotspotIds = useMemo(
    () => new Set(photoHighlights.map((spot) => spot.amenityId).filter(Boolean) as string[]),
    [photoHighlights],
  );

  const allAmenities = useMemo(
    () => roomAmenities(room, hotspotAmenityIds),
    [room, hotspotAmenityIds],
  );

  const unpinnedAmenities: SideFocusAmenityItem[] = useMemo(
    () =>
      allAmenities
        .filter((item) => !item.id || !currentHotspotIds.has(item.id))
        .map((item, idx) => ({
          id: item.id ?? `amenity-${idx}`,
          title: item.title,
          description: item.longNote ?? item.note,
          iconPath: item.iconPath,
          imageUrl: item.imageUrl,
          icon: item.icon,
        })),
    [allAmenities, currentHotspotIds],
  );

  return (
    <>
      <style>{PHOTO_ROOM_TOUR_STYLES}</style>
      <article
        className="photo-room-tour"
        data-room-tour={room.id}
        data-details-open={isDetailsOpen ? "true" : "false"}
      >
        <PhotoGallery
          images={room.images}
          roomName={room.name}
          activeIndex={activeIndex}
          onIndexChange={setActiveIndex}
          isDetailsOpen={isDetailsOpen}
          overlay={<PhotoHotspots highlights={photoHighlights} isDetailsOpen={isDetailsOpen} />}
        />

        {/* Desktop side amenities trigger / drawer — placed below photo nav arrows */}
        {!isDetailsOpen && unpinnedAmenities.length > 0 ? (
          <div className="pointer-events-auto absolute bottom-32 left-6 z-30 hidden lg:block">
            <SideBarFocusAmenity
              amenities={unpinnedAmenities}
              open={sideBarOpen}
              onOpenChange={setSideBarOpen}
            />
          </div>
        ) : null}

        {/* Vertical spread navigation on desktop — offset below right carousel arrow */}
        {!isDetailsOpen && (onPrevRoom || onNextRoom) ? (
          <div className="pointer-events-auto absolute bottom-32 right-6 z-30 hidden flex-col gap-2 lg:flex">
            {onPrevRoom ? (
              <Button
                type="button"
                variant="translucent"
                color="light"
                size="xs"
                aria-label="Previous room"
                onClick={onPrevRoom}
                className="size-9 rounded-full p-0!"
              >
                <IconChevronUp className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            {onNextRoom ? (
              <Button
                type="button"
                variant="translucent"
                color="light"
                size="xs"
                aria-label="Next room"
                onClick={onNextRoom}
                className="size-9 rounded-full p-0!"
              >
                <IconChevronDown className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Details overlay panel controlled via explicit React state */}
        {isDetailsOpen ? (
          <div className="photo-room-tour_details pointer-events-auto absolute inset-x-4 bottom-28 top-28 z-40 mx-auto flex max-w-3xl flex-col overflow-hidden rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-card text-card-foreground shadow-2xl sm:inset-x-6">
            <div className="flex items-center justify-between border-b border-(--bk-border)/20 px-6 py-4">
              <div>
                <p className="font-label text-xs uppercase tracking-widest text-card-foreground/65">
                  {room.building}
                </p>
                <h3 className="font-heading text-xl uppercase text-card-foreground">{room.name}</h3>
              </div>
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="xs"
                aria-label={`Close details for ${room.name}`}
                onClick={() => setIsDetailsOpen(false)}
                className="size-8 rounded-full p-0!"
              >
                <IconX className="size-4" aria-hidden="true" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-6">
              {room.description ? (
                <p className="font-body text-sm leading-relaxed text-card-foreground">
                  {room.description}
                </p>
              ) : null}
              {allAmenities.length > 0 ? (
                <div>
                  <h4 className="mb-3 font-label text-xs uppercase tracking-wider text-card-foreground/65">
                    Amenities &amp; Features
                  </h4>
                  <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {allAmenities.map((item, idx) => (
                      <li key={item.id ?? `${item.title}-${idx}`} className="flex items-start gap-3">
                        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary/60 p-1 text-card-foreground">
                          <CmsAmenityIcon
                            imageUrl={item.imageUrl}
                            iconPath={item.iconPath}
                            fallback={item.icon}
                            className="size-5"
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="font-label text-xs uppercase text-card-foreground">
                            {item.title}
                          </p>
                          {item.note ? (
                            <p className="font-body text-xs text-card-foreground/65">{item.note}</p>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <RoomPhotoReviewBadge review={review} />
            </div>
          </div>
        ) : null}

        {/* Bottom footer bar (includes mobile highlights strip stacked cleanly above actions) */}
        <footer className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex flex-col gap-3 px-5 pb-6 pt-8 sm:px-8">
          {!isDetailsOpen && allAmenities.length > 0 ? (
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 lg:hidden">
              {allAmenities.slice(0, 6).map((item, idx) => (
                <Badge
                  key={item.id ?? `mob-${idx}`}
                  variant="translucent"
                  className="shrink-0 bg-smoke/75 text-paper backdrop-blur-xs"
                >
                  {item.title}
                </Badge>
              ))}
            </div>
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-label text-xs uppercase tracking-[0.2em] text-paper/80">
                {room.building}
              </span>
              {room.dogFriendly ? (
                <Badge variant="outline" className="border-paper/40 text-paper">
                  Dog-friendly
                </Badge>
              ) : null}
              {room.adultsOnly ? (
                <Badge variant="outline" className="border-paper/40 text-paper">
                  21+ only
                </Badge>
              ) : null}
              {availableCount > 0 && availableCount <= 3 ? (
                <Badge variant="outline" className="border-paper/40 text-paper">
                  Only {availableCount} left
                </Badge>
              ) : null}
            </div>
            <h2 className="font-heading text-3xl uppercase leading-none tracking-tight text-paper sm:text-5xl">
              {room.name}
            </h2>
            {room.tagline ? (
              <p className="max-w-xl font-body text-xs text-paper/85 sm:text-sm">{room.tagline}</p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:shrink-0 sm:flex-row sm:items-center sm:gap-3">
            <Card className="border-paper/25 bg-smoke/70 px-4 py-2 text-left text-paper backdrop-blur-sm sm:text-right">
              <p className="font-number text-xl leading-none">
                {money(room.basePrice, currency)}
                <span className="ml-1 font-label text-xs uppercase text-paper/75">/ night</span>
              </p>
              <p className="mt-1 font-label text-xs uppercase tracking-wider text-paper/75">
                {room.bedType} · {nights} {nights === 1 ? "night" : "nights"}
              </p>
            </Card>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                color="light"
                size="sm"
                aria-expanded={isDetailsOpen}
                onClick={() => setIsDetailsOpen((open) => !open)}
                leadingIcon={<IconInfoCircle className="size-4" aria-hidden="true" />}
              >
                {isDetailsOpen ? "Hide Details" : "View Details"}
              </Button>
              <Button
                type="button"
                variant="filled"
                color="primary"
                size="sm"
                onClick={onSelectRoom}
                trailingIcon={<IconArrowRight className="size-4" aria-hidden="true" />}
              >
                Select Room
              </Button>
            </div>
          </div>
          </div>
        </footer>
      </article>
    </>
  );
}
