import * as React from "react";
import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const AlertDialog = BaseAlertDialog.Root;
export const AlertDialogRoot = BaseAlertDialog.Root;
export const AlertDialogTrigger = BaseAlertDialog.Trigger;
export const AlertDialogPortal = BaseAlertDialog.Portal;
export const AlertDialogClose = BaseAlertDialog.Close;

export interface AlertDialogBackdropProps extends BaseAlertDialog.Backdrop.Props {}

export function AlertDialogBackdrop({ className, ...props }: AlertDialogBackdropProps) {
  const baseClasses =
    "fixed inset-0 z-50 bg-foreground/45 backdrop-blur-xs transition-opacity duration-200 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseAlertDialog.Backdrop.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Backdrop
      data-slot="alert-dialog-backdrop"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AlertDialogViewportProps extends BaseAlertDialog.Viewport.Props {}

export function AlertDialogViewport({ className, ...props }: AlertDialogViewportProps) {
  const baseClasses =
    "fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4";

  const resolvedClassName: BaseAlertDialog.Viewport.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Viewport
      data-slot="alert-dialog-viewport"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AlertDialogPopupProps extends BaseAlertDialog.Popup.Props {}

export function AlertDialogPopup({ className, ...props }: AlertDialogPopupProps) {
  const baseClasses =
    "relative z-50 flex w-full max-w-md flex-col gap-(--bk-section-gap) rounded-modal border-(length:--bk-card-border-width) border-(--bk-border) bg-card px-(--bk-card-plr) py-(--bk-card-ptb) text-card-foreground shadow-2xl outline-none transition-[transform,opacity] duration-200 data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0";

  const resolvedClassName: BaseAlertDialog.Popup.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Popup
      data-slot="alert-dialog-popup"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AlertDialogContentProps extends AlertDialogPopupProps {}

export function AlertDialogContent({ className, children, ...props }: AlertDialogContentProps) {
  return (
    <BaseAlertDialog.Portal>
      <AlertDialogBackdrop />
      <AlertDialogViewport>
        <AlertDialogPopup className={className} {...props}>
          {children}
        </AlertDialogPopup>
      </AlertDialogViewport>
    </BaseAlertDialog.Portal>
  );
}

export interface AlertDialogHeaderProps extends React.ComponentPropsWithoutRef<"div"> {}

export function AlertDialogHeader({ className, ...props }: AlertDialogHeaderProps) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={joinClasses("flex flex-col gap-1.5 text-left", className)}
      {...props}
    />
  );
}

export interface AlertDialogFooterProps extends React.ComponentPropsWithoutRef<"div"> {}

export function AlertDialogFooter({ className, ...props }: AlertDialogFooterProps) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={joinClasses("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export interface AlertDialogTitleProps extends BaseAlertDialog.Title.Props {}

export function AlertDialogTitle({ className, ...props }: AlertDialogTitleProps) {
  const baseClasses =
    "font-headline text-(length:--bk-heading-font-size-md) font-semibold leading-snug text-card-foreground";

  const resolvedClassName: BaseAlertDialog.Title.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Title
      data-slot="alert-dialog-title"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AlertDialogDescriptionProps extends BaseAlertDialog.Description.Props {}

export function AlertDialogDescription({ className, ...props }: AlertDialogDescriptionProps) {
  const baseClasses =
    "font-body text-(length:--text-sm) leading-relaxed text-(--bk-muted-foreground)";

  const resolvedClassName: BaseAlertDialog.Description.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Description
      data-slot="alert-dialog-description"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AlertDialogActionProps extends BaseAlertDialog.Close.Props {
  destructive?: boolean;
}

export function AlertDialogAction({
  destructive = false,
  className,
  ...props
}: AlertDialogActionProps) {
  const baseClasses = joinClasses(
    "btn control-filled inline-flex cursor-pointer items-center justify-center",
    destructive ? "control-color-bandana-red" : "primary",
  );

  const resolvedClassName: BaseAlertDialog.Close.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Close
      data-slot="alert-dialog-action"
      className={resolvedClassName}
      {...props}
    />
  );
}

export interface AlertDialogCancelProps extends BaseAlertDialog.Close.Props {}

export function AlertDialogCancel({ className, ...props }: AlertDialogCancelProps) {
  const baseClasses =
    "btn control-outline secondary inline-flex cursor-pointer items-center justify-center";

  const resolvedClassName: BaseAlertDialog.Close.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return (
    <BaseAlertDialog.Close
      data-slot="alert-dialog-cancel"
      className={resolvedClassName}
      {...props}
    />
  );
}

AlertDialogBackdrop.displayName = "AlertDialogBackdrop";
AlertDialogViewport.displayName = "AlertDialogViewport";
AlertDialogPopup.displayName = "AlertDialogPopup";
AlertDialogContent.displayName = "AlertDialogContent";
AlertDialogHeader.displayName = "AlertDialogHeader";
AlertDialogFooter.displayName = "AlertDialogFooter";
AlertDialogTitle.displayName = "AlertDialogTitle";
AlertDialogDescription.displayName = "AlertDialogDescription";
AlertDialogAction.displayName = "AlertDialogAction";
AlertDialogCancel.displayName = "AlertDialogCancel";
