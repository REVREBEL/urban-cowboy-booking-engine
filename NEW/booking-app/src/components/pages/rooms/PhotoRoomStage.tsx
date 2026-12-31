import { useEffect, useMemo, useRef, useState } from "react";
import { money } from "@lib/formatting/format";
import { studioEditorialRoomTypeId } from "@lib/rooms/photoGalleries";
import { roomTypeGroupName } from "@lib/rooms/roomTypeGroups";
import { ROOM_TYPE_GROUP_PRESENTATION } from "@lib/rooms/roomTypeGroupPresentation";
import { roomViewLabel, roomViewOptions, type RoomView } from "@lib/rooms/roomView";
import type { JourneyRoom } from "@lib/rooms/cmsTour";
import { Badge, Button, Card } from "@primitives";
import { IconAdjustmentsHorizontal, IconArrowsSort, IconCompass } from "@tabler/icons-react";
import type { BuildingCmsMap } from "@/types/building-cms";
import type { RoomTypeGroupKey } from "@/types/accommodations";
import type { ShapedRoom } from "@/types/mews";
import type { CmsPhotoHotspotMap, CmsPhotoHotspotMapByRoom } from "@/types/photo-hotspot-cms";
import type { RoomTypeCmsReviewMap } from "@/types/room-type-cms";
import { MultiRoomViewBuilding } from "./MultiRoomViewBuilding";
import { MultiRoomViewFittedGrid, MultiRoomViewListItem } from "./MultiRoomViewGrid";
import { PhotoRoomTour } from "./PhotoRoomTour";

/* Approved COW-235 document-level scroll-snap scoped strictly to PhotoRoomStage spreads. */
const PHOTO_ROOM_STAGE_STYLES = `
html:has(.photo-room-stage_spreads):not(.photo-room-stage_is-scroll-animating) {
  scroll-snap-type: y proximity;
}
.photo-room-stage {
  position: relative;
  width: 100%;
  min-height: 100dvh;
  padding-top: 82px;
  background: var(--smoke);
}
.photo-room-stage_toolbar {
  position: sticky;
  top: 82px;
  z-index: 35;
}
@media (prefers-reduced-motion: reduce) {
  html:has(.photo-room-stage_spreads) {
    scroll-snap-type: none;
  }
}
`;

export interface PhotoRoomStageProps {
  rooms: readonly ShapedRoom[];
  tourRooms: readonly JourneyRoom[];
  buildings: BuildingCmsMap;
  reviews: RoomTypeCmsReviewMap;
  hotspots?: CmsPhotoHotspotMap;
  hotspotsByRoom: CmsPhotoHotspotMapByRoom;
  nights: number;
  currency?: string;
  comparisonEnabled: boolean;
  defaultView?: RoomView;
  onSelectRoom: (room: ShapedRoom) => void;
  onOpenDetails: (room: ShapedRoom) => void;
  onOpenJournal: () => void;
  onChangeDates: () => void;
}

