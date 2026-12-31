import { type ReactNode } from "react";
import { Card } from "@primitives";
import { packBuildingRows } from "@lib/rooms/roomView";
import {
  MultiRoomViewRoomTypeCard,
  type MultiRoomViewRoomTypeCardProps,
} from "./MultiRoomViewRoomTypeCard";

export interface MultiRoomViewRoomData extends MultiRoomViewRoomTypeCardProps {
  id: string;
}

export interface MultiRoomViewListItemProps {
  buildingSectionSlot: ReactNode;
  roomTypes: readonly MultiRoomViewRoomData[];
  className?: string;
}

export function MultiRoomViewListItem({
  buildingSectionSlot,
  roomTypes,
  className = "",
}: MultiRoomViewListItemProps) {
  return (
    <div
      className={`grid grid-cols-1 gap-4 rounded-card border-(length:--bk-card-border-width) border-(--bk-border)/40 bg-card/90 p-4 text-card-foreground lg:grid-cols-12 ${className}`}
    >
      <div className="lg:col-span-3">{buildingSectionSlot}</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-9 xl:grid-cols-3">
        {roomTypes.map(({ id, ...room }) => (
          <MultiRoomViewRoomTypeCard key={id} fit="row" {...room} />
        ))}
      </div>
    </div>
  );
}

export interface MultiRoomViewFittedBuilding {
  id: string;
  buildingName: string;
  buildingSectionSlot: ReactNode;
  roomTypes: readonly MultiRoomViewRoomData[];
}

export function MultiRoomViewFittedGrid({
  buildings,
  columns = 4,
}: {
  buildings: readonly MultiRoomViewFittedBuilding[];
  columns?: number;
}) {
  const packed = packBuildingRows(
    buildings.map((building) => ({ ...building, size: 1 + building.roomTypes.length })),
    columns,
  );

  return (
    <div
      className="grid gap-4"
      style={{ gridTemplateColumns: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))` }}
    >
      {packed.map(({ block, startsRow }) => (
        <section key={block.id} aria-label={block.buildingName} className="contents">
          <Card
            className="flex min-w-0 items-center justify-center border-(length:--bk-card-border-width) border-(--bk-border) bg-secondary/40 p-3 text-card-foreground"
            style={startsRow ? { gridColumnStart: 1 } : undefined}
          >
            {block.buildingSectionSlot}
          </Card>
          {block.roomTypes.map(({ id, ...room }) => (
            <MultiRoomViewRoomTypeCard key={id} className="min-w-0" fit="row" {...room} />
          ))}
        </section>
      ))}
    </div>
  );
}
