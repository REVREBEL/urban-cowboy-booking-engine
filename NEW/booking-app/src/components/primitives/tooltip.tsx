import * as React from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const TooltipProvider = BaseTooltip.Provider;
export const TooltipRoot = BaseTooltip.Root;
export const TooltipTrigger = BaseTooltip.Trigger;
export const TooltipPortal = BaseTooltip.Portal;
export const TooltipPositioner = BaseTooltip.Positioner;

export interface TooltipPopupProps extends BaseTooltip.Popup.Props {}

export function TooltipPopup({ className, ...props }: TooltipPopupProps) {
  const baseClasses =
    "z-50 max-w-xs origin-(--transform-origin) rounded-card-xs bg-foreground px-2.5 py-1.5 font-body text-(length:--text-xs) leading-snug text-background shadow-float transition-[transform,opacity] duration-150 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseTooltip.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseTooltip.Popup data-slot="tooltip-popup" className={resolvedClassName} {...props} />;
}

export interface TooltipArrowProps extends BaseTooltip.Arrow.Props {}

export function TooltipArrow({ className, ...props }: TooltipArrowProps) {
  const baseClasses =
    "flex data-[side=top]:-bottom-1.5 data-[side=bottom]:-top-1.5 data-[side=left]:-right-1.5 data-[side=right]:-left-1.5 data-[side=top]:rotate-180 data-[side=left]:rotate-90 data-[side=right]:-rotate-90";

  const resolvedClassName: BaseTooltip.Arrow.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseTooltip.Arrow data-slot="tooltip-arrow" className={resolvedClassName} {...props}>
      <svg width="10" height="5" viewBox="0 0 10 5" fill="none" aria-hidden="true">
        <path d="M0 5L5 0L10 5H0Z" className="fill-foreground" />
      </svg>
    </BaseTooltip.Arrow>
  );
}

export interface TooltipContentProps extends BaseTooltip.Popup.Props {
  side?: BaseTooltip.Positioner.Props["side"];
  align?: BaseTooltip.Positioner.Props["align"];
  sideOffset?: number;
  showArrow?: boolean;
}

export function TooltipContent({
  side = "top",
  align = "center",
  sideOffset = 8,
  showArrow = true,
  children,
  className,
  ...props
}: TooltipContentProps) {
  return (
    <BaseTooltip.Portal>
      <BaseTooltip.Positioner side={side} align={align} sideOffset={sideOffset} className="z-50">
        <TooltipPopup className={className} {...props}>
          {showArrow ? <TooltipArrow /> : null}
          {children}
        </TooltipPopup>
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  );
}

export interface TooltipProps extends BaseTooltip.Root.Props {
  content?: React.ReactNode;
  side?: BaseTooltip.Positioner.Props["side"];
  align?: BaseTooltip.Positioner.Props["align"];
  sideOffset?: number;
  showArrow?: boolean;
  contentClassName?: BaseTooltip.Popup.Props["className"];
}

export function Tooltip({
  content,
  side = "top",
  align = "center",
  sideOffset = 8,
  showArrow = true,
  contentClassName,
  children,
  ...props
}: TooltipProps) {
  if (content === undefined) {
    return <BaseTooltip.Root {...props}>{children}</BaseTooltip.Root>;
  }

  const renderContent = (trigger: React.ReactNode) => (
    <>
      {trigger}
      <TooltipContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        showArrow={showArrow}
        className={contentClassName}
      >
        {content}
      </TooltipContent>
    </>
  );
  return (
    <BaseTooltip.Root {...props}>
      {typeof children === "function" ? (payload) => renderContent(children(payload)) : renderContent(children)}
    </BaseTooltip.Root>
  );
}

Tooltip.displayName = "Tooltip";
TooltipPopup.displayName = "TooltipPopup";
TooltipArrow.displayName = "TooltipArrow";
TooltipContent.displayName = "TooltipContent";
