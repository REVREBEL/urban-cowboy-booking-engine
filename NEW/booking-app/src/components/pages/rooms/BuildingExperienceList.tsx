import { useMemo, useState } from "react";
import { ROOM_TYPE_GROUPS } from "@lib/rooms/roomTypeGroups";
import { ROOM_TYPE_GROUP_PRESENTATION } from "@lib/rooms/roomTypeGroupPresentation";
import { Badge, Button, Card } from "@primitives";
import { IconArrowLeft, IconCalendar, IconLayoutGrid, IconListDetails, IconSparkles } from "@tabler/icons-react";
import type { BuildingCmsMap } from "@/types/building-cms";
import type { RoomTypeGroupKey } from "@/types/accommodations";
import type { SearchCriteria, ShapedRoom } from "@/types/mews";
import { BuildingWoodcut } from "./RoomIcons";
import { RoomsListCard, type RoomCardTheme } from "./RoomsListCard";

export interface BuildingExperienceListProps {
  criteria: SearchCriteria;
  rooms: ShapedRoom[];
  imageBaseUrl: string;
  buildings?: BuildingCmsMap;
  topMatchRoomId?: string | null;
  onSelectRoom: (room: ShapedRoom) => void;
  onOpenRoomDetails: (room: ShapedRoom) => void;
  onOpenHelpMeChoose: () => void;
  onBackToSearch: () => void;
}

const themeForIndex = (index: number, total: number): RoomCardTheme => {
  if (total <= 1 || index === 0) return "paper";
  if (index === total - 1) return "lake-forest";
  return "copper";
};

