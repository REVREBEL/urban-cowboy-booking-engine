import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SmartImage } from "@components/global/ui";
import { imgUrl, money } from "@lib/formatting/format";
import { imageContrastColor } from "@lib/rooms/imageContrast";
import { buildRoomCardPills } from "@lib/rooms/roomCardPills";
import { Badge, Button, Card } from "@primitives";
import { IconChevronLeft, IconChevronRight, IconSparkles } from "@tabler/icons-react";
import type { ShapedRoom } from "@/types/mews";

export type RoomCardTheme = "paper" | "copper" | "lake-forest";
export type RoomCardLayout = "left" | "right";

const ROOMS_LIST_CARD_STYLES = `
.rooms-list-card[data-card-theme="paper"] {
  background: var(--card);
  color: var(--card-foreground);
  border-color: var(--bk-border);
}
.rooms-list-card[data-card-theme="copper"] {
  background: var(--copper);
  color: var(--paper);
  border-color: var(--cowboy-umber);
}
.rooms-list-card[data-card-theme="lake-forest"] {
  background: var(--lake-forest);
  color: var(--paper);
  border-color: var(--lake-forest);
}
`;

export interface RoomsListCardProps {
  room: ShapedRoom;
  imageBaseUrl: string;
  theme?: RoomCardTheme;
  layout?: RoomCardLayout;
  customImage?: string;
  isTopMatch?: boolean;
  onSelectRoom?: (room: ShapedRoom) => void;
  onOpenRoomDetails?: (room: ShapedRoom) => void;
  className?: string;
}

export function RoomsListCard({
  room,
  imageBaseUrl,
  theme = "paper",
  layout = "left",
  customImage,
  isTopMatch = false,
  onSelectRoom,
  onOpenRoomDetails,
  className = "",
}: RoomsListCardProps) {
  const imageUrls = useMemo(() => {
    const mewsImages = room.imageIds
      .map((imageId) => imgUrl(imageBaseUrl, imageId, 1200))
      .filter((image): image is string => Boolean(image));
    return [...new Set(customImage ? [customImage, ...mewsImages] : mewsImages)];
  }, [customImage, imageBaseUrl, room.imageIds]);

  const [activeIndex, setActiveIndex] = useState(0);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [overlayColors, setOverlayColors] = useState({
    previous: "var(--paper)",
    next: "var(--paper)",
    counter: "var(--paper)",
  });

  const updateContrast = useCallback((image: HTMLImageElement) => {
    setOverlayColors({
      previous: imageContrastColor(image, "left-center"),
      next: imageContrastColor(image, "right-center"),
      counter: imageContrastColor(image, "bottom-right"),
    });
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [room.roomTypeId, imageUrls.length]);

  const imageUrl = imageUrls[activeIndex] ?? null;
  const pills = buildRoomCardPills(room).slice(0, 6);
  const tagline = room.merchandising?.cardTagline ?? null;
  const description = room.cmsShortDescription ?? room.merchandising?.cardDescription ?? room.description;
  const firstRate = room.rates[0];
  const nightlyRate = firstRate?.perNightGross ?? room.fromGross ?? null;
  const currency = firstRate?.currency ?? "USD";
  const isDarkTheme = theme !== "paper";

  return (
    <>
      <style>{ROOMS_LIST_CARD_STYLES}</style>
      <Card
        data-room-card={room.roomTypeId}
        data-card-theme={theme}
        className={`rooms-list-card flex w-full flex-col items-stretch gap-6 border-2 p-5 shadow-xs transition-shadow duration-200 hover:shadow-md sm:p-6 ${
          layout === "right" ? "lg:flex-row-reverse" : "lg:flex-row"
        } ${className}`}
      >
        <div className="relative min-h-60 w-full shrink-0 overflow-hidden rounded-card bg-smoke/10 lg:min-h-72 lg:w-[46%]">
          {imageUrl ? (
            <SmartImage
              ref={imageRef}
              src={imageUrl}
              alt={room.name}
              loading="eager"
              sizes="(max-width: 1024px) 100vw, 46vw"
              onLoad={(event) => updateContrast(event.currentTarget)}
              className="absolute inset-0 size-full object-cover"
            />
          ) : (
            <div className="grid size-full min-h-60 place-items-center font-label text-xs uppercase tracking-widest opacity-70">
              Room imagery unavailable
            </div>
          )}

          {isTopMatch ? (
            <span className="absolute left-3 top-3 z-10 inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1 font-label text-xs font-bold uppercase text-background shadow-xs">
              <IconSparkles className="size-3" aria-hidden="true" />
              Top Pick
            </span>
          ) : null}

          {imageUrls.length > 1 ? (
            <>
              <Button
                type="button"
                variant="transparent"
                size="xs"
                aria-label={`Previous photo of ${room.name}`}
                onClick={() => setActiveIndex((i) => (i - 1 + imageUrls.length) % imageUrls.length)}
                className="absolute left-2 top-1/2 z-10 size-9 -translate-y-1/2 rounded-full border-0! bg-transparent! p-0! shadow-none!"
                style={{ color: overlayColors.previous }}
              >
                <IconChevronLeft className="size-6 drop-shadow-xs" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="transparent"
                size="xs"
                aria-label={`Next photo of ${room.name}`}
                onClick={() => setActiveIndex((i) => (i + 1) % imageUrls.length)}
                className="absolute right-2 top-1/2 z-10 size-9 -translate-y-1/2 rounded-full border-0! bg-transparent! p-0! shadow-none!"
                style={{ color: overlayColors.next }}
              >
                <IconChevronRight className="size-6 drop-shadow-xs" aria-hidden="true" />
              </Button>
              <span
                className="absolute bottom-3 right-3 z-10 font-number text-xs font-bold uppercase tracking-wider drop-shadow-xs"
                style={{ color: overlayColors.counter }}
              >
                {activeIndex + 1} / {imageUrls.length}
              </span>
            </>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <div className="space-y-3">
            <div>
              <h3 className="font-heading text-2xl font-bold uppercase leading-tight sm:text-3xl">
                {room.name}
              </h3>
              {tagline ? (
                <p className="mt-1 font-label text-xs font-bold uppercase tracking-[0.2em] opacity-80">
                  {tagline}
                </p>
              ) : null}
            </div>
            {description ? (
              <p className="line-clamp-3 font-body text-sm leading-relaxed opacity-90">
                {description}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              {pills.map((pill) => (
                <Badge
                  key={pill.key}
                  variant={pill.emphasis === "highlight" ? "filled" : "outline"}
                  className={isDarkTheme ? "border-paper/40 text-paper" : undefined}
                >
                  {pill.label}
                </Badge>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-current/15 pt-4">
            <div className="flex flex-wrap gap-2">
              {onSelectRoom ? (
                <Button
                  type="button"
                  variant="filled"
                  color={isDarkTheme ? "light" : "primary"}
                  size="sm"
                  onClick={() => onSelectRoom(room)}
                >
                  Select Room
                </Button>
              ) : null}
              {onOpenRoomDetails ? (
                <Button
                  type="button"
                  variant="outline"
                  color={isDarkTheme ? "light" : "dark"}
                  size="sm"
                  onClick={() => onOpenRoomDetails(room)}
                >
                  View Details
                </Button>
              ) : null}
            </div>

            <div className="text-right">
              {nightlyRate != null ? (
                <p className="font-number text-xl sm:text-2xl">
                  from {money(nightlyRate, currency)}
                  <span className="ml-1 font-label text-xs uppercase opacity-75">/night</span>
                </p>
              ) : (
                <p className="font-label text-sm uppercase opacity-80">Check rate</p>
              )}
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}
