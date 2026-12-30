import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { IconX } from "@tabler/icons-react";

export type SheetSide = "top" | "right" | "bottom" | "left";

export type SheetSize = "sm" | "md" | "lg" | "xl" | "full";

const HORIZONTAL_SIZE_CLASSES: Record<SheetSize, string> = {
  sm: "max-w-xs",
  md: "max-w-sm",
  lg: "max-w-lg",
  xl: "max-w-2xl",
  full: "max-w-full",
};

const VERTICAL_SIZE_CLASSES: Record<SheetSize, string> = {
  sm: "max-h-[30vh]",
  md: "max-h-[45vh]",
  lg: "max-h-[65vh]",
  xl: "max-h-[85vh]",
  full: "max-h-screen",
};

const SIDE_CLASSES: Record<SheetSide, string> = {
  top: "inset-x-0 top-0 w-full border-b-(length:--bk-card-border-width) rounded-b-modal data-[starting-style]:-translate-y-full data-[ending-style]:-translate-y-full",
  bottom:
    "inset-x-0 bottom-0 w-full border-t-(length:--bk-card-border-width) rounded-t-modal data-[starting-style]:translate-y-full data-[ending-style]:translate-y-full",
  left: "inset-y-0 left-0 h-full w-full border-r-(length:--bk-card-border-width) rounded-r-modal data-[starting-style]:-translate-x-full data-[ending-style]:-translate-x-full",
  right:
    "inset-y-0 right-0 h-full w-full border-l-(length:--bk-card-border-width) rounded-l-modal data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const Sheet = BaseDialog.Root;
export const SheetRoot = BaseDialog.Root;
export const SheetTrigger = BaseDialog.Trigger;
export const SheetPortal = BaseDialog.Portal;
export const SheetClose = BaseDialog.Close;

export interface SheetBackdropProps extends BaseDialog.Backdrop.Props {}

export function SheetBackdrop({ className, ...props }: SheetBackdropProps) {
  const baseClasses =
    "fixed inset-0 z-50 bg-foreground/45 backdrop-blur-xs transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseDialog.Backdrop.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseDialog.Backdrop data-slot="sheet-backdrop" className={resolvedClassName} {...props} />;
}

export interface SheetPopupProps extends BaseDialog.Popup.Props {
  side?: SheetSide;
  size?: SheetSize;
}

export function SheetPopup({
  side = "right",
  size = "md",
  className,
  ...props
}: SheetPopupProps) {
  const isHorizontalEdge = side === "left" || side === "right";
  const baseClasses = joinClasses(
    "fixed z-50 flex flex-col gap-(--bk-section-gap) border-(--bk-border) bg-card px-(--bk-card-plr) py-(--bk-card-ptb) text-card-foreground shadow-2xl outline-none transition-transform duration-250 ease-out overflow-y-auto",
    SIDE_CLASSES[side],
    isHorizontalEdge ? HORIZONTAL_SIZE_CLASSES[size] : VERTICAL_SIZE_CLASSES[size],
  );

  const resolvedClassName: BaseDialog.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDialog.Popup
      data-slot="sheet-popup"
      data-side={side}
      data-size={size}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface SheetContentProps extends SheetPopupProps {
  showCloseButton?: boolean;
}

export function SheetContent({
  side = "right",
  size = "md",
  showCloseButton = true,
  className,
  children,
  ...props
}: SheetContentProps) {
  return (
    <BaseDialog.Portal>
      <SheetBackdrop />
      <SheetPopup side={side} size={size} className={className} {...props}>
        {children}
        {showCloseButton ? (
          <BaseDialog.Close
            aria-label="Close panel"
            data-slot="sheet-close"
            className="absolute top-4 right-4 inline-flex size-8 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
          >
            <IconX data-slot="icon" aria-hidden="true" className="size-4" />
          </BaseDialog.Close>
        ) : null}
      </SheetPopup>
    </BaseDialog.Portal>
  );
}

export interface SheetHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SheetHeader({ className, ...props }: SheetHeaderProps) {
  return (
    <div
      data-slot="sheet-header"
      className={joinClasses("flex flex-col gap-1.5 pr-6 text-left", className)}
      {...props}
    />
  );
}

export interface SheetFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function SheetFooter({ className, ...props }: SheetFooterProps) {
  return (
    <div
      data-slot="sheet-footer"
      className={joinClasses("mt-auto flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export interface SheetTitleProps extends BaseDialog.Title.Props {}

export function SheetTitle({ className, ...props }: SheetTitleProps) {
  const baseClasses =
    "font-headline text-(length:--bk-heading-font-size-md) font-semibold leading-snug text-card-foreground";

  const resolvedClassName: BaseDialog.Title.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseDialog.Title data-slot="sheet-title" className={resolvedClassName} {...props} />;
}

export interface SheetDescriptionProps extends BaseDialog.Description.Props {}

export function SheetDescription({ className, ...props }: SheetDescriptionProps) {
  const baseClasses =
    "font-body text-(length:--text-sm) leading-relaxed text-(--bk-muted-foreground)";

  const resolvedClassName: BaseDialog.Description.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDialog.Description data-slot="sheet-description" className={resolvedClassName} {...props} />
  );
}

SheetBackdrop.displayName = "SheetBackdrop";
SheetPopup.displayName = "SheetPopup";
SheetContent.displayName = "SheetContent";
SheetHeader.displayName = "SheetHeader";
SheetFooter.displayName = "SheetFooter";
SheetTitle.displayName = "SheetTitle";
SheetDescription.displayName = "SheetDescription";
