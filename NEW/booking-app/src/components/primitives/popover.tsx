import * as React from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const Popover = BasePopover.Root;
export const PopoverRoot = BasePopover.Root;
export const PopoverTrigger = BasePopover.Trigger;
export const PopoverBackdrop = BasePopover.Backdrop;
export const PopoverPortal = BasePopover.Portal;
export const PopoverPositioner = BasePopover.Positioner;
export const PopoverClose = BasePopover.Close;

export interface PopoverPopupProps extends BasePopover.Popup.Props {}

export function PopoverPopup({ className, ...props }: PopoverPopupProps) {
  const baseClasses =
    "z-50 w-72 origin-(--transform-origin) rounded-card border-(length:--bk-card-border-width) border-(--bk-border) bg-popover p-(--bk-card-ptb-compact) text-popover-foreground shadow-float outline-none transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BasePopover.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BasePopover.Popup data-slot="popover-popup" className={resolvedClassName} {...props} />;
}

export interface PopoverArrowProps extends BasePopover.Arrow.Props {}

export function PopoverArrow({ className, ...props }: PopoverArrowProps) {
  const baseClasses =
    "flex data-[side=top]:-bottom-1.5 data-[side=bottom]:-top-1.5 data-[side=left]:-right-1.5 data-[side=right]:-left-1.5 data-[side=top]:rotate-180 data-[side=left]:rotate-90 data-[side=right]:-rotate-90";

  const resolvedClassName: BasePopover.Arrow.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BasePopover.Arrow data-slot="popover-arrow" className={resolvedClassName} {...props}>
      <svg width="12" height="6" viewBox="0 0 12 6" fill="none" aria-hidden="true">
        <path d="M0 6L6 0L12 6H0Z" className="fill-popover stroke-(--bk-border)" />
      </svg>
    </BasePopover.Arrow>
  );
}

export interface PopoverTitleProps extends BasePopover.Title.Props {}

export function PopoverTitle({ className, ...props }: PopoverTitleProps) {
  const baseClasses =
    "font-headline text-(length:--bk-heading-font-size-xs) font-semibold text-popover-foreground";

  const resolvedClassName: BasePopover.Title.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BasePopover.Title data-slot="popover-title" className={resolvedClassName} {...props} />;
}

export interface PopoverDescriptionProps extends BasePopover.Description.Props {}

export function PopoverDescription({ className, ...props }: PopoverDescriptionProps) {
  const baseClasses =
    "font-body text-(length:--text-xs) leading-relaxed text-(--bk-muted-foreground)";

  const resolvedClassName: BasePopover.Description.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BasePopover.Description
      data-slot="popover-description"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface PopoverContentProps extends BasePopover.Popup.Props {
  side?: BasePopover.Positioner.Props["side"];
  align?: BasePopover.Positioner.Props["align"];
  sideOffset?: number;
  showArrow?: boolean;
}

export function PopoverContent({
  side = "bottom",
  align = "center",
  sideOffset = 8,
  showArrow = false,
  className,
  children,
  ...props
}: PopoverContentProps) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
        <PopoverPopup className={className} {...props}>
          {showArrow ? <PopoverArrow /> : null}
          {children}
        </PopoverPopup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}

PopoverPopup.displayName = "PopoverPopup";
PopoverArrow.displayName = "PopoverArrow";
PopoverTitle.displayName = "PopoverTitle";
PopoverDescription.displayName = "PopoverDescription";
PopoverContent.displayName = "PopoverContent";
