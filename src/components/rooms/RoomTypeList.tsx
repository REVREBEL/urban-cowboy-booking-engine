import { forwardRef, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { groupBuildingRows } from "./groupBuildingRows";
import { ROOM_GRID_FRAME } from "./roomGridFrame";
import { MultiRoomViewBuilding } from "./MultiRoomViewBuilding";
import { BuildingIcon } from "./BuildingIcon";
import { MultiRoomViewListItem, type MultiRoomViewRoomTypeCardData as RoomTypeCardData } from "./MultiRoomViewListItem";

export interface RoomTypeListProps extends HTMLAttributes<HTMLDivElement> {
  className?: string;
  buildingGroup1?: ReactNode | null;
  buildingGroup2?: ReactNode | null;
  buildingGroup3?: ReactNode | null;
  /** Live booking results can supply any number of building groups. */
  buildingGroups?: readonly ReactNode[];
  /** Counts aligned with buildingGroups; adjacent single-room groups share a wide row. */
  buildingRoomCounts?: readonly number[];
}

const DEFAULT_BUILDING_DESCRIPTION =
  "Built into the hillside above the Lodge, Alpine is home to ten of The Cowboy's most iconic rooms. Every suite pairs a freestanding clawfoot tub in front of a picture window, with the forest and mountains doing the decorating outside.";

const DEFAULT_BUILDING_TAGLINE =
  "This is Where you Come to Soak, Slow Down and Disappear for a While.";

const makeDefaultRoomTypes = (prefix: string): RoomTypeCardData[] =>
  Array.from({ length: 6 }, (_, index) => ({
    id: prefix + "-" + (index + 1),
    buildingName: "Opa's Cabin",
    numberOfBeds: "8 beds",
    price: "$596",
    roomTypeName: "Opa's Cabin 4 Bedroom",
    state: index === 3 ? "Focus" : "Default",
  }));

const buildingCopy = {
  buildingName: "Alpine",
  buildingDescription: DEFAULT_BUILDING_DESCRIPTION,
  buildingTagline: DEFAULT_BUILDING_TAGLINE,
};

const DEFAULT_BUILDING_GROUP_1 = (
  <MultiRoomViewListItem
    layout="Row"
    className="[--room-list-building-panel:transparent]"
    roomTypes={makeDefaultRoomTypes("figma-group-1")}
    buildingSectionSlot={
      <MultiRoomViewBuilding
        {...buildingCopy}
        layout="StackedCenter"
        className="[--building-name-color:var(--paper)] [--building-description-color:var(--paper)] [--building-tagline-color:var(--alpine-linen)]"
      />
    }
  />
);

const DEFAULT_BUILDING_GROUP_2 = (
  <MultiRoomViewListItem
    layout="Row"
    roomTypes={makeDefaultRoomTypes("figma-group-2")}
    buildingSectionSlot={
      <MultiRoomViewBuilding
        {...buildingCopy}
        layout="StackedCenter"
        displayBuildingIcon
        buildingIconSlot={<BuildingIcon buildingName="Alpine" />}
      />
    }
  />
);

const DEFAULT_BUILDING_GROUP_3 = (
  <MultiRoomViewListItem
    layout="Row"
    roomTypes={makeDefaultRoomTypes("figma-group-3")}
    buildingSectionSlot={
      <MultiRoomViewBuilding {...buildingCopy} layout="StackedCenter" />
    }
  />
);

/**
 * Figma MultiRoomViewList component (1352:14825).
 *
 * Figma exposes three BuildingGroup slots. Each default group is a Row
 * MultiRoomViewListItem resized to the 1513px list frame, matching the source instances.
 * Supply buildingRoomCounts with live buildingGroups to pair adjacent one-room
 * buildings on wide screens. Omit counts to retain the original full-width groups.
 */
export const MultiRoomViewList = forwardRef<HTMLDivElement, RoomTypeListProps>(function MultiRoomViewList({
  className = "",
  buildingGroup1 = null,
  buildingGroup2 = null,
  buildingGroup3 = null,
  buildingGroups,
  buildingRoomCounts,
  ...props
}, ref) {
  const groups = buildingGroups ?? [
    buildingGroup1 ?? DEFAULT_BUILDING_GROUP_1,
    buildingGroup2 ?? DEFAULT_BUILDING_GROUP_2,
    buildingGroup3 ?? DEFAULT_BUILDING_GROUP_3,
  ];

  return (
    <div
      data-figma-node="1352:14825"
      data-name="MultiRoomViewList"
      ref={ref}
      {...props}
      className={["w-full bg-primary-foreground", className].filter(Boolean).join(" ")}
    >
      {/* Background runs to both screen edges; the capped, padded inner keeps
          the cards inward once the layout expands. */}
      <div className={`${ROOM_GRID_FRAME} flex flex-col items-center gap-15`}>
        {groupBuildingRows(groups.map((_, index) => buildingRoomCounts?.[index] ?? 0)).map((row) => (
          <div key={row.join("-")} data-name="BuildingRow" className="grid w-full grid-cols-1 items-stretch gap-5 min-[1440px]:grid-cols-[repeat(var(--building-row-groups),minmax(0,1fr))]" style={{ "--building-row-groups": row.length } as CSSProperties}>
          {row.map((index) => (
          <div
            key={index}
            data-name={`BuildingGroup${index + 1}`}
            className="flex min-w-0 w-full shrink-0 flex-col items-stretch overflow-clip"
          >
            {groups[index]}
          </div>
          ))}
          </div>
        ))}
      </div>
    </div>
  );
});

export default MultiRoomViewList;
