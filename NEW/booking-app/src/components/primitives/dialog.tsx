import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { IconX } from "@tabler/icons-react";

export type DialogSize = "sm" | "md" | "lg" | "xl" | "full";

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  full: "max-w-[calc(100vw-2rem)]",
};

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const Dialog = BaseDialog.Root;
export const DialogRoot = BaseDialog.Root;
export const DialogTrigger = BaseDialog.Trigger;
export const DialogPortal = BaseDialog.Portal;
export const DialogClose = BaseDialog.Close;

export interface DialogBackdropProps extends BaseDialog.Backdrop.Props {}

export function DialogBackdrop({ className, ...props }: DialogBackdropProps) {
  const baseClasses =
    "fixed inset-0 z-50 bg-foreground/45 backdrop-blur-xs transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseDialog.Backdrop.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseDialog.Backdrop data-slot="dialog-backdrop" className={resolvedClassName} {...props} />;
}

export interface DialogViewportProps extends BaseDialog.Viewport.Props {}

export function DialogViewport({ className, ...props }: DialogViewportProps) {
  const baseClasses =
    "fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4";

  const resolvedClassName: BaseDialog.Viewport.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseDialog.Viewport data-slot="dialog-viewport" className={resolvedClassName} {...props} />;
}

export interface DialogPopupProps extends BaseDialog.Popup.Props {
  size?: DialogSize;
}

export function DialogPopup({ size = "md", className, ...props }: DialogPopupProps) {
  const baseClasses = joinClasses(
    "relative z-50 flex w-full flex-col gap-(--bk-section-gap) rounded-modal border-(length:--bk-card-border-width) border-(--bk-border) bg-card px-(--bk-card-plr) py-(--bk-card-ptb) text-card-foreground shadow-2xl outline-none transition-[transform,opacity] duration-200 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0",
    SIZE_CLASSES[size],
  );

  const resolvedClassName: BaseDialog.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDialog.Popup
      data-slot="dialog-popup"
      data-size={size}
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface DialogContentProps extends DialogPopupProps {
  showCloseButton?: boolean;
}

export function DialogContent({
  size = "md",
  showCloseButton = true,
  className,
  children,
  ...props
}: DialogContentProps) {
  return (
    <BaseDialog.Portal>
      <DialogBackdrop />
      <DialogViewport>
        <DialogPopup size={size} className={className} {...props}>
          {children}
          {showCloseButton ? (
            <BaseDialog.Close
              aria-label="Close dialog"
              data-slot="dialog-close"
              className="absolute top-4 right-4 inline-flex size-8 cursor-pointer items-center justify-center rounded-field text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
            >
              <IconX data-slot="icon" aria-hidden="true" className="size-4" />
            </BaseDialog.Close>
          ) : null}
        </DialogPopup>
      </DialogViewport>
    </BaseDialog.Portal>
  );
}

export interface DialogHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function DialogHeader({ className, ...props }: DialogHeaderProps) {
  return (
    <div
      data-slot="dialog-header"
      className={joinClasses("flex flex-col gap-1.5 pr-6 text-left", className)}
      {...props}
    />
  );
}

export interface DialogFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function DialogFooter({ className, ...props }: DialogFooterProps) {
  return (
    <div
      data-slot="dialog-footer"
      className={joinClasses("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export interface DialogTitleProps extends BaseDialog.Title.Props {}

export function DialogTitle({ className, ...props }: DialogTitleProps) {
  const baseClasses =
    "font-headline text-(length:--bk-heading-font-size-md) font-semibold leading-snug text-card-foreground";

  const resolvedClassName: BaseDialog.Title.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseDialog.Title data-slot="dialog-title" className={resolvedClassName} {...props} />;
}

export interface DialogDescriptionProps extends BaseDialog.Description.Props {}

export function DialogDescription({ className, ...props }: DialogDescriptionProps) {
  const baseClasses =
    "font-body text-(length:--text-sm) leading-relaxed text-(--bk-muted-foreground)";

  const resolvedClassName: BaseDialog.Description.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseDialog.Description data-slot="dialog-description" className={resolvedClassName} {...props} />
  );
}

DialogBackdrop.displayName = "DialogBackdrop";
DialogViewport.displayName = "DialogViewport";
DialogPopup.displayName = "DialogPopup";
DialogContent.displayName = "DialogContent";
DialogHeader.displayName = "DialogHeader";
DialogFooter.displayName = "DialogFooter";
DialogTitle.displayName = "DialogTitle";
DialogDescription.displayName = "DialogDescription";
