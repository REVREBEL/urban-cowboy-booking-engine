import * as React from "react";
import { PreviewCard as BasePreviewCard } from "@base-ui/react/preview-card";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const HoverCard = BasePreviewCard.Root;
export const HoverCardRoot = BasePreviewCard.Root;
export const HoverCardTrigger = BasePreviewCard.Trigger;
export const HoverCardPortal = BasePreviewCard.Portal;
export const HoverCardPositioner = BasePreviewCard.Positioner;

export interface HoverCardPopupProps extends BasePreviewCard.Popup.Props {}

export function HoverCardPopup({ className, ...props }: HoverCardPopupProps) {
  const baseClasses =
    "z-50 w-80 origin-(--transform-origin) rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-(--bk-card-ptb-compact) text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BasePreviewCard.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BasePreviewCard.Popup data-slot="hover-card-popup" className={resolvedClassName} {...props} />
  );
}

export interface HoverCardArrowProps extends BasePreviewCard.Arrow.Props {}

export function HoverCardArrow({ className, ...props }: HoverCardArrowProps) {
  const baseClasses =
    "flex data-[side=top]:-bottom-1.5 data-[side=bottom]:-top-1.5 data-[side=left]:-right-1.5 data-[side=right]:-left-1.5 data-[side=top]:rotate-180 data-[side=left]:rotate-90 data-[side=right]:-rotate-90";

  const resolvedClassName: BasePreviewCard.Arrow.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BasePreviewCard.Arrow data-slot="hover-card-arrow" className={resolvedClassName} {...props}>
      <svg width="12" height="6" viewBox="0 0 12 6" fill="none" aria-hidden="true">
        <path d="M0 6L6 0L12 6H0Z" className="fill-popover stroke-(--bk-border)" />
      </svg>
    </BasePreviewCard.Arrow>
  );
}

export interface HoverCardContentProps extends BasePreviewCard.Popup.Props {
  side?: BasePreviewCard.Positioner.Props["side"];
  align?: BasePreviewCard.Positioner.Props["align"];
  sideOffset?: number;
  showArrow?: boolean;
}

export function HoverCardContent({
  side = "bottom",
  align = "center",
  sideOffset = 8,
  showArrow = false,
  className,
  children,
  ...props
}: HoverCardContentProps) {
  return (
    <BasePreviewCard.Portal>
      <BasePreviewCard.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
        <HoverCardPopup className={className} {...props}>
          {showArrow ? <HoverCardArrow /> : null}
          {children}
        </HoverCardPopup>
      </BasePreviewCard.Positioner>
    </BasePreviewCard.Portal>
  );
}

HoverCardPopup.displayName = "HoverCardPopup";
HoverCardArrow.displayName = "HoverCardArrow";
HoverCardContent.displayName = "HoverCardContent";
