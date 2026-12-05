import type { ReactNode } from "react";
import { Button } from "@/components/ui/Button";

const DEFAULT_ROOM_TYPE_IMAGE_SRC =
  "https://cdn.prod.website-files.com/6abc810fd801e90511049adb/6ac89730346974fa55ed2a44_Opas%20Cabing%20Living%20Room-2.jpg";

export type MultiRoomViewRoomTypeCardState = "Default" | "Focus";

export interface MultiRoomViewRoomTypeCardProps {
  className?: string;
  buildingName: string;
  roomTypeImage?: ReactNode | null;
  numberOfBeds: string;
  price: string;
  priceCaption?: string;
  roomTypeName: string;
  state?: MultiRoomViewRoomTypeCardState;
  onSelect?: () => void;
  onOpenDetails?: () => void;
  /** Optional replacement for the card's design-system action buttons. */
  actionsSlot?: ReactNode | null;
  /** "row" stretches to the grid row, top-aligns content and pins actions to the bottom so neighbours align. */
  fit?: "content" | "row";
}

/**
 * Figma MultiRoomViewRoomTypeCard component set (1352:14810).
 *
 * RoomTypeImage remains a slot, matching Figma, so production callers control
 * the actual media rather than the component inventing image behavior.
 */
export function MultiRoomViewRoomTypeCard({
  className = "",
  buildingName,
  roomTypeImage = null,
  numberOfBeds,
  price,
  priceCaption,
  roomTypeName,
  state = "Default",
  onSelect,
  onOpenDetails,
  actionsSlot = null,
  fit = "content",
}: MultiRoomViewRoomTypeCardProps) {
  const isFocus = state === "Focus";
  const isRow = fit === "row";
  const actionSize = isRow ? "room-card-fitted" : "room-card";

  return (
    <article
      data-figma-node={isFocus ? "1352:14811" : "1352:2574"}
      data-state={state}
      className={[
        "flex min-h-[295.5px] w-full max-w-[350px] flex-col items-center rounded-[5.122px] p-[17.073px]",
        isRow ? "h-full justify-start" : "justify-center",
        isFocus ? "bg-accent" : "bg-primary-foreground",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div
        data-name="RoomTypeCardWrapper"
        className={["flex w-full flex-col items-center gap-[12.805px] rounded-[8.537px]", isRow ? "flex-1 justify-start" : "shrink-0 justify-center"].join(" ")}
      >
        <div
          data-name="RoomTypeImage"
          className="relative aspect-[314.146/209.426] w-full max-w-[314.146px] shrink-0 overflow-hidden rounded-[6.829px] bg-smoke"
        >
          {roomTypeImage ?? (
            <img
              src={DEFAULT_ROOM_TYPE_IMAGE_SRC}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 block size-full max-w-none rounded-[6.829px] object-contain"
            />
          )}
        </div>

        <div
          data-name="RoomTypeTextWrapper"
          className={["flex w-full flex-col items-start gap-[5.122px]", isRow ? "flex-1" : "shrink-0"].join(" ")}
        >
          <div
            data-name="RoomTypeContentWrapper"
            className="grid w-full shrink-0 grid-cols-10 gap-[8.537px]"
          >
            <div
              data-name="Headline"
              className="col-span-7 flex shrink-0 flex-col items-start justify-self-stretch overflow-clip self-start"
            >
              <h3
                className={[
                  "w-full shrink-0 font-heading text-[20.488px] font-normal leading-none tracking-[0.6031px] uppercase [word-break:break-word]",
                  isFocus ? "[color:var(--paper-50)]" : "text-mist",
                ].join(" ")}
              >
                {roomTypeName}
              </h3>
            </div>

            <div
              className={[
                "col-span-3 shrink-0 self-center justify-self-stretch text-right font-number text-[11.951px] font-normal leading-none tracking-[0.6031px] uppercase [word-break:break-word]",
                isFocus ? "[color:var(--paper-50)]" : "text-mist",
              ].join(" ")}
            >
              <p className="min-[1760px]:text-[15px]">{price}</p>
              {priceCaption && <p className="mt-1.5 text-[10px] leading-[1.35] tracking-[0.02em] min-[1760px]:text-[11px]">{priceCaption.split(" · ").map((part) => <span key={part} className="block whitespace-nowrap">{part}</span>)}</p>}
            </div>
          </div>

          <div
            data-name="BuildingContentWrapper"
            className={[
              "isolate flex w-full max-w-[314.146px] min-w-0 flex-wrap items-start font-label text-[13.659px] font-normal leading-none tracking-[0.6031px] uppercase [word-break:break-word]",
              isFocus ? "text-paper" : "text-alpine-linen-fade",
            ].join(" ")}
          >
            <p className="min-w-0 break-words z-[3]">{buildingName}</p>
            <p className="w-[17.073px] shrink-0 text-center z-[2]">·</p>
            <p className="min-w-0 break-words z-[1]">{numberOfBeds}</p>
          </div>

          {(actionsSlot || onSelect || onOpenDetails) && (
            <div className={["flex w-full gap-2 pt-5", isRow ? "mt-auto" : "flex-wrap"].join(" ")}>
              {actionsSlot ?? (
                <>
                  {onSelect && (
                    <Button
                      type="button"
                      onClick={onSelect}
                      variant="filled"
                      colorScheme="light"
                      size={actionSize}
                      className="min-w-0 grow"
                    >
                      Select Room
                    </Button>
                  )}
                  {onOpenDetails && (
                    <Button
                      type="button"
                      onClick={onOpenDetails}
                      variant="outline"
                      colorScheme="paper"
                      borderColor="background"
                      size={actionSize}
                      className="min-w-0 grow"
                    >
                      View Details
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export default MultiRoomViewRoomTypeCard;
