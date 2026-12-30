import * as React from "react";
import { Toast as BaseToast } from "@base-ui/react/toast";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconInfoCircle,
  IconX,
} from "@tabler/icons-react";

export type ToastPosition =
  | "top-left"
  | "top-center"
  | "top-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

const POSITION_CLASSES: Record<ToastPosition, string> = {
  "top-left": "top-4 left-4 items-start",
  "top-center": "top-4 left-1/2 -translate-x-1/2 items-center",
  "top-right": "top-4 right-4 items-end",
  "bottom-left": "bottom-4 left-4 items-start",
  "bottom-center": "bottom-4 left-1/2 -translate-x-1/2 items-center",
  "bottom-right": "bottom-4 right-4 items-end",
};

function getToneClasses(type?: string): string {
  switch (type) {
    case "success":
      return "control-color-lake-forest border-(--_ctrl-border) [&_[data-slot=toast-icon]]:text-(--_ctrl-bg)";
    case "warning":
      return "control-color-whiskey-sour border-(--_ctrl-border) [&_[data-slot=toast-icon]]:text-(--copper)";
    case "error":
    case "destructive":
      return "border-destructive/50 [&_[data-slot=toast-icon]]:text-destructive";
    case "info":
      return "control-color-oxidized-teal border-(--_ctrl-border) [&_[data-slot=toast-icon]]:text-(--_ctrl-bg)";
    default:
      return "border-(--bk-border) [&_[data-slot=toast-icon]]:text-(--bk-muted-foreground)";
  }
}

function getToneIcon(type?: string): React.ReactNode {
  switch (type) {
    case "success":
      return <IconCircleCheck data-slot="icon" aria-hidden="true" className="size-4.5" />;
    case "warning":
      return <IconAlertTriangle data-slot="icon" aria-hidden="true" className="size-4.5" />;
    case "error":
    case "destructive":
      return <IconAlertCircle data-slot="icon" aria-hidden="true" className="size-4.5" />;
    case "info":
      return <IconInfoCircle data-slot="icon" aria-hidden="true" className="size-4.5" />;
    default:
      return null;
  }
}

function joinClasses(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export const ToastProvider = BaseToast.Provider;
export const ToastPortal = BaseToast.Portal;
export const ToastRoot = BaseToast.Root;
export const ToastContent = BaseToast.Content;
export const ToastTitle = BaseToast.Title;
export const ToastDescription = BaseToast.Description;
export const ToastAction = BaseToast.Action;
export const ToastClose = BaseToast.Close;
export const createToastManager = BaseToast.createToastManager;
export const useToastManager = BaseToast.useToastManager;

export interface ToastViewportProps extends BaseToast.Viewport.Props {
  position?: ToastPosition;
}

export function ToastViewport({
  position = "bottom-right",
  className,
  ...props
}: ToastViewportProps) {
  const baseClasses = joinClasses(
    "fixed z-50 flex w-full max-w-sm flex-col gap-2.5 outline-none",
    POSITION_CLASSES[position],
  );

  const resolvedClassName: BaseToast.Viewport.Props["className"] =
    typeof className === "function"
      ? (state) => joinClasses(baseClasses, className(state))
      : joinClasses(baseClasses, className);

  return <BaseToast.Viewport data-slot="toast-viewport" className={resolvedClassName} {...props} />;
}

export interface ToasterProps {
  position?: ToastPosition;
  className?: BaseToast.Viewport.Props["className"];
}

export function Toaster({ position = "bottom-right", className }: ToasterProps) {
  const { toasts } = BaseToast.useToastManager();

  return (
    <BaseToast.Portal>
      <ToastViewport position={position} className={className}>
        {toasts.map((toast) => {
          const icon = getToneIcon(toast.type);
          return (
            <BaseToast.Root
              key={toast.id}
              toast={toast}
              data-slot="toast"
              data-type={toast.type}
              className={joinClasses(
                "relative w-full rounded-card border-(length:--bk-card-border-width) bg-card px-(--bk-card-plr-compact) py-(--bk-card-ptb-compact) text-card-foreground shadow-float transition-[transform,opacity] duration-200 select-none translate-x-(--toast-swipe-movement-x,0px) translate-y-(--toast-swipe-movement-y,0px) data-[starting-style]:translate-y-2 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[limited]:opacity-0",
                getToneClasses(toast.type),
              )}
            >
              <BaseToast.Content
                data-slot="toast-content"
                className="flex items-start gap-3 transition-opacity duration-200"
              >
                {icon ? (
                  <span data-slot="toast-icon" className="mt-0.5 inline-flex shrink-0">
                    {icon}
                  </span>
                ) : null}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <BaseToast.Title
                    data-slot="toast-title"
                    className="font-label text-(length:--bk-input-font-size-sm) font-semibold leading-snug text-card-foreground"
                  />
                  <BaseToast.Description
                    data-slot="toast-description"
                    className="font-body text-(length:--text-xs) leading-relaxed text-(--bk-muted-foreground)"
                  />
                  {toast.actionProps ? (
                    <div className="mt-2">
                      <BaseToast.Action
                        data-slot="toast-action"
                        className="btn-xs control-outline primary inline-flex cursor-pointer items-center justify-center"
                      />
                    </div>
                  ) : null}
                </div>
                <BaseToast.Close
                  aria-label="Close notification"
                  data-slot="toast-close"
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-field p-1 text-(--bk-muted-foreground) transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
                >
                  <IconX data-slot="icon" aria-hidden="true" className="size-3.5" />
                </BaseToast.Close>
              </BaseToast.Content>
            </BaseToast.Root>
          );
        })}
      </ToastViewport>
    </BaseToast.Portal>
  );
}

ToastViewport.displayName = "ToastViewport";
Toaster.displayName = "Toaster";