export function PhotoRoomStage({
  rooms,
  tourRooms,
  buildings,
  reviews,
  hotspots = {},
  hotspotsByRoom,
  nights,
  currency = "USD",
  comparisonEnabled,
  defaultView = "spreads",
  onSelectRoom,
  onOpenDetails,
  onOpenJournal,
  onChangeDates,
}: PhotoRoomStageProps) {
  const [view, setView] = useState<RoomView>(defaultView);
  const [buildingFilter, setBuildingFilter] = useState<string>("all");
  const [dogOnly, setDogOnly] = useState(false);
  const [sortPrice, setSortPrice] = useState<"default" | "asc" | "desc">("default");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const spreadRefs = useRef<Array<HTMLDivElement | null>>([]);

  const availableViews = useMemo(() => roomViewOptions(comparisonEnabled), [comparisonEnabled]);

  useEffect(() => {
    if (!availableViews.includes(view)) setView("spreads");
  }, [availableViews, view]);

  const buildingKeys = useMemo(
    () =>
      Array.from(
        new Set(rooms.map((room) => room.merchandising?.roomTypeGroupKey ?? "other")),
      ),
    [rooms],
  );

  const filteredPairs = useMemo(() => {
    const pairs = rooms
      .map((shaped, index) => ({ shaped, tour: tourRooms[index] }))
      .filter(({ shaped }) => {
        if (buildingFilter !== "all" && (shaped.merchandising?.roomTypeGroupKey ?? "other") !== buildingFilter) {
          return false;
        }
        if (dogOnly && shaped.merchandising?.dogPolicy !== "allowed") return false;
        return true;
      });
    if (sortPrice !== "default") {
      pairs.sort((a, b) => {
        const aPrice = a.shaped.rates[0]?.perNightGross ?? a.shaped.fromGross ?? Infinity;
        const bPrice = b.shaped.rates[0]?.perNightGross ?? b.shaped.fromGross ?? Infinity;
        return sortPrice === "asc" ? aPrice - bPrice : bPrice - aPrice;
      });
    }
    return pairs;
  }, [rooms, tourRooms, buildingFilter, dogOnly, sortPrice]);

  const groupedBuildings = useMemo(() => {
    const map = new Map<string, typeof filteredPairs>();
    for (const pair of filteredPairs) {
      const key = pair.shaped.merchandising?.roomTypeGroupKey ?? "other";
      const list = map.get(key) ?? [];
      list.push(pair);
      map.set(key, list);
    }
    return [...map.entries()].map(([key, items]) => {
      const cms = buildings[key as RoomTypeGroupKey];
      const pres = ROOM_TYPE_GROUP_PRESENTATION[key as RoomTypeGroupKey];
      return {
        id: key,
        groupKey: key as RoomTypeGroupKey,
        buildingName: cms?.name ?? roomTypeGroupName(key),
        description: cms?.shortDescription ?? pres?.paragraphs[0] ?? null,
        tagline: cms?.subheading ?? pres?.headline ?? null,
        items,
      };
    });
  }, [filteredPairs, buildings]);

  const scrollToSpread = (index: number) => {
    const target = spreadRefs.current[index];
    if (!target) return;
    document.documentElement.classList.add("photo-room-stage_is-scroll-animating");
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => {
      document.documentElement.classList.remove("photo-room-stage_is-scroll-animating");
    }, 650);
  };

  return (
    <>
      <style>{PHOTO_ROOM_STAGE_STYLES}</style>
      <div className="photo-room-stage">
        {/* Sticky filter & view toolbar */}
        <div className="photo-room-stage_toolbar border-b border-paper/15 bg-smoke/90 px-4 py-3 text-paper backdrop-blur-md sm:px-6">
          <div className="mx-auto flex max-w-400 flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" color="light" size="xs" onClick={onChangeDates}>
                Change Dates
              </Button>
              <Button
                type="button"
                variant="outline"
                color="light"
                size="xs"
                onClick={onOpenJournal}
                leadingIcon={<IconCompass className="size-3.5" aria-hidden="true" />}
              >
                Find Your Stay
              </Button>
              <Badge variant="outline" className="border-paper/30 text-paper">
                {filteredPairs.length} {filteredPairs.length === 1 ? "room" : "rooms"}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={filtersOpen ? "filled" : "outline"}
                color="light"
                size="xs"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((open) => !open)}
                leadingIcon={<IconAdjustmentsHorizontal className="size-3.5" aria-hidden="true" />}
              >
                Filters
              </Button>
              <Button
                type="button"
                variant="outline"
                color="light"
                size="xs"
                onClick={() =>
                  setSortPrice((dir) => (dir === "default" ? "asc" : dir === "asc" ? "desc" : "default"))
                }
                leadingIcon={<IconArrowsSort className="size-3.5" aria-hidden="true" />}
              >
                {sortPrice === "default"
                  ? "Order: Featured"
                  : sortPrice === "asc"
                    ? "Price: Low → High"
                    : "Price: High → Low"}
              </Button>
              <div className="flex items-center gap-1 rounded-full border border-paper/25 p-0.5">
                {availableViews.map((option) => (
                  <Button
                    key={option}
                    type="button"
                    variant={view === option ? "filled" : "transparent"}
                    color="light"
                    size="xs"
                    aria-pressed={view === option}
                    onClick={() => setView(option)}
                  >
                    {roomViewLabel(option)}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {filtersOpen ? (
            <div className="mx-auto mt-3 flex max-w-400 flex-wrap items-center gap-2 border-t border-paper/15 pt-3">
              <Button
                type="button"
                variant={buildingFilter === "all" ? "filled" : "outline"}
                color="light"
                size="xs"
                onClick={() => setBuildingFilter("all")}
              >
                All Buildings
              </Button>
              {buildingKeys.map((key) => (
                <Button
                  key={key}
                  type="button"
                  variant={buildingFilter === key ? "filled" : "outline"}
                  color="light"
                  size="xs"
                  onClick={() => setBuildingFilter(key)}
                >
                  {buildings[key as RoomTypeGroupKey]?.name ?? roomTypeGroupName(key)}
                </Button>
              ))}
              <Button
                type="button"
                variant={dogOnly ? "filled" : "outline"}
                color="light"
                size="xs"
                aria-pressed={dogOnly}
                onClick={() => setDogOnly((cur) => !cur)}
              >
                Dog-Friendly Only
              </Button>
            </div>
          ) : null}
        </div>

        {filteredPairs.length === 0 ? (
          <div className="grid min-h-[60vh] place-items-center px-6 py-16">
            <Card className="max-w-md border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-8 text-center text-card-foreground">
              <h2 className="font-heading text-2xl uppercase">No rooms match those filters</h2>
              <p className="mt-2 font-body text-sm text-card-foreground/65">
                Clear the building or pet filters to view all available stays for your dates.
              </p>
              <Button
                type="button"
                variant="filled"
                color="primary"
                size="sm"
                className="mt-5"
                onClick={() => {
                  setBuildingFilter("all");
                  setDogOnly(false);
                }}
              >
                Reset Filters
              </Button>
            </Card>
          </div>
        ) : view === "spreads" ? (
          <div className="photo-room-stage_spreads">
            {filteredPairs.map(({ shaped, tour }, index) => {
              const editorialId = studioEditorialRoomTypeId(shaped.roomTypeId);
              return (
                <div
                  key={shaped.roomTypeId}
                  ref={(node) => {
                    spreadRefs.current[index] = node;
                  }}
                >
                  <PhotoRoomTour
                    room={tour}
                    hotspots={
                      hotspotsByRoom[editorialId] ??
                      hotspotsByRoom[shaped.roomTypeId] ??
                      hotspots
                    }
                    review={reviews[editorialId] ?? reviews[shaped.roomTypeId] ?? null}
                    nights={nights}
                    currency={currency}
                    availableCount={shaped.availableRoomCount}
                    onSelectRoom={() => onSelectRoom(shaped)}
                    onPrevRoom={index > 0 ? () => scrollToSpread(index - 1) : undefined}
                    onNextRoom={index < filteredPairs.length - 1 ? () => scrollToSpread(index + 1) : undefined}
                  />
                </div>
              );
            })}
          </div>
        ) : view === "fitted" ? (
          <div className="mx-auto max-w-400 px-4 py-8 sm:px-6">
            <MultiRoomViewFittedGrid
              buildings={groupedBuildings.map((group) => ({
                id: group.id,
                buildingName: group.buildingName,
                buildingSectionSlot: (
                  <MultiRoomViewBuilding
                    buildingName={group.buildingName}
                    buildingDescription={group.description}
                    buildingTagline={group.tagline}
                    groupKey={group.groupKey}
                    layout="StackedCenter"
                  />
                ),
                roomTypes: group.items.map(({ shaped, tour }) => ({
                  id: shaped.roomTypeId,
                  buildingName: group.buildingName,
                  roomTypeName: shaped.name,
                  numberOfBeds: tour.bedType,
                  price: money(shaped.rates[0]?.perNightGross ?? shaped.fromGross ?? 0, currency),
                  priceCaption: "/ night",
                  imageUrl: tour.images[0] ?? null,
                  onSelect: () => onSelectRoom(shaped),
                  onOpenDetails: () => onOpenDetails(shaped),
                })),
              }))}
            />
          </div>
        ) : (
          <div className="mx-auto max-w-400 space-y-6 px-4 py-8 sm:px-6">
            {groupedBuildings.map((group) => (
              <MultiRoomViewListItem
                key={group.id}
                buildingSectionSlot={
                  <MultiRoomViewBuilding
                    buildingName={group.buildingName}
                    buildingDescription={group.description}
                    buildingTagline={group.tagline}
                    groupKey={group.groupKey}
                    displayBuildingIcon
                    layout="StackedLeft"
                  />
                }
                roomTypes={group.items.map(({ shaped, tour }) => ({
                  id: shaped.roomTypeId,
                  buildingName: group.buildingName,
                  roomTypeName: shaped.name,
                  numberOfBeds: tour.bedType,
                  price: money(shaped.rates[0]?.perNightGross ?? shaped.fromGross ?? 0, currency),
                  priceCaption: "/ night",
                  imageUrl: tour.images[0] ?? null,
                  onSelect: () => onSelectRoom(shaped),
                  onOpenDetails: () => onOpenDetails(shaped),
                }))}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
