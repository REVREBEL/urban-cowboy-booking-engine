import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { MultiRoomViewRoomTypeCard, type MultiRoomViewRoomTypeCardProps } from "./MultiRoomViewRoomTypeCard";

export type RoomListItemLayout =
  | "Default"
  | "Row"
  | "CompactRow"
  | "RowReverse"
  | "Row Reverse";

export type MultiRoomViewRoomTypeCardData = MultiRoomViewRoomTypeCardProps & {
  id: string;
};

export interface RoomListItemProps extends HTMLAttributes<HTMLDivElement> {
  className?: string;
  buildingSectionSlot?: ReactNode | null;
  displayBuilding?: boolean;
  layout?: RoomListItemLayout;
  roomTypes: readonly MultiRoomViewRoomTypeCardData[];
}

/**
 * Figma MultiRoomViewListItem component set (1352:15460).
 *
 * Figma explicitly documents the six card slots as illustrative. The React
 * implementation therefore preserves the three Figma layouts while rendering
 * the supplied room collection in order.
 * CompactRow is for a single-room building in a paired list row: building and
 * room stay side by side until the phone breakpoint. Use Row for larger groups.
 */
export const MultiRoomViewListItem = forwardRef<HTMLDivElement, RoomListItemProps>(function MultiRoomViewListItem({
  className = "",
  buildingSectionSlot = null,
  displayBuilding = true,
  layout = "Default",
  roomTypes,
  ...props
}, ref) {
  const normalizedLayout = layout === "Row Reverse" ? "RowReverse" : layout;
  const isDefault = normalizedLayout === "Default";
  const isRowReverse = normalizedLayout === "RowReverse";
  const isCompact = normalizedLayout === "CompactRow";

  const buildingPanel =
    displayBuilding && buildingSectionSlot ? (
      <div
        data-name="BuildingSectionSlot"
        className={[
          "flex shrink-0 flex-col items-center",
          isDefault
            ? "w-full bg-[var(--room-list-building-panel,var(--alpine-linen-fade))] p-[32px]"
            : [
                "w-full self-stretch justify-center overflow-hidden rounded-control-xs bg-[var(--room-list-building-panel,var(--secondary-foreground))] py-10 [&_[data-name=ContentWrapper]]:gap-3 [&_[data-name=BuildingDecriptionWrapper]]:gap-5",
                isCompact ? "min-w-0 order-none" : "order-1 xl:min-w-px xl:max-w-[350px] xl:flex-[1_0_0]",
                isRowReverse
                  ? "px-[10px] xl:order-2"
                  : isCompact ? "px-5" : "px-[20px] xl:order-1",
              ].join(" "),
        ].join(" ")}
      >
        {buildingSectionSlot}
      </div>
    ) : null;

  const list = (
    <div
      data-name="List"
      className={[
        "flex flex-wrap",
        isDefault
          ? "w-full items-start gap-[20px]"
          : [
              "order-2 w-full min-w-0 content-center items-stretch gap-[15px] [&>article]:min-w-0 [&>article]:max-w-none [&>article]:flex-[1_1_350px] [&_[data-name=RoomTypeImage]]:max-w-none [&_[data-name=BuildingContentWrapper]]:max-w-none",
              isCompact ? "sm:contents [&>article]:order-2" : "sm:contents [&>article]:order-2 xl:flex xl:flex-[1_0_0]",
              isRowReverse
                ? "justify-start xl:order-1 xl:justify-end"
                : "justify-start xl:order-2",
            ].join(" "),
      ].join(" ")}
    >
      {roomTypes.map(({ id, ...roomType }) => (
        <MultiRoomViewRoomTypeCard key={id} {...roomType} />
      ))}
    </div>
  );

  return (
    <div
      {...props}
      ref={ref}
      data-figma-node={
        isDefault ? "1352:2645" : isRowReverse ? "1378:17281" : "1352:15461"
      }
      data-layout={layout}
      data-layout-normalized={normalizedLayout}
      className={[
        "w-full",
        isDefault
          ? "flex max-w-[1460px] flex-col items-start gap-[30px] py-[20px]"
          : [
              "grid max-w-none grid-cols-1 items-stretch gap-5 bg-primary-foreground py-5 sm:grid-cols-2",
              isCompact ? "h-full" : "xl:flex xl:flex-row xl:items-center",
              "px-0",
            ].join(" "),
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {buildingPanel}
      {list}
    </div>
  );
});

export default MultiRoomViewListItem;