export function BuildingExperienceList({
  criteria,
  rooms,
  imageBaseUrl,
  buildings = {},
  topMatchRoomId = null,
  onSelectRoom,
  onOpenRoomDetails,
  onOpenHelpMeChoose,
  onBackToSearch,
}: BuildingExperienceListProps) {
  const [selectedGroup, setSelectedGroup] = useState<string>("all");
  const [featureFilter, setFeatureFilter] = useState<"all" | "cedar" | "dog" | "fireplace">("all");
  const [layoutMode, setLayoutMode] = useState<"spread" | "catalog">("spread");

  const filteredRooms = useMemo(
    () =>
      rooms.filter((room) => {
        const group = room.merchandising?.roomTypeGroupKey ?? "other";
        if (selectedGroup !== "all" && group !== selectedGroup) return false;
        if (featureFilter === "dog" && room.merchandising?.dogPolicy !== "allowed") return false;
        if (featureFilter === "cedar" && !room.merchandising?.features.outdoorSoak) return false;
        if (featureFilter === "fireplace" && !room.merchandising?.features.fireplace) return false;
        return true;
      }),
    [rooms, selectedGroup, featureFilter],
  );

  const knownKeys = useMemo(() => new Set<string>(ROOM_TYPE_GROUPS.map((g) => g.key)), []);
  const unassignedRooms = useMemo(
    () =>
      filteredRooms.filter(
        (room) => !knownKeys.has(room.merchandising?.roomTypeGroupKey ?? "other"),
      ),
    [filteredRooms, knownKeys],
  );

  return (
    <div className="min-h-screen bg-background pb-24 text-foreground">
      <div className="border-b border-(--bk-border)/20 px-4 pb-6 pt-8 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-400 space-y-6">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <Button
                type="button"
                variant="transparent"
                color="dark"
                size="xs"
                onClick={onBackToSearch}
                leadingIcon={<IconArrowLeft className="size-3.5" aria-hidden="true" />}
                className="mb-2 p-0!"
              >
                Back to Dates
              </Button>
              <h1 className="font-heading text-3xl font-bold uppercase tracking-tight sm:text-5xl">
                Find Your Stay
              </h1>
              <p className="mt-1 max-w-2xl font-body text-sm text-muted-foreground sm:text-base">
                {filteredRooms.length} distinct room experiences available for your dates.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                color="dark"
                size="sm"
                onClick={onOpenHelpMeChoose}
                leadingIcon={<IconSparkles className="size-3.5 text-accent" aria-hidden="true" />}
              >
                Help Me Choose
              </Button>
              <div className="flex items-center gap-1 rounded-full border border-(--bk-border)/30 p-1">
                <Button
                  type="button"
                  variant={layoutMode === "spread" ? "filled" : "transparent"}
                  color="dark"
                  size="xs"
                  onClick={() => setLayoutMode("spread")}
                  leadingIcon={<IconListDetails className="size-3.5" aria-hidden="true" />}
                >
                  Detailed View
                </Button>
                <Button
                  type="button"
                  variant={layoutMode === "catalog" ? "filled" : "transparent"}
                  color="dark"
                  size="xs"
                  onClick={() => setLayoutMode("catalog")}
                  leadingIcon={<IconLayoutGrid className="size-3.5" aria-hidden="true" />}
                >
                  Quick View
                </Button>
              </div>
              <Badge variant="translucent" className="gap-1.5 px-3 py-1.5 font-number text-xs">
                <IconCalendar className="size-3.5" aria-hidden="true" />
                {criteria.checkIn} – {criteria.checkOut} · {criteria.guests} guests
              </Badge>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-(--bk-border)/15 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={selectedGroup === "all" ? "filled" : "outline"}
                color="dark"
                size="xs"
                onClick={() => setSelectedGroup("all")}
              >
                All Buildings
              </Button>
              {ROOM_TYPE_GROUPS.map((group) => (
                <Button
                  key={group.key}
                  type="button"
                  variant={selectedGroup === group.key ? "filled" : "outline"}
                  color="dark"
                  size="xs"
                  onClick={() => setSelectedGroup(group.key)}
                >
                  {buildings[group.key]?.name ?? group.name}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["cedar", "Outdoor Cedar Tub"],
                  ["dog", "Dog-Friendly"],
                  ["fireplace", "Fireplace / Stove"],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  type="button"
                  variant={featureFilter === key ? "filled" : "outline"}
                  color="primary"
                  size="xs"
                  aria-pressed={featureFilter === key}
                  onClick={() => setFeatureFilter((cur) => (cur === key ? "all" : key))}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-400 space-y-16 px-4 py-10 sm:px-6 lg:px-8">
        {filteredRooms.length === 0 ? (
          <Card className="mx-auto max-w-md border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-8 text-center text-card-foreground">
            <h2 className="font-heading text-2xl uppercase">No rooms match those filters</h2>
            <p className="mt-2 font-body text-sm text-card-foreground/65">
              Try clearing the building or feature filter to see all available rooms.
            </p>
            <Button
              type="button"
              variant="filled"
              color="primary"
              size="sm"
              className="mt-5"
              onClick={() => {
                setSelectedGroup("all");
                setFeatureFilter("all");
              }}
            >
              Reset Filters
            </Button>
          </Card>
        ) : null}

        {ROOM_TYPE_GROUPS.map((group) => {
          const groupKey: RoomTypeGroupKey = group.key;
          if (selectedGroup !== "all" && selectedGroup !== groupKey) return null;
          const presentation = ROOM_TYPE_GROUP_PRESENTATION[groupKey];
          const orderIndex = new Map(presentation.roomOrder.map((k, i) => [k, i]));
          const groupRooms = filteredRooms
            .filter((room) => (room.merchandising?.roomTypeGroupKey ?? "other") === groupKey)
            .sort(
              (a, b) =>
                (orderIndex.get(a.merchandising?.key ?? "") ?? 999) -
                (orderIndex.get(b.merchandising?.key ?? "") ?? 999),
            );
          if (groupRooms.length === 0) return null;
          const cms = buildings[groupKey];

          return (
            <section
              key={groupKey}
              className={
                layoutMode === "spread"
                  ? "grid grid-cols-1 items-start gap-8 lg:grid-cols-12"
                  : "space-y-6"
              }
            >
              <div
                className={
                  layoutMode === "spread"
                    ? "flex flex-col items-start gap-4 lg:col-span-4 lg:border-r lg:border-(--bk-border)/20 lg:pr-8"
                    : "flex flex-col gap-3 rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-card p-6 text-card-foreground md:flex-row md:items-center md:justify-between"
                }
              >
                <div className="space-y-2">
                  <BuildingWoodcut group={groupKey} className="size-16" />
                  <h2 className="font-heading text-3xl font-bold uppercase leading-none sm:text-4xl">
                    {cms?.name ?? group.name}
                  </h2>
                  {cms?.subheading ?? presentation.headline ? (
                    <p className="font-label text-xs font-bold uppercase tracking-[0.2em] text-accent">
                      {cms?.subheading ?? presentation.headline}
                    </p>
                  ) : null}
                  {(() => {
                    const heading = (cms?.subheading ?? presentation.headline ?? "").trim();
                    const body = (cms?.shortDescription ?? presentation.paragraphs[0] ?? "").trim();
                    const displayBody = heading && body.startsWith(heading) ? body.slice(heading.length).trim() : body;
                    return displayBody ? (
                      <p className="max-w-xl font-body text-sm leading-relaxed text-muted-foreground">
                        {displayBody}
                      </p>
                    ) : null;
                  })()}
                  {presentation.badge ? (
                    <Badge variant="outline">{presentation.badge}</Badge>
                  ) : null}
                </div>
              </div>

              <div className={layoutMode === "spread" ? "space-y-6 lg:col-span-8" : "grid grid-cols-1 gap-6"}>
                {groupRooms.map((room, idx) => (
                  <RoomsListCard
                    key={room.roomTypeId}
                    room={room}
                    imageBaseUrl={imageBaseUrl}
                    theme={themeForIndex(idx, groupRooms.length)}
                    layout={idx % 2 === 0 ? "left" : "right"}
                    isTopMatch={room.roomTypeId === topMatchRoomId}
                    onSelectRoom={onSelectRoom}
                    onOpenRoomDetails={onOpenRoomDetails}
                  />
                ))}
              </div>
            </section>
          );
        })}

        {unassignedRooms.length > 0 ? (
          <section className="space-y-6 border-t border-(--bk-border)/20 pt-10">
            <div>
              <p className="font-label text-xs uppercase tracking-[0.2em] text-accent">
                Live Inventory
              </p>
              <h2 className="font-heading text-3xl uppercase">Available Rooms</h2>
            </div>
            <div className="space-y-6">
              {unassignedRooms.map((room, idx) => (
                <RoomsListCard
                  key={room.roomTypeId}
                  room={room}
                  imageBaseUrl={imageBaseUrl}
                  theme={themeForIndex(idx, unassignedRooms.length)}
                  layout={idx % 2 === 0 ? "left" : "right"}
                  isTopMatch={room.roomTypeId === topMatchRoomId}
                  onSelectRoom={onSelectRoom}
                  onOpenRoomDetails={onOpenRoomDetails}
                />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
