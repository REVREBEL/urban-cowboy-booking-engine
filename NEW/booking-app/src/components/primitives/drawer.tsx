import * as React from "react";
import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { IconX } from "@tabler/icons-react";

export type DrawerDirection = "down" | "up" | "left" | "right";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const DrawerProvider = BaseDrawer.Provider;
export const DrawerIndentBackground = BaseDrawer.IndentBackground;
export const DrawerIndent = BaseDrawer.Indent;
export const Drawer = BaseDrawer.Root;
export const DrawerRoot = BaseDrawer.Root;
export const DrawerTrigger = BaseDrawer.Trigger;
export const DrawerSwipeArea = BaseDrawer.SwipeArea;
export const DrawerPortal = BaseDrawer.Portal;
export const DrawerClose = BaseDrawer.Close;

export interface DrawerBackdropProps extends BaseDrawer.Backdrop.Props {}

export function DrawerBackdrop({ className, ...props }: DrawerBackdropProps) {
  const baseClasses =
    "fixed inset-0 z-50 bg-foreground/45 backdrop-blur-xs transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseDrawer.Backdrop.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDrawer.Backdrop data-slot="drawer-backdrop" className={resolvedClassName} {...props} />
  );
}

export interface DrawerViewportProps extends BaseDrawer.Viewport.Props {}

export function DrawerViewport({ className, ...props }: DrawerViewportProps) {
  const baseClasses = "fixed inset-0 z-50 flex";

  const resolvedClassName: BaseDrawer.Viewport.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDrawer.Viewport data-slot="drawer-viewport" className={resolvedClassName} {...props} />
  );
}

const DIRECTION_POPUP_CLASSES: Record<DrawerDirection, string> = {
  down: "mt-auto w-full max-h-[85vh] rounded-t-modal border-t-(length:--bk-card-border-width) translate-y-(--drawer-swipe-movement-y,0px) data-[starting-style]:translate-y-full data-[ending-style]:translate-y-full",
  up: "mb-auto w-full max-h-[85vh] rounded-b-modal border-b-(length:--bk-card-border-width) translate-y-(--drawer-swipe-movement-y,0px) data-[starting-style]:-translate-y-full data-[ending-style]:-translate-y-full",
  left: "mr-auto h-full w-full max-w-sm rounded-r-modal border-r-(length:--bk-card-border-width) translate-x-(--drawer-swipe-movement-x,0px) data-[starting-style]:-translate-x-full data-[ending-style]:-translate-x-full",
  right:
    "ml-auto h-full w-full max-w-sm rounded-l-modal border-l-(length:--bk-card-border-width) translate-x-(--drawer-swipe-movement-x,0px) data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full",
};

export interface DrawerPopupProps extends BaseDrawer.Popup.Props {
  direction?: DrawerDirection;
}

export function DrawerPopup({ direction = "down", className, ...props }: DrawerPopupProps) {
  const baseClasses = joinClasses(
    "relative z-50 flex flex-col border-(--bk-border) bg-card text-card-foreground shadow-2xl outline-none transition-transform duration-250 ease-out data-[swiping]:transition-none",
    DIRECTION_POPUP_CLASSES[direction],
  );

  const resolvedClassName: BaseDrawer.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDrawer.Popup
      data-slot="drawer-popup"
      data-direction={direction}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DrawerContentProps extends DrawerPopupProps {
  showHandle?: boolean;
  showCloseButton?: boolean;
}

export function DrawerContent({
  direction = "down",
  showHandle = true,
  showCloseButton = false,
  className,
  children,
  ...props
}: DrawerContentProps) {
  const isVertical = direction === "down" || direction === "up";

  return (
    <BaseDrawer.Portal>
      <DrawerBackdrop />
      <DrawerViewport>
        <DrawerPopup direction={direction} className={className} {...props}>
          {showHandle && isVertical ? (
            <div
              aria-hidden="true"
              className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-border"
            />
          ) : null}
          <BaseDrawer.Content
            data-slot="drawer-content"
            className="flex min-h-0 flex-1 flex-col gap-(--bk-section-gap) overflow-y-auto px-(--bk-card-plr) py-(--bk-card-ptb)"
          >
            {children}
          </BaseDrawer.Content>
          {showCloseButton ? (
            <BaseDrawer.Close
              aria-label="Close drawer"
              data-slot="drawer-close"
              className="absolute top-4 right-4 inline-flex size-8 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
            >
              <IconX data-slot="icon" aria-hidden="true" className="size-4" />
            </BaseDrawer.Close>
          ) : null}
        </DrawerPopup>
      </DrawerViewport>
    </BaseDrawer.Portal>
  );
}

export interface DrawerHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function DrawerHeader({ className, ...props }: DrawerHeaderProps) {
  return (
    <div
      data-slot="drawer-header"
      className={joinClasses("flex flex-col gap-1.5 text-left", className)}
      {...props}
    />
  );
}

export interface DrawerFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function DrawerFooter({ className, ...props }: DrawerFooterProps) {
  return (
    <div
      data-slot="drawer-footer"
      className={joinClasses("mt-auto flex flex-col gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export interface DrawerTitleProps extends BaseDrawer.Title.Props {}

export function DrawerTitle({ className, ...props }: DrawerTitleProps) {
  const baseClasses =
    "font-headline text-(length:--bk-heading-font-size-md) font-semibold leading-snug text-card-foreground";

  const resolvedClassName: BaseDrawer.Title.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseDrawer.Title data-slot="drawer-title" className={resolvedClassName} {...props} />;
}

export interface DrawerDescriptionProps extends BaseDrawer.Description.Props {}

export function DrawerDescription({ className, ...props }: DrawerDescriptionProps) {
  const baseClasses =
    "font-body text-(length:--text-sm) leading-relaxed text-(--bk-muted-foreground)";

  const resolvedClassName: BaseDrawer.Description.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDrawer.Description data-slot="drawer-description" className={resolvedClassName} {...props} />
  );
}

DrawerBackdrop.displayName = "DrawerBackdrop";
DrawerViewport.displayName = "DrawerViewport";
DrawerPopup.displayName = "DrawerPopup";
DrawerContent.displayName = "DrawerContent";
DrawerHeader.displayName = "DrawerHeader";
DrawerFooter.displayName = "DrawerFooter";
DrawerTitle.displayName = "DrawerTitle";
DrawerDescription.displayName = "DrawerDescription";
