import type { ReactNode } from "react";
import { BuildingWoodcut } from "./RoomIcons";
import type { RoomTypeGroupKey } from "@/types/accommodations";

export type BuildingDescriptionLayout = "StackedCenter" | "Row" | "Row Reverse" | "StackedLeft";

export interface MultiRoomViewBuildingProps {
  className?: string;
  buildingName: string;
  buildingDescription?: string | null;
  buildingTagline?: string | null;
  groupKey?: RoomTypeGroupKey;
  displayBuildingIcon?: boolean;
  layout?: BuildingDescriptionLayout;
  buildingIconSlot?: ReactNode | null;
}

export function MultiRoomViewBuilding({
  className = "",
  buildingName,
  buildingDescription,
  buildingTagline,
  groupKey = "alpine",
  displayBuildingIcon = false,
  layout = "Row",
  buildingIconSlot = null,
}: MultiRoomViewBuildingProps) {
  const icon = displayBuildingIcon ? (
    <div className="shrink-0">{buildingIconSlot ?? <BuildingWoodcut group={groupKey} className="size-20" />}</div>
  ) : null;

  const isCentered = layout === "StackedCenter";
  const isRow = layout === "Row" || layout === "Row Reverse";

  return (
    <div
      className={[
        "flex w-full gap-4 p-4 text-card-foreground",
        isRow ? "flex-col items-start md:flex-row md:items-center" : "flex-col",
        isCentered ? "items-center text-center" : "items-start text-left",
        layout === "Row Reverse" ? "md:flex-row-reverse" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {icon}
      <div className="min-w-0 space-y-2">
        <h2 className="font-heading text-2xl font-bold uppercase leading-tight tracking-tight text-card-foreground">
          {buildingName}
        </h2>
        {buildingDescription ? (
          <p className="font-body text-xs leading-relaxed text-card-foreground/75">
            {buildingDescription}
          </p>
        ) : null}
        {buildingTagline ? (
          <p className="font-label text-xs uppercase tracking-wider text-card-foreground/65">
            {buildingTagline}
          </p>
        ) : null}
      </div>
    </div>
  );
}
